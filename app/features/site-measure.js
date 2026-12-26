// Length and area on the aerial map. Office and quotes only. No prices.

export function haversineMetres(a, b) {
  if (!a || !b) return 0;
  const lat1 = +a.lat, lng1 = +a.lng, lat2 = +b.lat, lng2 = +b.lng;
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return 0;
  const p = Math.PI / 180;
  const dLat = (lat2 - lat1) * p;
  const dLng = (lng2 - lng1) * p;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(Math.max(0, s))));
}

export function pathMetres(points) {
  let sum = 0;
  for (let i = 1; i < (points || []).length; i++) sum += haversineMetres(points[i - 1], points[i]);
  return sum;
}

/** Area of a ring in square metres, using a local flat projection. */
export function ringAreaSqm(points) {
  const ring = points || [];
  if (ring.length < 3) return 0;
  const lat0 = ring.reduce((s, p) => s + (+p.lat), 0) / ring.length;
  const p = Math.PI / 180;
  const kx = 6371000 * Math.cos(lat0 * p) * p;
  const ky = 6371000 * p;
  const xy = ring.map(pt => ({ x: (+pt.lng) * kx, y: (+pt.lat) * ky }));
  let sum = 0;
  for (let i = 0; i < xy.length; i++) {
    const a = xy[i], b = xy[(i + 1) % xy.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

export function formatMeasure(points, region = "AU") {
  const metres = pathMetres(points);
  const area = ringAreaSqm(points);
  const us = String(region || "").toUpperCase() === "US";
  const feet = metres * 3.280839895;
  const miles = metres / 1609.344;
  const length = us
    ? (feet < 1000 ? `${Math.round(feet)} ft` : `${miles.toFixed(2)} mi`)
    : (metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(2)} km`);
  if ((points || []).length < 3 || area < 1) return length;
  if (us) {
    const sqft = area * 10.7639104167;
    const acres = area / 4046.8564224;
    const areaText = acres >= 0.1 ? `${acres.toFixed(2)} ac` : `${Math.round(sqft)} ft²`;
    return `${length} · ${areaText}`;
  }
  const ha = area / 10000;
  const areaText = ha >= 0.1 ? `${ha.toFixed(2)} ha` : `${Math.round(area)} m²`;
  return `${length} · ${areaText}`;
}
