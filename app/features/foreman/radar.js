/** RainViewer public radar frames. Past frames are kept to about two hours, then any nowcast. */
const TWO_HOURS = 2 * 60 * 60;
function asFrames(value, kind) {
    if (!Array.isArray(value))
        return [];
    const frames = [];
    for (const row of value) {
        if (!row || typeof row !== 'object')
            continue;
        const item = row;
        if (typeof item.time !== 'number' || !Number.isFinite(item.time))
            continue;
        if (typeof item.path !== 'string' || !item.path.startsWith('/'))
            continue;
        frames.push({ time: item.time, path: item.path, kind });
    }
    return frames.sort((a, b) => a.time - b.time);
}
/** Latest two hours of observed radar, followed by the nowcast. */
export function selectRadarFrames(payload) {
    if (!payload || typeof payload !== 'object')
        return null;
    const record = payload;
    if (typeof record.host !== 'string' || !record.host.startsWith('https://'))
        return null;
    const past = asFrames(record.radar?.past, 'past');
    const nowcast = asFrames(record.radar?.nowcast, 'nowcast');
    const latestPast = past.at(-1)?.time;
    const recent = latestPast === undefined ? [] : past.filter((frame) => frame.time >= latestPast - TWO_HOURS);
    const frames = [...recent, ...nowcast];
    if (frames.length === 0)
        return null;
    return { host: record.host.replace(/\/$/, ''), frames };
}
/** Colour scheme 2, smoothed. Radar native tiles stop at zoom 7; the map scales them. */
export function radarTileUrl(host, path) {
    return `${host}${path}/256/{z}/{x}/{y}/2/1_1.png`;
}
/** Web-mercator zoom whose map width is about spanKm. SEQ at zoom ~8.5 is near 130 km. */
export function zoomForSpanKm(latitude, widthPx, spanKm = 130) {
    const width = Math.max(160, widthPx);
    const span = Math.max(40, spanKm);
    const cos = Math.cos((latitude * Math.PI) / 180);
    const zoom = Math.log2((width * 156543.03392 * Math.abs(cos)) / (span * 1000));
    return Math.min(11, Math.max(6, zoom));
}
export function spanKmAtZoom(latitude, widthPx, zoom) {
    const cos = Math.cos((latitude * Math.PI) / 180);
    const metresPerPixel = (156543.03392 * Math.abs(cos)) / 2 ** zoom;
    return (Math.max(160, widthPx) * metresPerPixel) / 1000;
}
export function formatRadarTime(unixSeconds) {
    return new Intl.DateTimeFormat('en-AU', {
        timeZone: 'Australia/Brisbane',
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
    }).format(new Date(unixSeconds * 1000));
}
/** Index of the latest observation, so the map opens on now rather than the far nowcast. */
export function initialFrameIndex(frames) {
    const past = frames.findLastIndex((frame) => frame.kind === 'past');
    return past >= 0 ? past : 0;
}
