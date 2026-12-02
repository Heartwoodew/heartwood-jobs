import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEM_SIZE, DEM_SPAN_M, FALLBACK_ZOOM, QLD_DEM_EXPORT, TERRAIN_CREDIT, USE_QLD_DEM, ZOOM_MAX, ZOOM_MIN,
  applyPointers, buildHeightGrid, clearDemCache, contourInterval, contourLines, decodeTerrarium,
  defaultView, demCacheKey, demCredit, demExportUrl, elevationAt, frameView, gridFromRgba,
  gridSpacingM, loadQldGrid, loadSiteElevation, metresSize, orbitView, panView, parseDemTiff, projectPoint,
  siteSpan, terrainTile, tileBounds, tilePixel, wheelZoom, zoomView,
} from "../../app/features/site-terrain.js";
import { qldPanelHtml } from "../../app/features/qld-globe.js";

function writeU16(view, at, n) { view.setUint16(at, n, true); }
function writeU32(view, at, n) { view.setUint32(at, n, true); }
function writeF64(view, at, n) { view.setFloat64(at, n, true); }

/** Little-endian float32 GeoTIFF, one strip or one padded tile, with a tie point. */
function encodeTiff({ width, height, values, tileW, tileH, west, north, scaleX, scaleY }) {
  const tiled = tileW > 0 && tileH > 0;
  const tw = tiled ? tileW : width;
  const th = tiled ? tileH : height;
  const tilesX = Math.ceil(width / tw);
  const tilesY = Math.ceil(height / th);
  const blocks = [];
  for (let ty = 0; ty < tilesY; ty++) {
    for (let tx = 0; tx < tilesX; tx++) {
      const block = new Float32Array(tw * th);
      for (let r = 0; r < th; r++) {
        for (let c = 0; c < tw; c++) {
          const ir = ty * th + r, ic = tx * tw + c;
          block[r * tw + c] = ir < height && ic < width ? values[ir * width + ic] : 0;
        }
      }
      blocks.push(block);
    }
  }
  const tags = [
    [256, 3, 1],
    [257, 3, 1],
    [258, 3, 1],
    [259, 3, 1],
  ];
  if (tiled) tags.push([322, 3, 1], [323, 3, 1], [324, 4, blocks.length], [325, 4, blocks.length]);
  else tags.push([273, 4, 1], [278, 3, 1], [279, 4, 1]);
  tags.push([339, 3, 1], [33550, 12, 3], [33922, 12, 6]);
  const ifdBytes = 2 + tags.length * 12 + 4;
  const longBytes = blocks.length > 1 ? blocks.length * 4 * 2 : 0;
  const doubleBytes = 9 * 8;
  const pixelBytes = blocks.reduce((n, b) => n + b.byteLength, 0);
  const buf = new ArrayBuffer(8 + ifdBytes + longBytes + doubleBytes + pixelBytes);
  const view = new DataView(buf);
  writeU16(view, 0, 0x4949);
  writeU16(view, 2, 42);
  writeU32(view, 4, 8);
  let cursor = 8 + ifdBytes;
  const longAt = cursor;
  cursor += longBytes;
  const scaleAt = cursor;
  cursor += 24;
  const tieAt = cursor;
  cursor += 48;
  const blockAt = blocks.map(block => {
    const at = cursor;
    new Uint8Array(buf, at, block.byteLength).set(new Uint8Array(block.buffer));
    cursor += block.byteLength;
    return at;
  });
  if (blocks.length > 1) {
    blockAt.forEach((at, i) => writeU32(view, longAt + i * 4, at));
    blocks.forEach((block, i) => writeU32(view, longAt + blocks.length * 4 + i * 4, block.byteLength));
  }
  writeF64(view, scaleAt, scaleX);
  writeF64(view, scaleAt + 8, scaleY);
  writeF64(view, scaleAt + 16, 0);
  writeF64(view, tieAt, 0);
  writeF64(view, tieAt + 8, 0);
  writeF64(view, tieAt + 16, 0);
  writeF64(view, tieAt + 24, west);
  writeF64(view, tieAt + 32, north);
  writeF64(view, tieAt + 40, 0);
  const inline = {
    256: width, 257: height, 258: 32, 259: 1, 339: 3,
    322: tw, 323: th,
    324: blocks.length === 1 ? blockAt[0] : longAt,
    325: blocks.length === 1 ? blocks[0].byteLength : longAt + blocks.length * 4,
    273: blockAt[0], 278: height, 279: blocks[0].byteLength,
    33550: scaleAt, 33922: tieAt,
  };
  writeU16(view, 8, tags.length);
  tags.forEach((row, i) => {
    const at = 10 + i * 12;
    writeU16(view, at, row[0]);
    writeU16(view, at + 2, row[1]);
    writeU32(view, at + 4, row[2]);
    writeU32(view, at + 8, inline[row[0]] >>> 0);
  });
  writeU32(view, 10 + tags.length * 12, 0);
  return buf;
}

