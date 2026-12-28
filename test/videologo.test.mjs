import assert from "node:assert/strict";
import { test } from "node:test";

for (const name of ["alpha", "watermark", "videologo"]) await import(`../${name}.js`);
const { GWC, GWC_VIDEO_LOGO: { WHITE, area, learn, halve, clean } } = globalThis;

// Brightness of a moving scene: soft waves and dark bars that pass behind the logo.
function scene(side, time) {
  return Uint8Array.from({ length: side * side }, (_, i) => {
    const x = (i % side) + time * 3, y = Math.floor(i / side) + time;
    return 80 + 40 * Math.sin(x / 17) + 25 * Math.cos(y / 11) - (x % 90 < 25 ? 30 : 0);
  });
}

// White logo with a brighter rim, as the sharpened logo in real clips.
function stamp(frame, place) {
  const shape = GWC.resize(GWC.maps.old96, place.size), out = frame.slice();
  const at = (x, y) => (x < 0 || y < 0 || x >= place.size || y >= place.size ? 0 : shape[y * place.size + x]);
  for (let y = 0; y < place.size; y++) for (let x = 0; x < place.size; x++) {
    const rim = [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([u, v]) => at(x + u, y + v) < 0.5);
    const a = at(x, y) * (rim ? 0.38 : 0.3), i = (place.pad + y) * place.side + place.pad + x;
    out[i] = Math.round(a * WHITE + (1 - a) * out[i]);
  }
  return out;
}

for (const [width, height] of [[1280, 720], [1920, 1080], [1080, 1920]]) {
  test(`learns and removes the logo of a ${width}x${height} video`, () => {
    const place = area(width, height), originals = Array.from({ length: 40 }, (_, t) => scene(place.side, t));
    const logo = learn(originals.map((frame) => stamp(frame, place)), place);
    assert.equal(logo?.core, 0.3);
    assert.equal(logo.size, place.size);
    for (const t of [0, 13, 39]) {
      const frame = stamp(originals[t], place);
      clean(frame, logo, WHITE);
      const error = frame.reduce((sum, v, i) => sum + Math.abs(v - originals[t][i]), 0) / frame.length;
      assert.ok(error < 1, `mean error ${error}`);
    }
  });
}

test("finds the known place in a 1080p clip", () => {
  const { left, top, pad, size } = area(1920, 1080);
  assert.deepEqual([left + pad, top + pad, size], [1704, 864, 72]);
});

test("a video without a logo is left alone", () => {
  const place = area(1920, 1080);
  assert.equal(learn(Array.from({ length: 40 }, (_, t) => scene(place.side, t)), place), null);
});

test("colourless values stay colourless in the half-size planes", () => {
  const place = area(1920, 1080);
  const logo = learn(Array.from({ length: 20 }, (_, t) => stamp(scene(place.side, t), place)), place);
  const plane = new Uint8Array((place.side / 2) ** 2).fill(128);
  clean(plane, halve(logo, place.side), 128);
  assert.ok(plane.every((v) => v === 128));
});
