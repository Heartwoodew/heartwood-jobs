/** Parse a field number. Accepts a decimal comma when there is no dot. */
export function parseLooseNumber(raw) {
    const trimmed = raw.trim().replace(/\s/g, '');
    if (!trimmed)
        return null;
    const normalised = trimmed.includes('.') ? trimmed.replace(/,/g, '') : trimmed.replace(',', '.');
    if (!/^[-+]?\d*\.?\d+$/.test(normalised))
        return null;
    const value = Number(normalised);
    return Number.isFinite(value) ? value : null;
}
export function formatNumber(value, maximumFractionDigits = 3) {
    if (!Number.isFinite(value))
        return '—';
    return value.toLocaleString('en-AU', {
        maximumFractionDigits,
        minimumFractionDigits: 0,
    });
}
export function formatFixed(value, digits) {
    if (!Number.isFinite(value))
        return '—';
    return value.toLocaleString('en-AU', {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits,
    });
}
export function ok(value, warnings = []) {
    return { ok: true, value, warnings };
}
export function fail(error) {
    return { ok: false, error };
}
export function requireFinite(value, label) {
    if (value === null)
        return `Enter ${label}.`;
    if (!Number.isFinite(value))
        return `${label} is not a number.`;
    return null;
}
export function requirePositive(value, label) {
    const missing = requireFinite(value, label);
    if (missing)
        return missing;
    if (value <= 0)
        return `${label} must be greater than zero.`;
    return null;
}
