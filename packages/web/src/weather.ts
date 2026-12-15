import { defineSignal, field, type Kit, type Settings } from '@sedge-hq/kit';

const HOUR = 3_600_000;
const SOURCE =
    'Forecast adapted from MET Norway (https://api.met.no/), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/).';
const settings = {
    location: field.text(
        'Use latitude, longitude (51.51, -0.13) or paste a full map link with coordinates in Connectors. MET Norway logs your IP and the coordinates rounded to two decimals.',
    ),
    condition: field.optional(
        field.oneOf(
            ['Rain or snow', 'Temperature above', 'Temperature below'],
            'What to watch for. Defaults to rain or snow.',
        ),
    ),
    threshold: field.optional(
        field.number(
            'Minimum precipitation in mm or a temperature in °C. Defaults to 0.2 mm, 30°C for heat or 0°C for cold.',
        ),
    ),
    hours: field.optional(
        field.number('How far ahead to look, from 1 to 24 hours. Defaults to 3 hours.'),
    ),
};
type SettingsForWeather = Settings<typeof settings>;
interface Period {
    time: string;
    data: {
        instant?: { details?: { air_temperature?: number } };
        next_1_hours?: { details?: { precipitation_amount?: number } };
    };
}
interface Hour {
    at: number;
    temperature?: number;
    precipitation?: number;
}
interface Cache {
    location: string;
    hours: Hour[];
    expires: number;
    modified: string | null;
}

export function coordinates(value: string) {
    const parts = value.trim().match(/^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/);
    if (!parts || Math.abs(+parts[1]!) > 90 || Math.abs(+parts[2]!) > 180)
        throw new Error('Use latitude, longitude. For example, 51.51, -0.13 for London.');
    return [Number(parts[1]).toFixed(2), Number(parts[2]).toFixed(2)] as const;
}

type Get = (url: string, init: RequestInit) => Promise<Response>;
/** Cache just the hourly numbers we use. Honour Expires across restarts and revalidate using Last-Modified. */
async function forecast(location: string, kit: Kit, get: Get, now: number) {
    const [lat, lon] = coordinates(location);
    const key = lat + ',' + lon;
    const stored = await kit.memo.get('forecast');
    const cache: Cache | undefined = stored ? JSON.parse(stored) : undefined;
    const previous = cache?.location === key ? cache : undefined;
    if (previous && previous.expires > now) return previous;
    const r = await get(
        'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=' + lat + '&lon=' + lon,
        {
            headers: {
                'user-agent': 'sedge.sh https://github.com/sedge-hq/sedge',
                ...(previous?.modified ? { 'if-modified-since': previous.modified } : {}),
            },
            signal: AbortSignal.any([kit.signal, AbortSignal.timeout(15_000)]),
            redirect: 'error',
        },
    );
    const expires =
        Math.max(now + HOUR, Date.parse(r.headers.get('expires') ?? '') || 0) +
        Math.floor(Math.random() * 180_000);
    let next: Cache;
    if (r.status === 304 && previous) next = { ...previous, expires };
    else {
        if (!r.ok) {
            await r.body?.cancel();
            throw new Error('MET Norway could not provide a forecast (HTTP ' + r.status + ').');
        }
        const result = (await r.json()) as { properties?: { timeseries?: Period[] } };
        const hours = (result.properties?.timeseries ?? [])
            .slice(0, 60)
            .map((p) => ({
                at: Date.parse(p.time),
                temperature: p.data?.instant?.details?.air_temperature,
                precipitation: p.data?.next_1_hours?.details?.precipitation_amount,
            }))
            .filter((h) => Number.isFinite(h.at));
        if (!hours.length) throw new Error('No hourly forecast available for this location.');
        next = { location: key, expires, hours, modified: r.headers.get('last-modified') };
    }
    await kit.memo.set('forecast', JSON.stringify(next));
    return next;
}

function criteria(s: SettingsForWeather) {
    coordinates(s.location);
    const { condition = 'Rain or snow', hours = 3 } = s;
    const rain = condition === 'Rain or snow';
    const high = condition === 'Temperature above';
    const threshold = s.threshold ?? (rain ? 0.2 : high ? 30 : 0);
    if (!Number.isInteger(hours) || hours < 1 || hours > 24)
        throw new Error('Choose from 1 to 24 hours ahead.');
    if (!Number.isFinite(threshold) || (rain && threshold < 0))
        throw new Error('Check the weather threshold.');
    return { hours, condition, rain, high, threshold };
}

/** A forecast entering the selected window wakes the agent once, even if subsequent forecasts agree. */
export async function* weather(s: SettingsForWeather, kit: Kit, get: Get = fetch, now = Date.now) {
    const { hours, condition, rain, high, threshold } = criteria(s);
    let active = (await kit.memo.get('active')) === 'yes';
    while (!kit.signal.aborted) {
        const start = now();
        const data = await forecast(s.location, kit, get, start);
        const window = data.hours.filter((h) => h.at + HOUR > start && h.at < start + hours * HOUR);
        const field = rain ? 'precipitation' : 'temperature';
        const ready = window.filter((h) => Number.isFinite(h[field]));
        const hit = ready.find((h) =>
            rain
                ? h.precipitation! > 0 && h.precipitation! >= threshold
                : high
                  ? h.temperature! > threshold
                  : h.temperature! < threshold,
        );
        if (hit && !active)
            yield {
                text:
                    (rain ? 'Rain or snow' : 'Temperature') +
                    ' forecast: ' +
                    hit[field] +
                    (rain ? ' mm in one hour' : '°C') +
                    ' at ' +
                    new Date(hit.at).toISOString() +
                    '. ' +
                    SOURCE,
                key: condition + ':' + hit.at,
                details: {
                    condition,
                    threshold,
                    at: new Date(hit.at).toISOString(),
                    celsius: hit.temperature,
                    precipitationMm: hit.precipitation,
                    source: SOURCE,
                },
            };
        if (!!hit !== active && (hit || ready.length >= hours)) {
            active = !!hit;
            await kit.memo.set('active', active ? 'yes' : 'no');
        }
        kit.status(
            (!ready.length
                ? 'Waiting for an updated forecast'
                : hit
                  ? 'Forecast matches'
                  : 'Watching the forecast') + ' · MET Norway',
        );
        // Check the moving window without querying the provider until the cache expires.
        await kit.sleep(Math.min(15 * 60_000, Math.max(60_000, data.expires - now())));
    }
}
export default defineSignal({
    name: 'weather',
    summary: 'rain, snow, heat or cold in the forecast for a place you choose',
    settings,
    validate: criteria,
    watch: weather,
});
