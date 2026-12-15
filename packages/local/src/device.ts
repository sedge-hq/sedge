import { privateV4 } from '@sedge-hq/kit/listener';
import { lookup } from 'node:dns/promises';
import { isIPv4 } from 'node:net';

const localName = /^[a-z0-9][a-z0-9.-]*\.local$/i;
const invalidHost = () =>
    new Error('Enter the private IPv4 address or .local name of a device on your network.');
export function checkDevice(host: string, port: number) {
    const name = host.trim();
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error('Choose a device port from 1 to 65535.');
    if (!privateV4(name) && name !== '127.0.0.1' && name !== 'localhost' && !localName.test(name))
        throw invalidHost();
}

/** Read one configured device. Resolve a local name once, validate the address, then use only that address. */
export async function device(host: string, port: number) {
    checkDevice(host, port);
    const name = host.trim();
    const address = isIPv4(name)
        ? name
        : name === 'localhost'
          ? '127.0.0.1'
          : (await lookup(name, { family: 4 })).address;
    if (!privateV4(address) && address !== '127.0.0.1') throw invalidHost();
    return { host: address, port };
}
