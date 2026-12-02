/**
 * Five-day site forecast for earthworks.
 * Numbers come from Open-Meteo (no key). The last forecast is kept in localStorage
 * under ffh-weather-v1, separate from site logs, so it still shows with no signal.
 * Wet-day and high-wind flags are indicative only.
 */
export const EARTHWORKS = {
    rainMm: 5,
    rainChance: 60,
    gustKmh: 40,
};
export const WEATHER_STORAGE_KEY = 'ffh-weather-v1';
export const WEATHER_PLACE_KEY = 'ffh-weather-place-v1';
/** Snapshot of this phone’s place and forecast, restored when an account signs out. */
export const DEVICE_WEATHER_KEY = 'ffh-weather-device-stash';
export const WEATHER_PLACE_EVENT = 'ffh-weather-place';
let placeSync = null;
/** Called when this phone saves a place, so a signed-in account can copy it. */
export function setWeatherPlaceSync(listener) {
    placeSync = listener;
}
function broadcastPlace() {
    if (typeof window === 'undefined')
        return;
    window.dispatchEvent(new Event(WEATHER_PLACE_EVENT));
}
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const ICONS = ['sun', 'partly', 'cloud', 'fog', 'rain', 'storm', 'snow'];
const SUMMARIES = {
    0: 'Clear',
    1: 'Mainly clear',
    2: 'Partly cloudy',
    3: 'Overcast',
    45: 'Fog',
    48: 'Freezing fog',
    51: 'Light drizzle',
    53: 'Drizzle',
    55: 'Heavy drizzle',
    56: 'Light freezing drizzle',
    57: 'Freezing drizzle',
    61: 'Light rain',
    63: 'Rain',
    65: 'Heavy rain',
    66: 'Light freezing rain',
    67: 'Freezing rain',
    71: 'Light snow',
    73: 'Snow',
    75: 'Heavy snow',
    77: 'Snow grains',
    80: 'Light showers',
    81: 'Showers',
    82: 'Heavy showers',
    85: 'Light snow showers',
    86: 'Snow showers',
    95: 'Thunderstorm',
    96: 'Thunderstorm with hail',
    99: 'Thunderstorm with heavy hail',
};
export function weatherSummary(code) {
    return SUMMARIES[code] ?? 'Weather not coded';
}
export function weatherIcon(code) {
    if (code === 0 || code === 1)
        return 'sun';
    if (code === 2)
        return 'partly';
    if (code === 3)
        return 'cloud';
    if (code === 45 || code === 48)
        return 'fog';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82))
        return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86)
        return 'snow';
    if (code >= 95 && code <= 99)
        return 'storm';
    return 'cloud';
}
/** Eight-point compass. 0° and 360° are north. */
export function windCompass(degrees) {
    const normalised = ((degrees % 360) + 360) % 360;
    const index = Math.round(normalised / 45) % 8;
    return COMPASS[index] ?? 'N';
}
export function earthworksFlags(day) {
    return {
        wet: day.rainMm >= EARTHWORKS.rainMm || day.rainChance >= EARTHWORKS.rainChance,
        windy: day.gustKmh >= EARTHWORKS.gustKmh,
    };
}
export function presentDay(day) {
    const code = Math.round(day.code);
    return {
        ...day,
        code,
        summary: weatherSummary(code),
        icon: weatherIcon(code),
        windDir: windCompass(day.windDeg),
        ...earthworksFlags(day),
    };
}
export function formatDegrees(value) {
    return `${Math.round(value)}°`;
}
export function formatMm(value) {
    const rounded = Math.round(value * 10) / 10;
    const text = Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1);
    return `${text} mm`;
}
export function formatPercent(value) {
    return `${Math.round(value)}%`;
}
export function formatKmh(value) {
    const rounded = Math.round(value * 10) / 10;
    const text = Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1);
    return `${text} km/h`;
}
export function rainSentence(day) {
    return `Rain ${formatMm(day.rainMm)}, ${formatPercent(day.rainChance)} chance`;
}
export function windSentence(day) {
    return `Wind ${formatKmh(day.windKmh)} from the ${day.windDir}, gusts ${formatKmh(day.gustKmh)}`;
}
/** Calendar date from an Open-Meteo daily date (already in the requested timezone). */
export function formatDayLabel(isoDate) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
    if (!match)
        return isoDate;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return new Intl.DateTimeFormat('en-AU', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        timeZone: 'UTC',
    }).format(date);
}
export function formatUpdated(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime()))
        return 'an unknown time';
    return new Intl.DateTimeFormat('en-AU', {
        timeZone: 'Australia/Brisbane',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
    }).format(date);
}
export function forecastUrl(latitude, longitude) {
    const params = new URLSearchParams({
        latitude: latitude.toFixed(4),
        longitude: longitude.toFixed(4),
        daily: [
            'weather_code',
            'temperature_2m_max',
            'temperature_2m_min',
            'precipitation_sum',
            'precipitation_probability_max',
            'wind_speed_10m_max',
            'wind_gusts_10m_max',
            'wind_direction_10m_dominant',
        ].join(','),
        timezone: 'Australia/Brisbane',
        forecast_days: '5',
        wind_speed_unit: 'kmh',
    });
    return `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
}
export function reverseGeocodeUrl(latitude, longitude) {
    const params = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        localityLanguage: 'en',
    });
    return `https://api.bigdatacloud.net/data/reverse-geocode-client?${params.toString()}`;
}
export function searchUrl(name) {
    const params = new URLSearchParams({
        name,
        count: '6',
        language: 'en',
        format: 'json',
        countryCode: 'AU',
    });
    return `https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`;
}
function clean(value) {
    return value?.replace(/\s+/g, ' ').trim() ?? '';
}
export function formatPlaceName(input) {
    const locality = clean(input.locality);
    const city = clean(input.city);
    const region = clean(input.region);
    const distinctCity = city && city.toLowerCase() !== locality.toLowerCase() ? city : '';
    const place = [locality, distinctCity].filter(Boolean).join(', ');
    const label = [place, region].filter(Boolean).join(', ');
    return label || null;
}
export function formatSearchLabel(input) {
    const name = clean(input.name);
    const admin2 = clean(input.admin2);
    const admin1 = clean(input.admin1);
    const parts = [name];
    if (admin2 && admin2.toLowerCase() !== name.toLowerCase())
        parts.push(admin2);
    if (admin1 && admin1.toLowerCase() !== name.toLowerCase())
        parts.push(admin1);
    return parts.join(', ');
}
export function parseReversePlace(payload) {
    if (!payload || typeof payload !== 'object')
        return null;
    const row = payload;
    return formatPlaceName({
        locality: typeof row.locality === 'string' ? row.locality : undefined,
        city: typeof row.city === 'string' ? row.city : undefined,
        region: typeof row.principalSubdivision === 'string' ? row.principalSubdivision : undefined,
    });
}
export function parsePlaceSearch(payload) {
    if (!payload || typeof payload !== 'object')
        return [];
    const results = payload.results;
    if (!Array.isArray(results))
        return [];
    const hits = [];
    for (const row of results) {
        if (!row || typeof row !== 'object')
            continue;
        const record = row;
        if (typeof record.name !== 'string')
            continue;
        if (typeof record.latitude !== 'number' || typeof record.longitude !== 'number')
            continue;
        if (!Number.isFinite(record.latitude) || !Number.isFinite(record.longitude))
            continue;
        if (record.latitude < -90 || record.latitude > 90 || record.longitude < -180 || record.longitude > 180)
            continue;
        hits.push({
            id: typeof record.id === 'number' ? record.id : hits.length,
            name: record.name,
            label: formatSearchLabel({
                name: record.name,
                admin1: typeof record.admin1 === 'string' ? record.admin1 : undefined,
                admin2: typeof record.admin2 === 'string' ? record.admin2 : undefined,
            }),
            latitude: record.latitude,
            longitude: record.longitude,
        });
    }
    return hits;
}
function finiteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
function unitsAccepted(payload) {
    const units = payload.daily_units;
    if (!units || typeof units !== 'object')
        return null;
    const row = units;
    const expected = {
        temperature_2m_max: '°C',
        temperature_2m_min: '°C',
        precipitation_sum: 'mm',
        precipitation_probability_max: '%',
        wind_speed_10m_max: 'km/h',
        wind_gusts_10m_max: 'km/h',
    };
    for (const [key, unit] of Object.entries(expected)) {
        if (row[key] !== undefined && row[key] !== unit)
            return `Forecast units for ${key} were ${String(row[key])}, not ${unit}.`;
    }
    return null;
}
const DAILY_KEYS = [
    'weather_code',
    'temperature_2m_max',
    'temperature_2m_min',
    'precipitation_sum',
    'precipitation_probability_max',
    'wind_speed_10m_max',
    'wind_gusts_10m_max',
    'wind_direction_10m_dominant',
];
export function parseOpenMeteoDaily(payload) {
    if (!payload || typeof payload !== 'object')
        return { ok: false, error: 'Forecast was not a JSON object.' };
    const unitError = unitsAccepted(payload);
    if (unitError)
        return { ok: false, error: unitError };
    const daily = payload.daily;
    if (!daily || typeof daily !== 'object')
        return { ok: false, error: 'Forecast had no daily block.' };
    const block = daily;
    const time = block.time;
    if (!Array.isArray(time) || time.length === 0)
        return { ok: false, error: 'Forecast had no days.' };
    for (const key of DAILY_KEYS) {
        if (!Array.isArray(block[key]))
            return { ok: false, error: `Forecast was missing ${key}.` };
    }
    const count = Math.min(5, time.length);
    const days = [];
    for (let index = 0; index < count; index += 1) {
        const date = time[index];
        if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return { ok: false, error: 'A forecast date was not usable.' };
        }
        const code = finiteNumber(block.weather_code[index]);
        const maxC = finiteNumber(block.temperature_2m_max[index]);
        const minC = finiteNumber(block.temperature_2m_min[index]);
        const rainMm = finiteNumber(block.precipitation_sum[index]);
        const rainChance = finiteNumber(block.precipitation_probability_max[index]);
        const windKmh = finiteNumber(block.wind_speed_10m_max[index]);
        const gustKmh = finiteNumber(block.wind_gusts_10m_max[index]);
        const windDeg = finiteNumber(block.wind_direction_10m_dominant[index]);
        if (code === null ||
            maxC === null ||
            minC === null ||
            rainMm === null ||
            rainChance === null ||
            windKmh === null ||
            gustKmh === null ||
            windDeg === null) {
            return { ok: false, error: 'A forecast day had a missing number.' };
        }
        days.push(presentDay({ date, code, maxC, minC, rainMm, rainChance, windKmh, gustKmh, windDeg }));
    }
    return { ok: true, days };
}
function isPlace(value) {
    if (!value || typeof value !== 'object')
        return false;
    const row = value;
    return (typeof row.name === 'string' &&
        row.name.trim().length > 0 &&
        row.name.length <= 180 &&
        typeof row.latitude === 'number' &&
        row.latitude >= -90 &&
        row.latitude <= 90 &&
        typeof row.longitude === 'number' &&
        row.longitude >= -180 &&
        row.longitude <= 180 &&
        (row.source === 'gps' || row.source === 'search'));
}
function asStoredDay(value) {
    if (!value || typeof value !== 'object')
        return null;
    const row = value;
    if (typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date))
        return null;
    const code = finiteNumber(row.code);
    const maxC = finiteNumber(row.maxC);
    const minC = finiteNumber(row.minC);
    const rainMm = finiteNumber(row.rainMm);
    const rainChance = finiteNumber(row.rainChance);
    const windKmh = finiteNumber(row.windKmh);
    const gustKmh = finiteNumber(row.gustKmh);
    const windDeg = finiteNumber(row.windDeg);
    if (code === null ||
        maxC === null ||
        minC === null ||
        rainMm === null ||
        rainChance === null ||
        windKmh === null ||
        gustKmh === null ||
        windDeg === null) {
        return null;
    }
    return { date: row.date, code, maxC, minC, rainMm, rainChance, windKmh, gustKmh, windDeg };
}
export function readCachedForecast(getItem) {
    let raw;
    try {
        raw = getItem(WEATHER_STORAGE_KEY);
    }
    catch {
        return null;
    }
    if (!raw)
        return null;
    try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object')
            return null;
        const row = parsed;
        if (!isPlace(row.place))
            return null;
        if (typeof row.updatedAt !== 'string' || Number.isNaN(Date.parse(row.updatedAt)))
            return null;
        if (!Array.isArray(row.days) || row.days.length === 0 || row.days.length > 5)
            return null;
        const days = [];
        for (const day of row.days) {
            const stored = asStoredDay(day);
            if (!stored)
                return null;
            days.push(presentDay(stored));
        }
        return { place: row.place, updatedAt: row.updatedAt, days };
    }
    catch {
        return null;
    }
}
export function writeCachedForecast(setItem, cache) {
    setItem(WEATHER_STORAGE_KEY, JSON.stringify(cache));
}
export function readSavedPlace(getItem) {
    let raw;
    try {
        raw = getItem(WEATHER_PLACE_KEY);
    }
    catch {
        return null;
    }
    if (!raw)
        return null;
    try {
        const parsed = JSON.parse(raw);
        return isPlace(parsed) ? parsed : null;
    }
    catch {
        return null;
    }
}
export function writeSavedPlace(setItem, place) {
    setItem(WEATHER_PLACE_KEY, JSON.stringify(place));
    placeSync?.(place);
    broadcastPlace();
}
/** Apply a place from the account without sending it straight back to the account. */
export function applySavedPlace(setItem, place) {
    setItem(WEATHER_PLACE_KEY, JSON.stringify(place));
    broadcastPlace();
}
/** Keep the phone’s forecast aside before an account replaces it. Does nothing if a stash already exists. */
export function stashDeviceWeather(store) {
    if (store.getItem(DEVICE_WEATHER_KEY) !== null)
        return;
    store.setItem(DEVICE_WEATHER_KEY, JSON.stringify({
        place: store.getItem(WEATHER_PLACE_KEY),
        forecast: store.getItem(WEATHER_STORAGE_KEY),
    }));
}
/** Put the phone’s forecast back and drop the stash. */
export function restoreDeviceWeather(store) {
    const raw = store.getItem(DEVICE_WEATHER_KEY);
    if (raw === null)
        return;
    store.removeItem(DEVICE_WEATHER_KEY);
    try {
        const parsed = JSON.parse(raw);
        if (parsed.place)
            store.setItem(WEATHER_PLACE_KEY, parsed.place);
        else
            store.removeItem(WEATHER_PLACE_KEY);
        if (parsed.forecast)
            store.setItem(WEATHER_STORAGE_KEY, parsed.forecast);
        else
            store.removeItem(WEATHER_STORAGE_KEY);
    }
    catch {
        store.removeItem(WEATHER_PLACE_KEY);
        store.removeItem(WEATHER_STORAGE_KEY);
    }
    broadcastPlace();
}
