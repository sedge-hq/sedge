import { defineSignal, field, type Happening, secret } from '@sedge-hq/kit';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SaxesParser } from 'saxes';
import { checkDevice, device } from './device';

const EVENTS = 'http://www.onvif.org/ver10/events/wsdl';
const MANAGE = 'http://www.onvif.org/ver10/device/wsdl';
const WSN = 'http://docs.oasis-open.org/wsn';
const WSS = 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-';
const xml = (value: string) =>
    value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;');

/** ONVIF's WS-UsernameToken uses a fresh nonce and creation time for every request. */
function security(user: string, password: string) {
    const nonce = randomBytes(20);
    const created = new Date().toISOString();
    const digest = createHash('sha1')
        .update(nonce)
        .update(created)
        .update(password)
        .digest('base64');
    return (
        '<wsse:Security s:mustUnderstand="1" xmlns:wsse="' +
        WSS +
        'wssecurity-secext-1.0.xsd" xmlns:u="' +
        WSS +
        'wssecurity-utility-1.0.xsd">' +
        '<wsse:UsernameToken><wsse:Username>' +
        xml(user) +
        '</wsse:Username>' +
        '<wsse:Password Type="' +
        WSS +
        'username-token-profile-1.0#PasswordDigest">' +
        digest +
        '</wsse:Password>' +
        '<wsse:Nonce EncodingType="' +
        WSS +
        'soap-message-security-1.0#Base64Binary">' +
        nonce.toString('base64') +
        '</wsse:Nonce>' +
        '<u:Created>' +
        created +
        '</u:Created></wsse:UsernameToken></wsse:Security>'
    );
}

interface Notification {
    topic: string;
    time: string;
    operation: string;
    source: Record<string, string>;
    data: Record<string, string>;
}

const invalid = () => new Error('Unexpected camera response. Check that ONVIF events are enabled.');
/** Keep only event metadata, without a DOM, external entities, or any raw device XML in a prompt. */
export function readSoap(text: string) {
    const parser = new SaxesParser({ xmlns: true });
    const tags: string[] = [];
    const notices: Notification[] = [];
    let events = '',
        endpoint = '',
        reference = '',
        content = '',
        notice: Notification | undefined;
    const characters = (value: string) => {
        content += value;
    };
    parser.on('text', characters);
    parser.on('cdata', characters);
    parser.on('doctype', () => {
        throw invalid();
    });
    parser.on('error', () => {
        throw invalid();
    });
    parser.on('opentag', (tag) => {
        content = '';
        tags.push(tag.local);
        if (tags.length > 48) throw invalid();
        if (tag.local === 'Fault')
            throw new Error(
                'Camera declined the ONVIF request. Check the account, event service and camera clock.',
            );
        if (tag.local === 'NotificationMessage') {
            notice = {
                topic: '',
                time: '',
                operation: '',
                source: Object.create(null),
                data: Object.create(null),
            };
        }
        if (!notice) return;
        const a = tag.attributes;
        if (tag.local === 'Message' && a.UtcTime) {
            notice.time = a.UtcTime.value;
            notice.operation = a.PropertyOperation?.value ?? '';
        }
        if (tag.local === 'SimpleItem' && a.Name && a.Value) {
            const group = tags.at(-2);
            const into =
                group === 'Data' ? notice.data : group === 'Source' ? notice.source : undefined;
            if (into && Object.keys(into).length < 24)
                into[a.Name.value.slice(0, 80)] = a.Value.value.slice(0, 200);
        }
    });
    parser.on('closetag', (tag) => {
        tags.pop();
        const value = content.trim();
        if (tag.local === 'XAddr' && tags.at(-1) === 'Events') events = value;
        if (tag.local === 'Address' && tags.at(-1) === 'SubscriptionReference') endpoint = value;
        // Some cameras identify a pull point by an extra WS-Addressing reference parameter.
        if (tags.at(-1) === 'ReferenceParameters' && tags.at(-2) === 'SubscriptionReference') {
            if (!tag.uri || !value || !/^[\w.-]+$/.test(tag.local)) throw invalid();
            reference +=
                '<r:' +
                tag.local +
                ' xmlns:r="' +
                xml(tag.uri) +
                '" a:IsReferenceParameter="true">' +
                xml(value) +
                '</r:' +
                tag.local +
                '>';
        }
        if (notice && tag.local === 'Topic')
            notice.topic = value.replace(/(^|\/)[\w.-]+:/g, '$1').slice(0, 300);
        if (notice && tag.local === 'NotificationMessage') {
            if (notice.topic && notice.operation !== 'Initialized') notices.push(notice);
            notice = undefined;
        }
        content = '';
    });
    parser.write(text).close();
    return { events, endpoint, reference, notices };
}

