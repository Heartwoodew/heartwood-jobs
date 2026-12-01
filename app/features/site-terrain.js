// Keyless terrain. One Terrarium PNG from the AWS Open Data elevation tiles.
// No Cesium ion, no Google, no MapTiler. The image is fetched only when
// someone opens 3D, and it is not part of the offline shell.

export const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const TERRAIN_CREDIT = "Terrain: AWS Open Data elevation tiles (Terrarium).";

export function decodeTerrarium(r, g, b) {
  return r * 256 + g + b / 256 - 32768;
}

export function terrainTile(lat, lng, zoom = 12) {
  const la = +lat, ln = +lng, z = zoom | 0;
  if (!Number.isFinite(la) || !Number.isFinite(ln) || z < 1 || z > 15) return null;
  const n = 2 ** z;
  const x = Math.floor((ln + 180) / 360 * n);
  const rad = la * Math.PI / 180;
  const y = Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n);
  if (x < 0 || y < 0 || x >= n || y >= n) return null;
  return { z, x, y, url: TERRARIUM.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y)) };
}

/** Pixel in a 256 tile for a lat/lng that falls inside it. */
export function tilePixel(lat, lng, tile) {
  if (!tile) return null;
  const n = 2 ** tile.z;
  const fx = (lng + 180) / 360 * n - tile.x;
  const rad = lat * Math.PI / 180;
  const fy = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n - tile.y;
  return { x: Math.max(0, Math.min(255, Math.round(fx * 256))), y: Math.max(0, Math.min(255, Math.round(fy * 256))) };
}

/**
 * Draw a coarse oblique view. pixels is RGBA for a square sample (size x size).
 * Returns the elevation under the pin, or null.
 */
export function drawTerrain(ctx, pixels, size, pin, ring) {
  if (!ctx || !pixels || size < 2) return null;
  const w = ctx.canvas.width, h = ctx.canvas.height;
  ctx.fillStyle = "#d9e2ea";
  ctx.fillRect(0, 0, w, h);
  const step = 2;
  const heights = new Float32Array(size * size);
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    const elev = decodeTerrarium(pixels[o], pixels[o + 1], pixels[o + 2]);
    heights[i] = elev;
    if (elev < min) min = elev;
    if (elev > max) max = elev;
  }
  const span = Math.max(1, max - min);
  const sx = (x, y) => 24 + (x / size) * (w - 80) + (y / size) * 28;
  const sy = (x, y, elev) => 36 + (y / size) * (h - 70) - ((elev - min) / span) * 80;
  for (let y = 0; y < size; y += step) {
    ctx.beginPath();
    for (let x = 0; x < size; x += step) {
      const px = sx(x, y);
      const py = sy(x, y, heights[y * size + x]);
      if (x === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    const shade = Math.round(90 + (y / size) * 80);
    ctx.strokeStyle = `rgb(${shade - 30},${shade},${shade - 40})`;
    ctx.stroke();
  }
  if (ring && ring.length >= 3) {
    ctx.beginPath();
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#8a5a2b";
    ring.forEach((p, i) => {
      const gx = Math.max(0, Math.min(size - 1, p.x / 256 * size));
      const gy = Math.max(0, Math.min(size - 1, p.y / 256 * size));
      const elev = heights[Math.round(gy) * size + Math.round(gx)];
      const px = sx(gx, gy);
      const py = sy(gx, gy, elev);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.stroke();
  }
  let pinElev = null;
  if (pin) {
    const gx = Math.max(0, Math.min(size - 1, Math.round(pin.x / 256 * size)));
    const gy = Math.max(0, Math.min(size - 1, Math.round(pin.y / 256 * size)));
    pinElev = heights[gy * size + gx];
    ctx.fillStyle = "#8a5a2b";
    ctx.beginPath();
    ctx.arc(sx(gx, gy), sy(gx, gy, pinElev), 5, 0, Math.PI * 2);
    ctx.fill();
  }
  return { min, max, pinElev };
}
