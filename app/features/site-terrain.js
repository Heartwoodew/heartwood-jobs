// Keyless terrain for the office 3D site view.
// The detailed surface is one GeoTIFF from the public Queensland DEM
// (1 m LiDAR where the State holds it, otherwise that service's coarser DEM).
// No API key. If that request fails, one Terrarium PNG from AWS Open Data
// is the fallback. Neither image is part of the offline shell.

export const TERRARIUM = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const TERRAIN_CREDIT = "Terrain: AWS Open Data elevation tiles (Terrarium).";
export const QLD_DEM_EXPORT = "https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer/exportImage";
export const DEM_SIZE = 128;
export const DEM_SPAN_M = 160;
export const FALLBACK_ZOOM = 15;
// Set this to false to skip the Queensland DEM and draw Terrarium only.
export const USE_QLD_DEM = true;
export const ZOOM_MIN = 0.45;
export const ZOOM_MAX = 8;
export const DEM_TIMEOUT_MS = 12000;

const CACHE_MAX = 4;
const demCache = new Map();

export function clearDemCache() {
  demCache.clear();
}

export function demCacheKey(lat, lng) {
  return (+lat).toFixed(4) + "," + (+lng).toFixed(4);
}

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

export function tileBounds(tile) {
  if (!tile) return null;
  const n = 2 ** tile.z;
  const west = tile.x / n * 360 - 180;
  const east = (tile.x + 1) / n * 360 - 180;
  const north = Math.atan(Math.sinh(Math.PI * (1 - 2 * tile.y / n))) * 180 / Math.PI;
  const south = Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + 1) / n))) * 180 / Math.PI;
  return { west, south, east, north };
}

export function siteSpan(lat, lng, spanM = DEM_SPAN_M) {
  const la = +lat, ln = +lng, span = +spanM;
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || !Number.isFinite(span) || span < 20) return null;
  const half = span / 2;
  const dLat = half / 111320;
  const cos = Math.cos(la * Math.PI / 180);
  const dLng = half / (111320 * Math.max(0.2, Math.abs(cos)));
  return { west: ln - dLng, south: la - dLat, east: ln + dLng, north: la + dLat };
}

/** One keyless export of a square around the pin. Size is the sample count on each side. */
export function demExportUrl(lat, lng, size = DEM_SIZE, spanM = DEM_SPAN_M) {
  const box = siteSpan(lat, lng, spanM);
  const n = size | 0;
  if (!box || n < 8 || n > 256) return "";
  const bbox = [box.west, box.south, box.east, box.north].map(v => v.toFixed(6)).join(",");
  return QLD_DEM_EXPORT
    + "?bbox=" + bbox
    + "&bboxSR=4326&imageSR=4326&size=" + n + "," + n
    + "&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image";
}

export function demCredit(grid) {
  const spacing = grid ? gridSpacingM(grid) : DEM_SPAN_M / Math.max(1, DEM_SIZE - 1);
  const every = spacing < 10 ? (Math.round(spacing * 10) / 10).toFixed(1) : String(Math.round(spacing));
  return "Elevation: Queensland DEM, about every " + every
    + " m from the public 1 m LiDAR where the State holds it. © State of Queensland (Department of Natural Resources and Mines, Manufacturing, and Regional and Rural Development). CC BY-NC.";
}

function validElevation(v) {
  return Number.isFinite(v) && v > -500 && v < 8000;
}

export function metresSize(grid) {
  const mid = ((grid.north + grid.south) / 2) * Math.PI / 180;
  const heightM = Math.abs(grid.north - grid.south) * 111320;
  const widthM = Math.abs(grid.east - grid.west) * 111320 * Math.max(0.2, Math.abs(Math.cos(mid)));
  return { widthM, heightM };
}

export function gridSpacingM(grid) {
  if (!grid) return 0;
  return metresSize(grid).heightM / Math.max(1, grid.rows - 1);
}

/**
 * heights is row-major, row 0 at the north edge.
 * Scattered holes are filled. A grid that is mostly empty comes back null.
 */
export function buildHeightGrid(input) {
  if (!input) return null;
  const cols = input.width | 0;
  const rows = input.height | 0;
  const src = input.heights;
  const west = +input.west, south = +input.south, east = +input.east, north = +input.north;
  if (cols < 2 || rows < 2 || !src || src.length < cols * rows) return null;
  if (![west, south, east, north].every(Number.isFinite) || !(east > west) || !(north > south)) return null;
  const heights = new Float32Array(cols * rows);
  let min = Infinity, max = -Infinity, valid = 0, sum = 0;
  for (let i = 0; i < cols * rows; i++) {
    const v = +src[i];
    if (!validElevation(v)) { heights[i] = NaN; continue; }
    heights[i] = v;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    valid++;
  }
  if (valid < cols * rows * 0.6) return null;
  const mean = sum / valid;
  for (let pass = 0; pass < 8; pass++) {
    let changed = false;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (Number.isFinite(heights[i])) continue;
        let acc = 0, n = 0;
        for (let rr = r - 1; rr <= r + 1; rr++) {
          for (let cc = c - 1; cc <= c + 1; cc++) {
            if (rr < 0 || cc < 0 || rr >= rows || cc >= cols) continue;
            const h = heights[rr * cols + cc];
            if (Number.isFinite(h)) { acc += h; n++; }
          }
        }
        if (n) { heights[i] = acc / n; changed = true; }
      }
    }
    if (!changed) break;
  }
  for (let i = 0; i < heights.length; i++) if (!Number.isFinite(heights[i])) heights[i] = mean;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < heights.length; i++) {
    if (heights[i] < lo) lo = heights[i];
    if (heights[i] > hi) hi = heights[i];
  }
  return { cols, rows, heights, west, south, east, north, min: lo, max: hi };
}

