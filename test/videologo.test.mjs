import assert from "node:assert/strict";
import { test } from "node:test";

for (const name of ["alpha", "watermark", "videomask", "videorim", "videoghost", "videologo", "videocolour"]) await import(`../${name}.js`);
const { GWC, GWC_VIDEO_LOGO: { WHITE, area, learn, halve, clean } } = globalThis;

// Brightness of a moving scene: soft waves and dark bars that pass behind the logo.
function scene(side, time) {
  return Uint8Array.from({ length: side * side }, (_, i) => {
    const x = (i % side) + time * 3, y = Math.floor(i / side) + time;
    return 80 + 40 * Math.sin(x / 17) + 25 * Math.cos(y / 11) - (x % 90 < 25 ? 30 : 0);
  });
}

// White logo; in enlarged clips (1080p) with a brighter rim, as in real ones.
function stamp(frame, place) {
  const shape = GWC.resize(GWC.maps.old96, place.size), out = frame.slice();
  const at = (x, y) => (x < 0 || y < 0 || x >= place.size || y >= place.size ? 0 : shape[y * place.size + x]);
  for (let y = 0; y < place.size; y++) for (let x = 0; x < place.size; x++) {
    const rim = place.size > 48 && [[2, 0], [-2, 0], [0, 2], [0, -2]].some(([u, v]) => at(x + u, y + v) < 0.5);
    const a = at(x, y) * (rim ? 0.38 : 0.3), i = (place.pad + y) * place.side + place.pad + x;
    out[i] = Math.round(a * WHITE + (1 - a) * out[i]);
  }
  return out;
}

for (const [width, height] of [[1280, 720], [1920, 1080], [1080, 1920]]) {
  test(`learns and removes the logo of a ${width}x${height} video`, () => {
    const place = area(width, height), originals = Array.from({ length: 40 }, (_, t) => scene(place.side, t));
    const logo = learn(originals.map((frame) => stamp(frame, place)), place);
    assert.deepEqual([logo?.size, logo?.left, logo?.top], [place.size, place.pad, place.pad]);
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

// Mean error inside the logo and its rim after cleaning one frame.
function errorAfter(original, place, frames) {
  const logo = learn(frames.map((frame) => stamp(frame, place)), place), frame = stamp(original, place);
  clean(frame, logo, WHITE); // (the third value is only read by old versions)
  const spots = [...logo.opacity.keys()].filter((i) => logo.opacity[i] > 0.05);
  return spots.reduce((sum, i) => sum + Math.abs(frame[i] - original[i]), 0) / spots.length;
}

test("B8: bright digits behind the logo do not change its opacity (a black star was left)", () => {
  const place = area(1920, 1080), { side } = place, middle = side / 2;
  const frame = Uint8Array.from({ length: side * side }, (_, i) => {
    const x = i % side, y = Math.floor(i / side);
    return y > middle - 34 && y < middle - 4 && Math.abs(x - middle) < 7 ? 225 : 22 + (y > middle + 20 ? 50 : 0);
  });
  const error = errorAfter(frame, place, Array(20).fill(frame));
  assert.ok(error < 4, `mean error ${error}`);
});

test("B9: details of a still scene are not taken for a part of the logo (a smudged star was left)", () => {
  const place = area(1920, 1080), { side } = place;
  const frame = Uint8Array.from({ length: side * side }, (_, i) => 90 + 35 * Math.sin((i % side) / 2.2) * Math.cos(Math.floor(i / side) / 3.1));
  const error = errorAfter(frame, place, Array(20).fill(frame));
  assert.ok(error < 8, `mean error ${error}`);
});

// Bright soil: rough in brightness, even in colour.
function soil(side, colour) {
  const random = (i) => (Math.imul(Math.imul(i, 374761393) ^ (i >> 7), 1274126177) >>> 24) / 255 - 0.5;
  return Uint8Array.from({ length: side * side }, (_, i) => colour + (colour > 150 ? 110 : 6) * random((i % side >> 1) + 999 * (Math.floor(i / side) >> 1)));
}

test("B10: finds a logo on bright rough ground by its pale colour (was \"no logo found\")", () => {
  const place = area(1920, 1080), { side, size, pad } = place, half = side / 2, shape = GWC.resize(GWC.maps.old96, size / 2);
  const pale = (plane) => plane.map((v, i) => {
    const x = (i % half) - pad / 2, y = Math.floor(i / half) - pad / 2;
    return x < 0 || y < 0 || x >= size / 2 || y >= size / 2 ? v : Math.round(v + 0.3 * shape[y * size / 2 + x] * (128 - v));
  });
  const light = soil(side, 185), colours = [soil(half, 106), soil(half, 146)];
  const logo = learn([stamp(light, place)], place, colours.map((plane) => [pale(plane)]));
  assert.deepEqual([logo?.size, logo?.left, logo?.top], [size, pad, pad]);
  assert.equal(learn([light], place, colours.map((plane) => [plane])), null);
});

test("B11: the encoded video gets the colour label of its source (colours were shifted)", () => {
  // Start of a real file written by Edge: "avcC" box with its parameter set.
  const set = Buffer.from("67640429acd140780227e5ffc000400050808080a0000003002000000791e1108cb0", "hex");
  const file = new Uint8Array(Buffer.concat([Buffer.from("....avcC"), Buffer.from([1, 100, 4, 41, 255, 225, 0, set.length]), set, Buffer.from("rest")]));
  const before = file.slice(), source = { primaries: "bt709", transfer: "iec61966-2-1", matrix: "smpte170m" };
  assert.equal(globalThis.GWC_VIDEO_COLOUR.label(file, source), true);
  const bits = (bytes) => [...bytes].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  const changed = bits(before).split("").map((bit, i) => (bit === bits(file)[i] ? -1 : i)).filter((i) => i >= 0);
  const start = 16 * 8 + 137; // the three numbers, 1 1 1 before and 1 13 6 after
  assert.equal(bits(file).slice(start, start + 24), "000000010000110100000110");
  assert.ok(changed.every((i) => i >= start && i < start + 24));
  assert.equal(globalThis.GWC_VIDEO_COLOUR.label(file, { primaries: null }), false);
});

test("colourless values stay colourless in the half-size planes", () => {
  const place = area(1920, 1080);
  const logo = learn(Array.from({ length: 20 }, (_, t) => stamp(scene(place.side, t), place)), place);
  const plane = new Uint8Array((place.side / 2) ** 2).fill(128);
  clean(plane, halve(logo, place.side));
  assert.ok(plane.every((v) => v === 128));
});
