import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeTerrarium, terrainTile, tilePixel, drawTerrain } from "../../app/features/site-terrain.js";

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
});

test("the oblique draw marks the pin and the shell does not cache the tiles", () => {
  const size = 4;
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    pixels[i * 4] = 128;
    pixels[i * 4 + 1] = i;
  }
  const calls = [];
  const ctx = {
    canvas: { width: 100, height: 80 },
    fillStyle: "",
    strokeStyle: "",
    fillRect() { calls.push("fill"); },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    stroke() { calls.push("stroke"); },
    arc() { calls.push("arc"); },
    fill() { calls.push("dot"); },
  };
  const drawn = drawTerrain(ctx, pixels, size, { x: 128, y: 128 });
  assert.ok(drawn.pinElev > 0);
  assert.ok(calls.includes("dot"));
  const sw = readFileSync(new URL("../../app/sw.js", import.meta.url), "utf8");
  const app = readFileSync(new URL("../../app/app.js", import.meta.url), "utf8");
  assert.match(sw, /callup-shell-v212-photo-restore-verify/);
  assert.match(sw, /features\/site-terrain\.js/);
  assert.doesNotMatch(sw, /elevation-tiles|cesium|maptiler/i);
  assert.match(app, /data-qld-3d/);
  assert.match(app, /img\.src = tile\.url/);
  assert.doesNotMatch(app, /cesium|maptiler|Cesium\.Ion/i);
});