export function elevationAt(grid, lat, lng) {
  if (!grid) return null;
  const cols = grid.cols, rows = grid.rows;
  const c = (lng - grid.west) / (grid.east - grid.west) * (cols - 1);
  const r = (grid.north - lat) / (grid.north - grid.south) * (rows - 1);
  if (c < -1e-6 || r < -1e-6 || c > cols - 1 + 1e-6 || r > rows - 1 + 1e-6) return null;
  const c0 = Math.max(0, Math.min(cols - 2, Math.floor(Math.min(c, cols - 1.000001))));
  const r0 = Math.max(0, Math.min(rows - 2, Math.floor(Math.min(r, rows - 1.000001))));
  const tx = Math.max(0, Math.min(1, c - c0));
  const ty = Math.max(0, Math.min(1, r - r0));
  const h = grid.heights;
  const v00 = h[r0 * cols + c0];
  const v10 = h[r0 * cols + c0 + 1];
  const v01 = h[(r0 + 1) * cols + c0];
  const v11 = h[(r0 + 1) * cols + c0 + 1];
  const v = v00 * (1 - tx) * (1 - ty) + v10 * tx * (1 - ty) + v01 * (1 - tx) * ty + v11 * tx * ty;
  return Number.isFinite(v) ? v : null;
}

export function gridFromRgba(pixels, size, bounds) {
  const n = size | 0;
  if (!pixels || n < 2 || pixels.length < n * n * 4 || !bounds) return null;
  const heights = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    const o = i * 4;
    heights[i] = decodeTerrarium(pixels[o], pixels[o + 1], pixels[o + 2]);
  }
  const grid = buildHeightGrid({ width: n, height: n, heights, west: bounds.west, south: bounds.south, east: bounds.east, north: bounds.north });
  if (!grid) return null;
  grid.source = "terrarium";
  grid.credit = TERRAIN_CREDIT;
  return grid;
}

function tagValueOffset(view, type, count, value) {
  const sizes = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8 };
  const bytes = (sizes[type] || 1) * count;
  return bytes <= 4 ? null : value;
}

function readLongs(view, type, count, value) {
  if (count === 1) return [type === 3 ? (value & 0xffff) : (value >>> 0)];
  const offset = value;
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(type === 3 ? view.getUint16(offset + i * 2, true) : view.getUint32(offset + i * 4, true));
  }
  return out;
}

/** Little-endian uncompressed float32 GeoTIFF, striped or tiled. Returns null if it is not one of those. */
export function parseDemTiff(input) {
  const bytes = input instanceof ArrayBuffer ? new Uint8Array(input) : input;
  if (!bytes || bytes.length < 16 || bytes[0] !== 0x49 || bytes[1] !== 0x49 || bytes[2] !== 42 || bytes[3] !== 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let ifd = view.getUint32(4, true);
  if (ifd < 8 || ifd + 2 > bytes.length) return null;
  const n = view.getUint16(ifd, true);
  const tags = new Map();
  for (let i = 0; i < n; i++) {
    const at = ifd + 2 + i * 12;
    if (at + 12 > bytes.length) return null;
    const tag = view.getUint16(at, true);
    const type = view.getUint16(at + 2, true);
    const count = view.getUint32(at + 4, true);
    const value = view.getUint32(at + 8, true);
    tags.set(tag, { type, count, value });
  }
  const shortOf = tag => {
    const row = tags.get(tag);
    if (!row) return null;
    return row.count === 1 ? (row.value & 0xffff) : null;
  };
  const width = shortOf(256);
  const height = shortOf(257);
  const bits = shortOf(258);
  const compression = shortOf(259);
  const sampleFormat = shortOf(339);
  if (!width || !height || bits !== 32 || compression !== 1) return null;
  if (sampleFormat != null && sampleFormat !== 3) return null;
  const heights = new Float32Array(width * height);
  const tileW = shortOf(322);
  const tileH = shortOf(323);
  if (tileW && tileH) {
    const offTag = tags.get(324);
    if (!offTag) return null;
    const offsets = readLongs(view, offTag.type, offTag.count, offTag.value);
    const tilesX = Math.ceil(width / tileW);
    for (let ty = 0; ty < Math.ceil(height / tileH); ty++) {
      for (let tx = 0; tx < tilesX; tx++) {
        const start = offsets[ty * tilesX + tx];
        if (start == null || start + 4 > bytes.length) return null;
        for (let r = 0; r < tileH; r++) {
          const imgR = ty * tileH + r;
          if (imgR >= height) break;
          for (let c = 0; c < tileW; c++) {
            const imgC = tx * tileW + c;
            if (imgC >= width) continue;
            heights[imgR * width + imgC] = view.getFloat32(start + (r * tileW + c) * 4, true);
          }
        }
      }
    }
  } else {
    const stripTag = tags.get(273);
    const countTag = tags.get(279);
    if (!stripTag || !countTag) return null;
    const offsets = readLongs(view, stripTag.type, stripTag.count, stripTag.value);
    const rowsPer = shortOf(278) || height;
    let row = 0;
    for (let s = 0; s < offsets.length && row < height; s++) {
      const start = offsets[s];
      const rows = Math.min(rowsPer, height - row);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < width; c++) {
          heights[(row + r) * width + c] = view.getFloat32(start + (r * width + c) * 4, true);
        }
      }
      row += rows;
    }
  }
  let west = null, south = null, east = null, north = null;
  const scaleTag = tags.get(33550);
  const tieTag = tags.get(33922);
  if (scaleTag && tieTag && scaleTag.count >= 2 && tieTag.count >= 5) {
    const scaleAt = tagValueOffset(view, scaleTag.type, scaleTag.count, scaleTag.value);
    const tieAt = tagValueOffset(view, tieTag.type, tieTag.count, tieTag.value);
    if (scaleAt != null && tieAt != null && tieAt + 48 <= bytes.length) {
      const scaleX = view.getFloat64(scaleAt, true);
      const scaleY = view.getFloat64(scaleAt + 8, true);
      const i = view.getFloat64(tieAt, true);
      const j = view.getFloat64(tieAt + 8, true);
      const x = view.getFloat64(tieAt + 24, true);
      const y = view.getFloat64(tieAt + 32, true);
      if (scaleX > 0 && scaleY > 0) {
        west = x - i * scaleX;
        north = y + j * scaleY;
        east = west + width * scaleX;
        south = north - height * scaleY;
      }
    }
  }
  return { width, height, heights, west, south, east, north };
}

