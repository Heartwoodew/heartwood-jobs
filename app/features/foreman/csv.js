function cell(value) {
    const raw = value === null || value === undefined ? '' : String(value);
    const guarded = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
    if (/[",\n\r]/.test(guarded))
        return `"${guarded.replace(/"/g, '""')}"`;
    return guarded;
}
/** UTF-8 CSV with a BOM so Excel opens it as Unicode. */
export function toCsv(headers, rows) {
    const lines = [headers, ...rows].map((row) => row.map(cell).join(','));
    return `\uFEFF${lines.join('\r\n')}\r\n`;
}