async function read(response: Response) {
    if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error(
            'Camera returned HTTP ' + response.status + '. Check the ONVIF address and account.',
        );
    }
    const parts: Buffer[] = [];
    let length = 0;
    for await (const bytes of response.body) {
        length += bytes.byteLength;
        if (length > 1024 * 1024) throw invalid();
        parts.push(Buffer.from(bytes));
    }
    return readSoap(Buffer.concat(parts).toString('utf8'));
}

function happening(notice: Notification): Happening {
    return {
        text: 'Camera event: ' + notice.topic,
        details: notice,
        ...(notice.time
            ? { key: createHash('sha256').update(JSON.stringify(notice)).digest('hex') }
            : {}),
    };
}

export default defineSignal({
    name: 'onvif',
    summary: 'motion, doorbell and other event notifications from a local ONVIF camera',
    settings: {
        host: field.text('The private IPv4 address or .local name of your camera.'),
        user: field.text(
            'Your ONVIF username. Use a dedicated account with permission to read events.',
        ),
        password: secret('The ONVIF account password.'),
        topics: field.optional(
            field.list('Topic words to keep, like Motion or Doorbell. Leave empty for all events.'),
        ),
        port: field.optional(
            field.number('The camera’s ONVIF port. Defaults to 80, or 443 for HTTPS.'),
        ),
        https: field.optional(
            field.flag(
                'Connect over HTTPS. Requires a trusted certificate for the device address.',
            ),
        ),
        path: field.optional(
            field.text(
                'If the camera cannot report its own event service, enter the path here, like /onvif/events.',
            ),
        ),
    },
    validate(s) {
        checkDevice(s.host, s.port ?? (s.https ? 443 : 80));
        if (s.path && !/^\/(?![/\\])/.test(s.path))
            throw new Error('Enter just the service path on this camera, like /onvif/events.');
    },
    async *watch(s, kit) {
        const { host, port } = await device(s.host, s.port ?? (s.https ? 443 : 80));
        const origin = new URL((s.https ? 'https://' : 'http://') + host + ':' + port);
        // Never follow redirects or move the account to another host or port.
        const service = (path: string) => {
            if (!path) throw invalid();
            const url = new URL(path, origin);
            if (url.hostname === s.host.trim()) url.hostname = host;
            if (url.origin !== origin.origin || url.username || url.password)
                throw new Error(
                    'The camera reported a service on another address. Check its ONVIF settings.',
                );
            return url.href;
        };
        const call = async (
            target: string,
            action: string,
            body: string,
            reference = '',
            signal = AbortSignal.any([kit.signal, AbortSignal.timeout(30_000)]),
        ) => {
            const envelope =
                '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:e="' +
                EVENTS +
                '">' +
                '<s:Header><a:MessageID>urn:uuid:' +
                randomUUID() +
                '</a:MessageID><a:Action>' +
                action +
                '</a:Action>' +
                '<a:To>' +
                xml(target) +
                '</a:To>' +
                reference +
                security(s.user, s.password) +
                '</s:Header>' +
                '<s:Body>' +
                body +
                '</s:Body></s:Envelope>';
            return read(
                await fetch(target, {
                    method: 'POST',
                    headers: {
                        'content-type':
                            'application/soap+xml; charset=utf-8; action="' + action + '"',
                    },
                    body: envelope,
                    signal,
                    redirect: 'error',
                }),
            );
        };
        const eventUrl = service(
            s.path?.trim() ||
                (
                    await call(
                        service('/onvif/device_service'),
                        MANAGE + '/GetCapabilities',
                        '<d:GetCapabilities xmlns:d="' +
                            MANAGE +
                            '"><d:Category>Events</d:Category></d:GetCapabilities>',
                    )
                ).events,
        );
        const point = await call(
            eventUrl,
            EVENTS + '/EventPortType/CreatePullPointSubscriptionRequest',
            '<e:CreatePullPointSubscription><e:InitialTerminationTime>PT60S</e:InitialTerminationTime></e:CreatePullPointSubscription>',
        );
        const target = service(point.endpoint);
        const topics = (s.topics ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean);
        try {
            kit.status('Listening for camera events');
            while (!kit.signal.aborted) {
                const at = Date.now();
                const answer = await call(
                    target,
                    EVENTS + '/PullPointSubscription/PullMessagesRequest',
                    '<e:PullMessages><e:Timeout>PT20S</e:Timeout><e:MessageLimit>32</e:MessageLimit></e:PullMessages>',
                    point.reference,
                );
                for (const item of answer.notices) {
                    if (!topics.length || topics.some((t) => item.topic.toLowerCase().includes(t)))
                        yield happening(item);
                }
                // Some devices return empty answers without waiting.
                if (Date.now() - at < 500) await kit.sleep(500);
            }
        } finally {
            await call(
                target,
                WSN + '/bw-2/SubscriptionManager/UnsubscribeRequest',
                '<n:Unsubscribe xmlns:n="' + WSN + '/b-2"/>',
                point.reference,
                AbortSignal.timeout(2000),
            ).catch(() => {});
        }
    },
});