function remember(key, grid) {
  if (demCache.has(key)) demCache.delete(key);
  demCache.set(key, grid);
  while (demCache.size > CACHE_MAX) demCache.delete(demCache.keys().next().value);
  return grid;
}

export async function loadQldGrid(lat, lng, fetchImpl, opts = {}) {
  const url = demExportUrl(lat, lng, opts.size || DEM_SIZE, opts.spanM || DEM_SPAN_M);
  if (!url || typeof fetchImpl !== "function") return null;
  const key = demCacheKey(lat, lng);
  if (demCache.has(key)) return demCache.get(key);
  const timeoutMs = opts.timeoutMs || DEM_TIMEOUT_MS;
  const ctrl = typeof AbortController === "function" ? new AbortController() : null;
  let timer = null;
  try {
    const res = await Promise.race([
      fetchImpl(url, { signal: ctrl ? ctrl.signal : undefined, headers: { Accept: "image/tiff,*/*" } }),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          if (ctrl) ctrl.abort();
          reject(new Error("timeout"));
        }, timeoutMs);
      }),
    ]);
    if (!res || !res.ok || typeof res.arrayBuffer !== "function") return null;
    const parsed = parseDemTiff(await res.arrayBuffer());
    if (!parsed) return null;
    const box = siteSpan(lat, lng, opts.spanM || DEM_SPAN_M);
    const grid = buildHeightGrid({
      width: parsed.width,
      height: parsed.height,
      heights: parsed.heights,
      west: parsed.west ?? box.west,
      south: parsed.south ?? box.south,
      east: parsed.east ?? box.east,
      north: parsed.north ?? box.north,
    });
    if (!grid) return null;
    grid.source = "qlddem";
    grid.credit = demCredit(grid);
    return remember(key, grid);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * The 3D surface. USE_QLD_DEM (or opts.useQldDem) picks the source.
 * Queensland is tried first when the switch is on. Terrarium is the
 * other source, and the fallback when Queensland does not answer.
 */
export async function loadSiteElevation(lat, lng, fetchImpl, opts = {}) {
  const useQld = opts.useQldDem != null ? !!opts.useQldDem : USE_QLD_DEM;
  if (useQld) {
    const grid = await loadQldGrid(lat, lng, fetchImpl, opts);
    if (grid) return grid;
  }
  const grid = await loadTerrariumGrid(lat, lng);
  if (!grid) return null;
  if (useQld) grid.credit = "Detailed Queensland elevation was unavailable. " + (grid.credit || TERRAIN_CREDIT);
  return grid;
}

export function loadTerrariumGrid(lat, lng) {
  const tile = terrainTile(lat, lng, FALLBACK_ZOOM);
  if (!tile || typeof Image === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;
    const finish = grid => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(grid || null);
    };
    const timer = setTimeout(() => finish(null), 8000);
    img.onload = () => {
      try {
        const size = DEM_SIZE;
        const sample = document.createElement("canvas");
        sample.width = size;
        sample.height = size;
        const ctx = sample.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, size, size);
        const pixels = ctx.getImageData(0, 0, size, size).data;
        finish(gridFromRgba(pixels, size, tileBounds(tile)));
      } catch {
        finish(null);
      }
    };
    img.onerror = () => finish(null);
    img.src = tile.url;
  });
}

export function contourInterval(min, max) {
  const span = max - min;
  if (!(span > 0)) return 1;
  const target = span / 12;
  const steps = [0.25, 0.5, 1, 2, 5, 10, 20, 50];
  for (const step of steps) if (step >= target - 1e-9) return step;
  return 50;
}