function rampGrid() {
  const cols = 4, rows = 4;
  const heights = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) heights[r * cols + c] = 40 + c * 2 + r;
  }
  return buildHeightGrid({ width: cols, height: rows, heights, west: 152.75, south: -27.68, east: 152.752, north: -27.678 });
}

test("terrarium height and tile url need no key", () => {
  assert.equal(decodeTerrarium(128, 0, 0), 0);
  assert.equal(Math.round(decodeTerrarium(128, 10, 0)), 10);
  const tile = terrainTile(-27.677817, 152.759898, 12);
  assert.ok(tile);
  assert.match(tile.url, /^https:\/\/s3\.amazonaws\.com\/elevation-tiles-prod\/terrarium\/12\/\d+\/\d+\.png$/);
  assert.doesNotMatch(tile.url, /api_key|access_token|cesium/i);
  const px = tilePixel(-27.677817, 152.759898, tile);
  assert.ok(px.x >= 0 && px.x <= 255 && px.y >= 0 && px.y <= 255);
  assert.equal(terrainTile(0, 0, 0), null);
  assert.equal(FALLBACK_ZOOM, 15);
  const fine = terrainTile(-27.677817, 152.759898, FALLBACK_ZOOM);
  assert.match(fine.url, /\/15\//);
  const bounds = tileBounds(fine);
  assert.ok(bounds.west < 152.759898 && bounds.east > 152.759898);
  assert.ok(bounds.south < -27.677817 && bounds.north > -27.677817);
});

test("the Queensland DEM export is a dense keyless grid", () => {
  const url = demExportUrl(-27.677817, 152.759898);
  assert.match(url, new RegExp(QLD_DEM_EXPORT.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(url, /format=tiff/);
  assert.match(url, /pixelType=F32/);
  assert.match(url, new RegExp("size=" + DEM_SIZE + "," + DEM_SIZE));
  assert.doesNotMatch(url, /api_key|access_token|cesium|maptiler|[?&]key=/i);
  assert.equal(demExportUrl(91, 0), "");
  const box = siteSpan(-27.677817, 152.759898, DEM_SPAN_M);
  const northSouth = (box.north - box.south) * 111320;
  assert.ok(northSouth > DEM_SPAN_M - 1 && northSouth < DEM_SPAN_M + 1);
  const heights = new Float32Array(DEM_SIZE * DEM_SIZE).fill(48);
  const grid = buildHeightGrid({ width: DEM_SIZE, height: DEM_SIZE, heights, ...box });
  const spacing = gridSpacingM(grid);
  assert.ok(spacing > 0.8 && spacing < 2, "spacing " + spacing);
  assert.match(demCredit(grid), /Queensland DEM/);
  assert.match(demCredit(grid), /1 m LiDAR/);
  assert.match(demCredit(grid), /State of Queensland/);
  assert.match(demCredit(grid), /CC BY-NC/);
  assert.match(TERRAIN_CREDIT, /AWS Open Data/);
  assert.doesNotMatch(demCredit(grid) + TERRAIN_CREDIT, /\$|invoice|price/i);
});

test("a height grid fills holes and samples the pin", () => {
  const heights = new Float32Array([10, 12, 14, 20, -9999, 24, 30, 32, 34]);
  const grid = buildHeightGrid({ width: 3, height: 3, heights, west: 152, south: -27.7, east: 152.002, north: -27.698 });
  assert.equal(grid.cols, 3);
  assert.ok(Number.isFinite(grid.heights[4]));
  assert.ok(grid.heights[4] > 12 && grid.heights[4] < 32);
  assert.equal(elevationAt(grid, -27.698, 152), 10);
  const mid = elevationAt(grid, -27.699, 152.001);
  assert.ok(Math.abs(mid - grid.heights[4]) < 0.01);
  assert.equal(elevationAt(grid, 0, 0), null);
  assert.equal(buildHeightGrid({ width: 3, height: 3, heights: new Float32Array(9).fill(-9999), west: 0, south: 0, east: 1, north: 1 }), null);
  const pixels = new Uint8ClampedArray(2 * 2 * 4);
  for (let i = 0; i < 4; i++) {
    pixels[i * 4] = 128;
    pixels[i * 4 + 1] = 5 + i;
  }
  const fromTile = gridFromRgba(pixels, 2, { west: 1, south: -2, east: 2, north: -1 });
  assert.equal(fromTile.source, "terrarium");
  assert.equal(Math.round(fromTile.heights[0]), 5);
});

test("a tiled float GeoTIFF keeps its heights and its tie point", () => {
  const values = [10, 20, 30, 40];
  const buf = encodeTiff({
    width: 2, height: 2, values, tileW: 4, tileH: 4,
    west: 152, north: -27, scaleX: 0.001, scaleY: 0.001,
  });
  const parsed = parseDemTiff(buf);
  assert.equal(parsed.width, 2);
  assert.equal(parsed.height, 2);
  assert.deepEqual([...parsed.heights], [10, 20, 30, 40]);
  assert.ok(Math.abs(parsed.west - 152) < 1e-9);
  assert.ok(Math.abs(parsed.north - -27) < 1e-9);
  assert.ok(Math.abs(parsed.east - 152.002) < 1e-9);
  assert.ok(Math.abs(parsed.south - -27.002) < 1e-9);
  const strip = encodeTiff({
    width: 2, height: 2, values: [1, 2, 3, 4],
    west: 150, north: -20, scaleX: 0.01, scaleY: 0.02,
  });
  const rows = parseDemTiff(strip);
  assert.deepEqual([...rows.heights], [1, 2, 3, 4]);
  assert.equal(parseDemTiff(new Uint8Array([1, 2, 3, 4])), null);
  const grid = buildHeightGrid(parsed);
  assert.equal(elevationAt(grid, -27, 152), 10);
});

test("loadQldGrid caches a good grid and gives up on a stall", async () => {
  clearDemCache();
  const buf = encodeTiff({
    width: 2, height: 2, values: [41, 42, 43, 44],
    west: 152.75, north: -27.67, scaleX: 0.001, scaleY: 0.001,
  });
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    return { ok: true, arrayBuffer: async () => buf };
  };
  const grid = await loadQldGrid(-27.6705, 152.7505, fetchImpl, { timeoutMs: 1000 });
  assert.equal(grid.source, "qlddem");
  assert.equal(grid.heights[0], 41);
  assert.match(grid.credit, /Queensland DEM/);
  const again = await loadQldGrid(-27.6705, 152.7505, fetchImpl, { timeoutMs: 1000 });
  assert.equal(again, grid);
  assert.equal(calls, 1);
  assert.equal(demCacheKey(-27.67051, 152.75051), demCacheKey(-27.67049, 152.75049));
  clearDemCache();
  const bad = await loadQldGrid(-27.2, 153.2, async () => ({ ok: false }), { timeoutMs: 200 });
  assert.equal(bad, null);
  const t0 = Date.now();
  const stalled = await loadQldGrid(-27.3, 153.3, () => new Promise(() => {}), { timeoutMs: 40 });
  assert.equal(stalled, null);
  assert.ok(Date.now() - t0 < 400);
});

test("USE_QLD_DEM is the switch, on by default, and off skips the Queensland request", async () => {
  assert.equal(USE_QLD_DEM, true);
  clearDemCache();
  let calls = 0;
  const skipped = await loadSiteElevation(-27.41, 153.01, () => { calls++; return { ok: false }; }, { useQldDem: false, timeoutMs: 200 });
  assert.equal(calls, 0);
  assert.equal(skipped, null);
  clearDemCache();
  const buf = encodeTiff({
    width: 2, height: 2, values: [11, 12, 13, 14],
    west: 152.1, north: -27.4, scaleX: 0.001, scaleY: 0.001,
  });
  const grid = await loadSiteElevation(-27.4005, 152.1005, async () => ({ ok: true, arrayBuffer: async () => buf }), { useQldDem: true, timeoutMs: 1000 });
  assert.equal(grid.source, "qlddem");
  assert.match(grid.credit, /Queensland DEM/);
});

test("zoom, pan, pinch and tilt stay inside their limits", () => {
  const home = defaultView();
  assert.equal(panView(home, 12, -4).panX, 12);
  assert.equal(panView(home, 12, -4).panY, -4);
  assert.equal(panView(home, 12, -4).yaw, home.yaw);
  let zoomed = home;
  for (let i = 0; i < 30; i++) zoomed = zoomView(zoomed, 2);
  assert.equal(zoomed.zoom, ZOOM_MAX);
  let shrunk = home;
  for (let i = 0; i < 30; i++) shrunk = zoomView(shrunk, 0.5);
  assert.equal(shrunk.zoom, ZOOM_MIN);
  assert.ok(wheelZoom(home, 120).zoom < home.zoom);
  assert.ok(wheelZoom(home, -120).zoom > home.zoom);
  const dragged = applyPointers(home, [{ x: 0, y: 0 }], [{ x: 30, y: -8 }]);
  assert.equal(dragged.panX, 30);
  assert.equal(dragged.panY, -8);
  assert.equal(dragged.yaw, home.yaw);
  const spun = applyPointers(home, [{ x: 0, y: 0 }], [{ x: 40, y: 20 }], { orbit: true });
  assert.ok(spun.yaw > home.yaw);
  assert.ok(spun.pitch > home.pitch);
  assert.equal(spun.panX, 0);
  const pinched = applyPointers(home, [{ x: 0, y: 0 }, { x: 10, y: 0 }], [{ x: 0, y: 0 }, { x: 30, y: 0 }]);
  assert.ok(pinched.zoom > home.zoom * 2.5);
  const twisted = applyPointers(home, [{ x: 0, y: 0 }, { x: 0, y: 20 }], [{ x: 20, y: 0 }, { x: 0, y: 0 }]);
  assert.notEqual(twisted.yaw, home.yaw);
  let tilt = home;
  for (let i = 0; i < 40; i++) tilt = orbitView(tilt, 0, 1);
  assert.equal(tilt.pitch, 1.45);
  const far = panView(home, 5000, -5000);
  assert.equal(far.panX, 1400);
  assert.equal(far.panY, -1400);
});

test("the framed view keeps the ground and a higher point sits above a lower one", () => {
  const grid = rampGrid();
  const view = frameView(grid, 640, 400);
  const { widthM, heightM } = metresSize(grid);
  for (const [x, y] of [[-widthM / 2, -heightM / 2], [widthM / 2, -heightM / 2], [-widthM / 2, heightM / 2], [widthM / 2, heightM / 2]]) {
    const p = projectPoint({ x, y, z: grid.max }, view, 640, 400);
    assert.ok(p.x > -20 && p.x < 660, "x " + p.x);
    assert.ok(p.y > -20 && p.y < 420, "y " + p.y);
  }
  const flat = { ...view, datum: 50, exaggerate: 1.5 };
  const low = projectPoint({ x: 0, y: 0, z: 50 }, flat, 400, 300);
  const high = projectPoint({ x: 0, y: 0, z: 80 }, flat, 400, 300);
  assert.ok(high.y < low.y);
  const east = projectPoint({ x: 30, y: 0, z: 50 }, flat, 400, 300);
  assert.ok(east.x > low.x);
  const centre = projectPoint({ x: 0, y: 0, z: elevationAt(grid, (grid.north + grid.south) / 2, (grid.west + grid.east) / 2) }, view, 640, 400);
  assert.ok(centre.x > 160 && centre.x < 480);
  assert.ok(centre.y > 60 && centre.y < 340);
});

test("contour lines follow a level and a flat grid has none", () => {
  const heights = new Float32Array([0, 2, 0, 2]);
  const grid = buildHeightGrid({ width: 2, height: 2, heights, west: 0, south: 0, east: 1, north: 1 });
  assert.equal(contourInterval(40, 52), 1);
  const lines = contourLines(grid, 1);
  assert.ok(lines.length >= 1);
  for (const line of lines) {
    for (const [col, row] of [[line.ax, line.ay], [line.bx, line.by]]) {
      const lat = grid.north - (row / (grid.rows - 1)) * (grid.north - grid.south);
      const lng = grid.west + (col / (grid.cols - 1)) * (grid.east - grid.west);
      assert.ok(Math.abs(elevationAt(grid, lat, lng) - line.level) < 1e-4);
    }
  }
  const flat = buildHeightGrid({ width: 2, height: 2, heights: new Float32Array([5, 5, 5, 5]), west: 0, south: 0, east: 1, north: 1 });
  assert.deepEqual(contourLines(flat, 1), []);
});

test("the 3D control stays on the office panel and the shell does not cache the elevation hosts", () => {
  assert.equal(qldPanelHtml({ office: false, job: { address: "Lot 60" } }), "");
  const panel = qldPanelHtml({ office: true, job: { address: "Lot 60" } });
  assert.match(panel, /data-qld-3d>/);
  assert.match(panel, /data-qld-3d-wrap hidden/);
  assert.match(panel, /Reset view/);
  assert.match(panel, /data-qld-3d-yaw="-1"/);
  assert.match(panel, /data-qld-3d-pitch/);
  assert.match(panel, /data-qld-3d-exag/);
  assert.match(panel, /data-qld-3d-contours/);
  assert.doesNotMatch(panel, /\$|invoice|price/i);
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../app/styles.css", import.meta.url), "utf8");
  const src = readFileSync(new URL("../../app/features/site-terrain.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v208-3d-site/);
  assert.match(sw, /features\/site-terrain\.js/);
  assert.doesNotMatch(sw, /elevation-tiles|cesium|maptiler|spatial-img/i);
  assert.match(app, /loadSiteElevation/);
  assert.match(app, /mountSiteView/);
  assert.match(app, /data-qld-3d/);
  assert.match(src, /export const USE_QLD_DEM = true/);
  const edit = app.slice(app.indexOf("function editJob"), app.indexOf("function jobTabList"));
  const siteHead = edit.indexOf("<h4>Site</h4>");
  assert.ok(siteHead > 0 && edit.indexOf("qldPanelHtml") > siteHead);
  assert.match(app, /t === "site" && P\.site/);
  const crew = app.slice(app.indexOf("function renderOpDetail"), app.indexOf("const logEntry"));
  assert.match(crew, /data-jtab="site"/);
  assert.doesNotMatch(crew, /data-qld-3d/);
  assert.doesNotMatch(app, /cesium|maptiler|Cesium\.Ion/i);
  assert.match(src, /passive:\s*false/);
  assert.match(src, /preventDefault/);
  assert.match(src, /pointerdown/);
  assert.match(css, /touch-action:\s*none/);
});
