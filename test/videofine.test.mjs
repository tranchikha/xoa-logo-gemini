// The finer steps of video cleaning: second star, outline next to an edge, fast camera moves, bit rate.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

for (const name of ["alpha", "watermark", "videomask", "videorim", "videoghost", "videologo", "videomotion"]) await import(`../${name}.js`);
const { GWC, GWC_VIDEO_LOGO: { WHITE, area, learn, clean }, GWC_VIDEO_RIM: { distances, fillers, mend }, GWC_VIDEO_MOTION } = globalThis;

const place = area(1920, 1080), { side, size, pad } = place;
const logo = { size, left: pad, top: pad }, half = { size: size / 2, left: pad / 2, top: pad / 2 };
const grid = (width, value) => Uint8Array.from({ length: width * width }, (_, i) => value(i % width, Math.floor(i / width)));
const shape = GWC.resize(GWC.maps.old96, size);

// The frame with a star of this opacity and brightness on it.
function star(frame, opacity, white) {
  return frame.map((v, i) => {
    const x = (i % side) - pad, y = Math.floor(i / side) - pad;
    const a = x < 0 || y < 0 || x >= size || y >= size ? 0 : opacity * shape[y * size + x];
    return Math.round(a * white + (1 - a) * v);
  });
}

// Mean of the pixels inside minus mean of those outside the outline.
function step(plane, spot, width) {
  const distance = distances(spot, width), mean = (test) => {
    const list = [...plane].filter((_, i) => test(distance[i]));
    return list.reduce((a, b) => a + b) / list.length;
  };
  return mean((d) => d > 4) - mean((d) => d < -4 && d > -11);
}

test("B12: a star that is part of the scene itself is levelled too (a pale star was left)", () => {
  const ground = grid(side, (x, y) => 55 + 5 * Math.sin(x / 5) * Math.cos(y / 7));
  const scene = star(ground, 0.12, WHITE), frames = Array(20).fill(star(scene, 0.3, WHITE));
  assert.ok(step(scene, logo, side) > 12);
  const found = learn(frames, place), frame = frames[0].slice();
  clean(frame, found);
  assert.ok(Math.abs(step(frame, logo, side)) < 4, `step ${step(frame, logo, side)}`);
  assert.equal(learn(Array(20).fill(star(ground, 0.3, WHITE)), place).shifts, null); // no second star
});

test("B13: wrong colours under the logo in fast blurred moves are fitted (a coloured star was left)", () => {
  const inside = distances(half, side / 2);
  const planes = (time, rough, error) => [
    grid(side, (x, y) => 120 + 60 * Math.sin((x + time * 60) / 60) + (rough && (x + y) % 2 ? 12 : 0)),
    grid(side / 2, (x) => 120 + x / 20),
    grid(side / 2, (x) => 130 + x / 20).map((v, i) => v + (inside[i] > 0 ? error : 0)),
  ];
  const last = (rough, speed) => {
    const follow = GWC_VIDEO_MOTION.follower(logo, side);
    for (let t = 0; t < 4; t++) follow(planes(t * speed, rough, 15));
    const result = planes(4 * speed, rough, 15);
    follow(result);
    return result;
  };
  const error = Math.abs(step(last(false, 1)[2], half, side / 2) - step(planes(0, false, 0)[2], half, side / 2));
  assert.ok(error < 2, `step ${error}`);
  assert.deepEqual(last(true, 1), planes(4, true, 15), "sharp frames must stay as they are");
  assert.deepEqual(last(false, 0), planes(0, false, 15), "calm frames must stay as they are");
});

test("B14: the outline is filled next to the edge of an object too (a thin line was left)", () => {
  const scene = grid(side, (x) => (x < side / 2 - 6 ? 95 : 25)), list = fillers(distances(logo, side), side, 2.5);
  const plane = Float32Array.from(scene);
  for (const [i] of list) plane[i] += 8;
  mend(plane, list, 12);
  const near = list.filter(([i]) => Math.abs((i % side) - side / 2 + 6) < 4);
  const error = near.reduce((sum, [i]) => sum + Math.abs(plane[i] - scene[i]), 0) / near.length;
  assert.ok(error < 4, `mean error ${error}`);
});

test("B15: the encoder has to keep the bit rate (the whole picture got coarser after 20 frames)", async () => {
  const source = await readFile(new URL("../video.js", import.meta.url), "utf8");
  assert.match(source, /new media\.Quality\(\{ bitrate, bitrateMode: "constant" \}\)/);
});