// Marching squares. Corners are NW, NE, SE, SW. Edges are N, E, S, W.
const SQUARE_CASES = [
  [],
  [[3, 0]],
  [[0, 1]],
  [[3, 1]],
  [[1, 2]],
  [[3, 0], [1, 2]],
  [[0, 2]],
  [[3, 2]],
  [[2, 3]],
  [[0, 2]],
  [[0, 1], [2, 3]],
  [[1, 2]],
  [[1, 3]],
  [[0, 1]],
  [[0, 3]],
  [],
];

function edgePoint(edge, c, r, vals, level) {
  const ends = [[0, 1], [1, 2], [2, 3], [3, 0]];
  const corners = [[c, r], [c + 1, r], [c + 1, r + 1], [c, r + 1]];
  const pair = ends[edge];
  const va = vals[pair[0]], vb = vals[pair[1]];
  const t = vb === va ? 0.5 : (level - va) / (vb - va);
  const a = corners[pair[0]], b = corners[pair[1]];
  return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t };
}

/** Contour segments in column/row coordinates. One entry is { ax, ay, bx, by, level }. */
export function contourLines(grid, interval) {
  if (!grid) return [];
  const step = interval || contourInterval(grid.min, grid.max);
  if (!(step > 0) || !(grid.max > grid.min)) return [];
  const cols = grid.cols, rows = grid.rows, h = grid.heights;
  const out = [];
  const start = Math.ceil((grid.min + step * 0.02) / step) * step;
  for (let level = start; level < grid.max - step * 0.02; level += step) {
    if (out.length > 8000) break;
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const vals = [h[r * cols + c], h[r * cols + c + 1], h[(r + 1) * cols + c + 1], h[(r + 1) * cols + c]];
        let mask = 0;
        if (vals[0] >= level) mask |= 1;
        if (vals[1] >= level) mask |= 2;
        if (vals[2] >= level) mask |= 4;
        if (vals[3] >= level) mask |= 8;
        for (const pair of SQUARE_CASES[mask]) {
          const a = edgePoint(pair[0], c, r, vals, level);
          const b = edgePoint(pair[1], c, r, vals, level);
          out.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, level });
        }
      }
    }
  }
  return out;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

export function defaultView() {
  return { yaw: -0.62, pitch: 1.02, zoom: 1, panX: 0, panY: 0, exaggerate: 1.5, datum: 0, distance: 400, focal: 280 };
}

export function zoomView(view, factor) {
  const zoom = clamp((view.zoom || 1) * (Number.isFinite(factor) && factor > 0 ? factor : 1), ZOOM_MIN, ZOOM_MAX);
  return { ...view, zoom };
}

export function wheelZoom(view, deltaY) {
  const delta = Number.isFinite(+deltaY) ? +deltaY : 0;
  return zoomView(view, Math.exp(-delta * 0.0016));
}

export function panView(view, dx, dy) {
  return {
    ...view,
    panX: clamp((view.panX || 0) + (+dx || 0), -1400, 1400),
    panY: clamp((view.panY || 0) + (+dy || 0), -1400, 1400),
  };
}

export function orbitView(view, dYaw, dPitch) {
  return {
    ...view,
    yaw: (view.yaw || 0) + (+dYaw || 0),
    pitch: clamp((view.pitch || 0) + (+dPitch || 0), 0.22, 1.45),
  };
}

export function nudgeView(view, yawSteps, pitchSteps) {
  return orbitView(view, (+yawSteps || 0) * 0.28, (+pitchSteps || 0) * 0.1);
}

function wrapAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function pointerDistance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function pointerAngle(a, b) {
  return Math.atan2(b.y - a.y, b.x - a.x);
}

/**
 * One step of a pointer gesture.
 * One pointer pans. orbit:true (right-drag) rotates and tilts.
 * Two pointers pinch to zoom, twist to rotate, and drag to tilt.
 */
export function applyPointers(view, start, end, opts = {}) {
  if (!start || !end || !start.length || start.length !== end.length) return view;
  if (start.length >= 2) {
    const d0 = pointerDistance(start[0], start[1]);
    const d1 = pointerDistance(end[0], end[1]);
    const twist = wrapAngle(pointerAngle(end[0], end[1]) - pointerAngle(start[0], start[1]));
    const dx = (end[0].x + end[1].x) / 2 - (start[0].x + start[1].x) / 2;
    const dy = (end[0].y + end[1].y) / 2 - (start[0].y + start[1].y) / 2;
    return orbitView(zoomView(view, d0 > 1 ? d1 / d0 : 1), twist + dx * 0.004, dy * 0.005);
  }
  const dx = end[0].x - start[0].x;
  const dy = end[0].y - start[0].y;
  if (opts.orbit) return orbitView(view, dx * 0.008, dy * 0.005);
  return panView(view, dx, dy);
}

/** Oblique camera. x is east metres, y is north metres, z is elevation metres. Screen y grows downward. */
export function projectPoint(p, view, width, height) {
  const exag = view.exaggerate > 0 ? view.exaggerate : 1;
  const z1 = (p.z - (view.datum || 0)) * exag;
  const yaw = view.yaw || 0;
  const pitch = view.pitch || 0;
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const x1 = p.x * cy - p.y * sy;
  const y1 = p.x * sy + p.y * cy;
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const y2 = y1 * cp - z1 * sp;
  const z2 = y1 * sp + z1 * cp;
  const dist = view.distance > 1 ? view.distance : 1;
  const depth = dist - y2;
  const zoom = view.zoom > 0 ? view.zoom : 1;
  const focal = (view.focal > 1 ? view.focal : Math.min(width, height)) * zoom;
  const safe = depth > dist * 0.08 ? depth : dist * 0.08;
  const s = focal / safe;
  return {
    x: width / 2 + x1 * s + (view.panX || 0),
    y: height / 2 - z2 * s + (view.panY || 0),
    depth: safe,
    behind: depth <= dist * 0.08,
  };
}

function shadeColor(nx, ny, nz, t) {
  const sunX = -0.46, sunY = 0.38, sunZ = 0.8;
  const sunL = Math.hypot(sunX, sunY, sunZ);
  const nd = Math.max(0, (nx * sunX + ny * sunY + nz * sunZ) / sunL);
  const light = 0.36 + 0.7 * nd;
  const r = (0.56 + 0.2 * t) * light;
  const g = (0.52 + 0.06 * (1 - t)) * light;
  const b = (0.34 + 0.04 * (1 - t)) * light;
  return [Math.min(1, r), Math.min(1, g), Math.min(1, b)];
}

function buildSurface(grid) {
  const cols = grid.cols, rows = grid.rows;
  const { widthM, heightM } = metresSize(grid);
  const dx = widthM / (cols - 1);
  const dy = heightM / (rows - 1);
  const xyz = new Float32Array(cols * rows * 3);
  const rgb = new Float32Array(cols * rows * 3);
  const span = Math.max(0.01, grid.max - grid.min);
  const hAt = (c, r) => grid.heights[Math.max(0, Math.min(rows - 1, r)) * cols + Math.max(0, Math.min(cols - 1, c))];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const z = grid.heights[i];
      xyz[i * 3] = (c / (cols - 1) - 0.5) * widthM;
      xyz[i * 3 + 1] = (0.5 - r / (rows - 1)) * heightM;
      xyz[i * 3 + 2] = z;
      const dzdx = (hAt(c + 1, r) - hAt(c - 1, r)) / (2 * dx);
      const dzdy = (hAt(c, r - 1) - hAt(c, r + 1)) / (2 * dy);
      let nx = -dzdx, ny = -dzdy, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const col = shadeColor(nx, ny, nz, (z - grid.min) / span);
      rgb[i * 3] = col[0];
      rgb[i * 3 + 1] = col[1];
      rgb[i * 3 + 2] = col[2];
    }
  }
  const idx = new Uint16Array((cols - 1) * (rows - 1) * 6);
  let k = 0;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i = r * cols + c;
      idx[k++] = i;
      idx[k++] = i + cols;
      idx[k++] = i + 1;
      idx[k++] = i + 1;
      idx[k++] = i + cols;
      idx[k++] = i + cols + 1;
    }
  }
  return { xyz, rgb, idx, cols, rows, datum: (grid.min + grid.max) / 2 };
}

export function frameView(grid, width, height, view) {
  const surface = grid._surface || (grid._surface = buildSurface(grid));
  const { widthM, heightM } = metresSize(grid);
  const half = Math.max(widthM, heightM) / 2;
  const next = {
    ...defaultView(),
    ...(view || {}),
    datum: surface.datum,
    distance: Math.max(80, half * 3.1),
    focal: Math.min(width, height) * 0.92,
    zoom: 1,
    panX: 0,
    panY: 0,
  };
  const picks = [0, grid.cols - 1, (grid.rows - 1) * grid.cols, grid.cols * grid.rows - 1];
  let hi = 0;
  for (let i = 1; i < grid.cols * grid.rows; i++) if (surface.xyz[i * 3 + 2] > surface.xyz[hi * 3 + 2]) hi = i;
  picks.push(hi);
  let maxR = 1;
  for (const i of picks) {
    const p = projectPoint({ x: surface.xyz[i * 3], y: surface.xyz[i * 3 + 1], z: surface.xyz[i * 3 + 2] }, next, width, height);
    maxR = Math.max(maxR, Math.abs(p.x - width / 2), Math.abs(p.y - height / 2));
  }
  next.zoom = clamp((Math.min(width, height) * 0.44) / maxR, ZOOM_MIN, ZOOM_MAX);
  return next;
}

function colRowMetres(grid, col, row) {
  const { widthM, heightM } = metresSize(grid);
  return {
    x: (col / (grid.cols - 1) - 0.5) * widthM,
    y: (0.5 - row / (grid.rows - 1)) * heightM,
  };
}

function markerMetres(grid, lat, lng) {
  const z = elevationAt(grid, lat, lng);
  if (z == null) return null;
  const cols = grid.cols, rows = grid.rows;
  const c = (lng - grid.west) / (grid.east - grid.west) * (cols - 1);
  const r = (grid.north - lat) / (grid.north - grid.south) * (rows - 1);
  const m = colRowMetres(grid, c, r);
  return { x: m.x, y: m.y, z };
}

function compileShader(gl, type, src) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

const VERT = `
attribute vec3 aPos;
attribute vec3 aCol;
uniform vec2 uRes;
varying vec3 vCol;
void main() {
  float x = aPos.x / uRes.x * 2.0 - 1.0;
  float y = 1.0 - aPos.y / uRes.y * 2.0;
  gl_Position = vec4(x, y, aPos.z, 1.0);
  vCol = aCol;
}`;
const FRAG = `
precision mediump float;
varying vec3 vCol;
void main() { gl_FragColor = vec4(vCol, 1.0); }`;

function glProgram(gl) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, VERT);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, "aPos");
  gl.bindAttribLocation(prog, 1, "aCol");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  return prog;
}

function cssSize(canvas) {
  const cssW = canvas.clientWidth || 640;
  const cssH = Math.max(260, Math.round(Math.min(460, cssW * 0.66)));
  return { cssW, cssH };
}

function fitCanvas(canvas, dpr) {
  const { cssW, cssH } = cssSize(canvas);
  canvas.style.height = cssH + "px";
  const w = Math.max(2, Math.round(cssW * dpr));
  const h = Math.max(2, Math.round(cssH * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  return { cssW, cssH, w, h };
}

function projectIndex(surface, i, view, cssW, cssH) {
  return projectPoint({
    x: surface.xyz[i * 3],
    y: surface.xyz[i * 3 + 1],
    z: surface.xyz[i * 3 + 2],
  }, view, cssW, cssH);
}

function paint2d(ctx, state, cssW, cssH, dpr) {
  const { surface, view, contours, markers, showContours } = state;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = "#d7e2ea";
  ctx.fillRect(0, 0, cssW, cssH);
  const cols = surface.cols, rows = surface.rows;
  const step = cols > 70 ? 2 : 1;
  for (let r = 0; r < rows - step; r += step) {
    for (let c = 0; c < cols - step; c += step) {
      const i00 = r * cols + c;
      const i10 = i00 + step;
      const i01 = i00 + step * cols;
      const i11 = i01 + step;
      const p00 = projectIndex(surface, i00, view, cssW, cssH);
      const p10 = projectIndex(surface, i10, view, cssW, cssH);
      const p01 = projectIndex(surface, i01, view, cssW, cssH);
      const p11 = projectIndex(surface, i11, view, cssW, cssH);
      const fill = (a, b, d, i) => {
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.lineTo(d.x, d.y);
        ctx.closePath();
        const o = i * 3;
        ctx.fillStyle = "rgb(" + Math.round(surface.rgb[o] * 255) + "," + Math.round(surface.rgb[o + 1] * 255) + "," + Math.round(surface.rgb[o + 2] * 255) + ")";
        ctx.fill();
      };
      fill(p00, p01, p10, i00);
      fill(p10, p01, p11, i11);
    }
  }
  if (showContours && contours.length) {
    ctx.beginPath();
    ctx.strokeStyle = "rgba(70,48,28,0.55)";
    ctx.lineWidth = 1;
    for (const line of contours) {
      const a = projectPoint({ x: line.ax, y: line.ay, z: line.z }, view, cssW, cssH);
      const b = projectPoint({ x: line.bx, y: line.by, z: line.z }, view, cssW, cssH);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
  }
  drawMarkers2d(ctx, state, cssW, cssH);
}

function drawMarkers2d(ctx, state, cssW, cssH) {
  for (const mark of state.marks) {
    const p = projectPoint(mark, state.view, cssW, cssH);
    ctx.beginPath();
    ctx.fillStyle = "#fff";
    ctx.arc(p.x, p.y, mark.kind === "tip" ? 8 : 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = mark.kind === "tip" ? "#b45309" : "#8a5a2b";
    if (mark.kind === "tip") {
      ctx.fillRect(p.x - 5, p.y - 5, 10, 10);
    } else {
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.strokeStyle = "#8a5a2b";
  ctx.lineWidth = 2;
  for (const ring of state.rings) {
    if (ring.length < 2) continue;
    ctx.beginPath();
    ring.forEach((pt, i) => {
      const p = projectPoint(pt, state.view, cssW, cssH);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.stroke();
  }
}

function paintGl(gl, state, cssW, cssH, dpr) {
  const { surface, view, prog } = state;
  const n = surface.cols * surface.rows;
  if (!state.vert || state.vert.length !== n * 6) state.vert = new Float32Array(n * 6);
  const buf = state.vert;
  const depthScale = (view.distance || 1) * 4;
  for (let i = 0; i < n; i++) {
    const p = projectIndex(surface, i, view, cssW, cssH);
    const o = i * 6;
    buf[o] = p.x * dpr;
    buf[o + 1] = p.y * dpr;
    buf[o + 2] = Math.max(0, Math.min(1, p.depth / depthScale));
    buf[o + 3] = surface.rgb[i * 3];
    buf[o + 4] = surface.rgb[i * 3 + 1];
    buf[o + 5] = surface.rgb[i * 3 + 2];
  }
  gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
  gl.clearColor(0.843, 0.886, 0.918, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(prog);
  gl.uniform2f(state.uRes, gl.canvas.width, gl.canvas.height);
  gl.bindBuffer(gl.ARRAY_BUFFER, state.vbo);
  gl.bufferData(gl.ARRAY_BUFFER, buf, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  gl.enable(gl.DEPTH_TEST);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, state.ebo);
  gl.drawElements(gl.TRIANGLES, surface.idx.length, gl.UNSIGNED_SHORT, 0);
  if (state.showContours && state.contourBuf && state.contourBuf.length) {
    const lines = state.contourBuf;
    const count = lines.length / 6;
    if (!state.lineVert || state.lineVert.length !== count * 2 * 6) state.lineVert = new Float32Array(count * 2 * 6);
    const lv = state.lineVert;
    let w = 0;
    for (let i = 0; i < count; i++) {
      const ax = lines[i * 6], ay = lines[i * 6 + 1], az = lines[i * 6 + 2];
      const bx = lines[i * 6 + 3], by = lines[i * 6 + 4], bz = lines[i * 6 + 5];
      for (const pt of [{ x: ax, y: ay, z: az }, { x: bx, y: by, z: bz }]) {
        const p = projectPoint(pt, view, cssW, cssH);
        lv[w++] = p.x * dpr;
        lv[w++] = p.y * dpr;
        lv[w++] = Math.max(0, Math.min(1, p.depth / depthScale - 0.002));
        lv[w++] = 0.32;
        lv[w++] = 0.22;
        lv[w++] = 0.12;
      }
    }
    gl.bufferData(gl.ARRAY_BUFFER, lv.subarray(0, w), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    gl.drawArrays(gl.LINES, 0, w / 6);
  }
  gl.disable(gl.DEPTH_TEST);
  paintMarksGl(gl, state, cssW, cssH, dpr);
}

function paintMarksGl(gl, state, cssW, cssH, dpr) {
  const bits = [];
  const tri = (x0, y0, x1, y1, x2, y2, r, g, b) => {
    bits.push(x0, y0, 0, r, g, b, x1, y1, 0, r, g, b, x2, y2, 0, r, g, b);
  };
  const addDisc = (x, y, radius, r, g, b) => {
    const n = 12;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      tri(x, y, x + Math.cos(a0) * radius, y + Math.sin(a0) * radius, x + Math.cos(a1) * radius, y + Math.sin(a1) * radius, r, g, b);
    }
  };
  for (const mark of state.marks) {
    const p = projectPoint(mark, state.view, cssW, cssH);
    const x = p.x * dpr, y = p.y * dpr;
    addDisc(x, y, 8 * dpr, 1, 1, 1);
    if (mark.kind === "tip") {
      const s = 5.5 * dpr;
      tri(x - s, y - s, x + s, y - s, x + s, y + s, 0.706, 0.325, 0.035);
      tri(x - s, y - s, x + s, y + s, x - s, y + s, 0.706, 0.325, 0.035);
    } else {
      addDisc(x, y, 5.5 * dpr, 0.541, 0.353, 0.169);
    }
  }
  const triVerts = bits.length / 6;
  for (const ring of state.rings) {
    if (ring.length < 2) continue;
    for (let i = 0; i < ring.length; i++) {
      const a = projectPoint(ring[i], state.view, cssW, cssH);
      const b = projectPoint(ring[(i + 1) % ring.length], state.view, cssW, cssH);
      bits.push(a.x * dpr, a.y * dpr, 0, 0.541, 0.353, 0.169, b.x * dpr, b.y * dpr, 0, 0.541, 0.353, 0.169);
    }
  }
  if (!bits.length) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, state.vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(bits), gl.DYNAMIC_DRAW);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
  if (triVerts) gl.drawArrays(gl.TRIANGLES, 0, triVerts);
  const lineVerts = bits.length / 6 - triVerts;
  if (lineVerts > 0) gl.drawArrays(gl.LINES, triVerts, lineVerts);
}

function prepareMarks(grid, markers) {
  const marks = [];
  const rings = [];
  for (const mark of markers || []) {
    if (!mark) continue;
    if (mark.kind === "ring" && mark.points) {
      const ring = [];
      for (const pt of mark.points) {
        const m = markerMetres(grid, +pt.lat, +pt.lng);
        if (m) ring.push(m);
      }
      if (ring.length >= 2) rings.push(ring);
      continue;
    }
    const m = markerMetres(grid, +mark.lat, +mark.lng);
    if (!m) continue;
    marks.push({ ...m, kind: mark.kind === "tip" ? "tip" : "pin" });
  }
  return { marks, rings };
}

function prepareContours(grid) {
  const lines = contourLines(grid);
  const buf = new Float32Array(lines.length * 6);
  const draw = [];
  lines.forEach((line, i) => {
    const a = colRowMetres(grid, line.ax, line.ay);
    const b = colRowMetres(grid, line.bx, line.by);
    buf[i * 6] = a.x;
    buf[i * 6 + 1] = a.y;
    buf[i * 6 + 2] = line.level;
    buf[i * 6 + 3] = b.x;
    buf[i * 6 + 4] = b.y;
    buf[i * 6 + 5] = line.level;
    draw.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, z: line.level });
  });
  return { buf, draw };
}

/**
 * Draw into canvas and listen for wheel, drag, pinch, and the buttons in the wrap.
 * Returns a controller. Calling it again on the same canvas replaces the previous one.
 */
export function mountSiteView(canvas, grid, markers) {
  if (!canvas || !grid) return null;
  if (canvas._siteDestroy) canvas._siteDestroy();
  const surface = grid._surface || (grid._surface = buildSurface(grid));
  const contours = prepareContours(grid);
  const placed = prepareMarks(grid, markers);
  const wrap = canvas.closest ? canvas.closest("[data-qld-3d-wrap]") : null;
  const dpr = Math.min(2, (typeof devicePixelRatio === "number" ? devicePixelRatio : 1) || 1);
  let gl = null;
  try { gl = canvas.getContext("webgl", { alpha: false, antialias: true, depth: true }); }
  catch { gl = null; }
  const prog = gl ? glProgram(gl) : null;
  const useGl = !!(gl && prog);
  const ctx2d = useGl ? null : canvas.getContext("2d");
  const state = {
    surface, view: null, showContours: true, marks: placed.marks, rings: placed.rings,
    contours: contours.draw, contourBuf: contours.buf, gl, prog, ctx2d, dpr: useGl ? dpr : 1,
  };
  if (useGl) {
    state.vbo = gl.createBuffer();
    state.ebo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, state.ebo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, surface.idx, gl.STATIC_DRAW);
    state.uRes = gl.getUniformLocation(prog, "uRes");
    gl.enable(gl.DEPTH_TEST);
  }
  const size = () => fitCanvas(canvas, state.dpr);
  const first = size();
  state.home = frameView(grid, first.cssW, first.cssH, { exaggerate: 1.5 });
  state.view = { ...state.home };
  const draw = () => {
    const box = size();
    if (useGl) paintGl(gl, state, box.cssW, box.cssH, state.dpr);
    else if (ctx2d) paint2d(ctx2d, state, box.cssW, box.cssH, state.dpr);
  };
  const pointers = new Map();
  const snapshot = () => [...pointers.entries()].sort((a, b) => a[0] - b[0]).map(row => row[1]);
  const onWheel = ev => {
    ev.preventDefault();
    state.view = wheelZoom(state.view, ev.deltaY);
    draw();
  };
  const onDown = ev => {
    if (ev.button != null && ev.button !== 0 && ev.button !== 2) return;
    if (canvas.setPointerCapture) {
      try { canvas.setPointerCapture(ev.pointerId); } catch { /* already gone */ }
    }
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, button: ev.button || 0 });
    ev.preventDefault();
  };
  const onMove = ev => {
    if (!pointers.has(ev.pointerId)) return;
    ev.preventDefault();
    const before = snapshot();
    const prev = pointers.get(ev.pointerId);
    pointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY, button: prev.button });
    const after = snapshot();
    const orbit = before.length < 2 && before.some(p => p.button === 2);
    state.view = applyPointers(state.view, before, after, { orbit });
    draw();
  };
  const onUp = ev => { pointers.delete(ev.pointerId); };
  const onMenu = ev => ev.preventDefault();
  canvas.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("contextmenu", onMenu);
  const buttons = [];
  const listen = (el, type, fn) => {
    if (!el) return;
    el.addEventListener(type, fn);
    buttons.push([el, type, fn]);
  };
  if (wrap) {
    listen(wrap.querySelector("[data-qld-3d-reset]"), "click", () => {
      state.view = { ...state.home };
      const slider = wrap.querySelector("[data-qld-3d-exag]");
      if (slider) slider.value = String(state.home.exaggerate);
      const box = wrap.querySelector("[data-qld-3d-contours]");
      if (box) box.checked = true;
      state.showContours = true;
      draw();
    });
    wrap.querySelectorAll("[data-qld-3d-yaw]").forEach(btn => {
      listen(btn, "click", () => {
        state.view = nudgeView(state.view, +btn.getAttribute("data-qld-3d-yaw"), 0);
        draw();
      });
    });
    wrap.querySelectorAll("[data-qld-3d-pitch]").forEach(btn => {
      listen(btn, "click", () => {
        state.view = nudgeView(state.view, 0, +btn.getAttribute("data-qld-3d-pitch"));
        draw();
      });
    });
    const slider = wrap.querySelector("[data-qld-3d-exag]");
    listen(slider, "input", () => {
      const n = +slider.value;
      state.view = { ...state.view, exaggerate: n > 0 ? n : 1 };
      draw();
    });
    const box = wrap.querySelector("[data-qld-3d-contours]");
    listen(box, "change", () => {
      state.showContours = !!(box && box.checked);
      draw();
    });
  }
  let ro = null;
  if (typeof ResizeObserver === "function") {
    ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
  }
  draw();
  const destroy = () => {
    canvas.removeEventListener("wheel", onWheel);
    canvas.removeEventListener("pointerdown", onDown);
    canvas.removeEventListener("pointermove", onMove);
    canvas.removeEventListener("pointerup", onUp);
    canvas.removeEventListener("pointercancel", onUp);
    canvas.removeEventListener("contextmenu", onMenu);
    for (const [el, type, fn] of buttons) el.removeEventListener(type, fn);
    if (ro) ro.disconnect();
    if (canvas._siteDestroy === destroy) canvas._siteDestroy = null;
  };
  canvas._siteDestroy = destroy;
  return {
    draw,
    destroy,
    reset() {
      state.view = { ...state.home };
      draw();
    },
    getView: () => state.view,
  };
}
