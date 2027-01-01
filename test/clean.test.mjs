// Run with: node --test
import assert from "node:assert/strict";
import { test } from "node:test";

for (const name of ["alpha", "png", "watermark"]) await import(`../${name}.js`);
const { GWC, GWC_PNG } = globalThis;

// Smooth scene with mild texture, similar to a generated photo.
function scene(width, height) {
  const pixels = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    const x = i % width, y = Math.floor(i / width), noise = (Math.imul(i, 2654435761) >>> 29) - 4;
    pixels.set([60 + (x / width) * 90 + noise, 90 + (y / height) * 60 + noise, 110 + noise], i * 3);
  }
  return GWC_PNG.fromPixels(width, height, 3, pixels);
}

// Rough ground: random light and dark patches of a few pixels, like soil or grass.
function rough(width, height, strength = 1) {
  const image = scene(width, height);
  const random = (x, y) => (Math.imul(Math.imul(x, 374761393) ^ Math.imul(y, 668265263), 1274126177) >>> 24) / 255 - 0.5;
  for (let i = 0; i < width * height; i++) {
    const x = i % width, y = Math.floor(i / width);
    const bump = strength * (110 * random(x >> 2, y >> 1) + 50 * random(x >> 1, (y >> 1) + 9999));
    for (let c = 0; c < 3; c++) image.pixels[i * 3 + c] = Math.max(0, Math.min(255, image.pixels[i * 3 + c] + bump));
  }
  return image;
}

const FAINT = 0.3, STRONG = 0.502;
function stamp(image, { map, size, margin, opacity, light = 255 }) {
  const alpha = GWC.resize(GWC.maps[map], size), peak = Math.max(...alpha);
  for (let i = 0; i < size * size; i++) {
    const shape = alpha[i] / peak, a = shape < 0.035 ? 0 : shape * opacity;
    const y = image.height - margin - size + Math.floor(i / size);
    const at = (y * image.width + image.width - margin - size + (i % size)) * 3;
    for (let c = at; c < at + 3; c++) image.pixels[c] = Math.min(255, Math.round(a * light + (1 - a) * image.pixels[c]));
  }
}

// Mean error over the logo box; also checks that nothing outside it changed.
function errorInside(original, image, logos) {
  const { width, height, pixels } = image;
  assert.deepEqual([width * height * 3, pixels.length], [original.length, original.length]);
  let sum = 0, count = 0;
  for (let i = 0; i < original.length; i++) {
    const x = Math.floor(i / 3) % width, y = Math.floor(i / 3 / width), diff = Math.abs(original[i] - pixels[i]);
    const inside = logos.some(({ left, top, size, soft }) => {
      const rim = soft ? 2 : 1;
      return x >= left - rim && x < left + size + rim && y >= top - rim && y < top + size + rim;
    });
    if (!inside) assert.equal(diff, 0, "a pixel outside the logo changed");
    else count++;
    sum += diff;
  }
  return sum / count;
}

const place = (width, height, { size, margin }) => [size, width - margin - size, height - margin - size];
const at = (logo) => [logo.size, logo.left, logo.top];

for (const [map, width, height, size, margin] of [
  ["old48", 1024, 1024, 48, 32], ["old96", 2048, 2048, 96, 64], ["new96", 2816, 1536, 96, 192],
  ["new96", 1376, 768, 48, 96], ["new36", 1024, 559, 36, 70], ["old48", 1344, 756, 48, 96], ["new96", 2720, 1530, 102, 204],
]) {
  for (const [name, opacity, light] of [["a faint", FAINT, 255], ["a strong", STRONG, 255], ["an extra bright", STRONG, 290]]) {
    // B2: faint logos left a dark star. B3: strong logos vary in brightness and left a pale star.
    test(`removes ${name} ${map} logo at ${size}px/${margin}px from ${width}x${height}`, () => {
      const original = scene(width, height).pixels, image = scene(width, height), logo = { map, size, margin, opacity, light };
      stamp(image, logo);
      const found = GWC.remove(image);
      assert.deepEqual(found.map(at), [place(width, height, logo)]);
      const error = errorInside(original, image, found);
      assert.ok(error < 2.5, `mean error ${error}`);
    });
  }
}

const here = { map: "old48", size: 48, margin: 96 };
for (const opacity of [FAINT, STRONG]) {
  test(`B1: finds a logo of opacity ${opacity} on rough ground (was "no logo found")`, () => {
    const original = rough(1344, 756).pixels, image = rough(1344, 756);
    stamp(image, { ...here, opacity });
    const found = GWC.remove(image);
    assert.deepEqual(found.map(at), [place(1344, 756, here)]);
    assert.equal(found[0].opacity, opacity);
    const error = errorInside(original, image, found);
    assert.ok(error < 12, `mean error ${error}`);
  });
}

test("B4: removes both logos of an image that was edited twice (only one was removed)", () => {
  const original = scene(1344, 756).pixels, image = scene(1344, 756), corner = { map: "old48", size: 48, margin: 32 };
  stamp(image, { ...here, opacity: FAINT });
  stamp(image, { ...corner, opacity: STRONG });
  const found = GWC.remove(image);
  assert.deepEqual(found.map(at).sort(), [place(1344, 756, here), place(1344, 756, corner)].sort());
  assert.ok(errorInside(original, image, found) < 2.5);
});

for (const [name, make, limit] of [["smooth", scene, 2.5], ["rough", rough, 12]]) {
  test(`B5: removes a second logo of unusual size and place on ${name} ground (it was left behind)`, () => {
    const original = make(1344, 756).pixels, image = make(1344, 756), odd = { map: "old96", size: 38, margin: 21 };
    stamp(image, { ...odd, opacity: STRONG });
    stamp(image, { ...here, opacity: FAINT });
    const found = GWC.remove(image);
    assert.deepEqual(found.map(at), [place(1344, 756, here), place(1344, 756, odd)]);
    const error = errorInside(original, image, found);
    assert.ok(error < limit, `mean error ${error}`);
  });
}

// The ground is still rougher than in the roughest of the five real images of this size.
test('B7: removes the 102 px logo of an enlarged 2720x1530 image on rough ground (was "no logo found")', () => {
  const original = rough(2720, 1530, 0.4).pixels, image = rough(2720, 1530, 0.4), large = { map: "new96", size: 102, margin: 204 };
  stamp(image, { ...large, opacity: FAINT });
  const found = GWC.remove(image);
  assert.deepEqual(found.map(at), [place(2720, 1530, large)]);
  assert.equal(found[0].opacity, FAINT);
  const error = errorInside(original, image, found);
  assert.ok(error < 12, `mean error ${error}`);
});

for (const [name, make] of [["smooth", scene], ["rough", rough]]) {
  test(`leaves a ${name} image without a logo alone`, () => {
    const image = make(1344, 756), before = image.pixels.slice();
    assert.deepEqual(GWC.remove(image), []);
    assert.deepEqual(image.pixels, before);
  });
}

test("B6: blotchy ground that is brighter at the logo place by chance is not a logo (it was changed)", () => {
  const random = (x, y) => (Math.imul(Math.imul(x, 374761393) ^ Math.imul(y, 668265263), 1274126177) >>> 24) / 255 - 0.5;
  const image = GWC_PNG.fromPixels(200, 200, 3, new Uint8Array(200 * 200 * 3));
  for (let i = 0; i < 200 * 200; i++) {
    const x = i % 200, y = Math.floor(i / 200);
    const value = 90 + 150 * random((x >> 3) + 200, y >> 3) + 130 * random(x + 600, y + 500);
    image.pixels.fill(Math.max(0, Math.min(255, value)), i * 3, i * 3 + 3);
  }
  assert.deepEqual(GWC.remove(image), []);
});

test("PNG round trip keeps pixels and metadata chunks", async () => {
  const image = scene(50, 40);
  image.filters.forEach((_, y) => { image.filters[y] = y % 5; });
  image.chunks.splice(1, 0, { type: "tEXt", data: new TextEncoder().encode("Comment\0hi") });
  const back = await GWC_PNG.decode(await GWC_PNG.encode(image));
  assert.deepEqual([back.width, back.height], [50, 40]);
  assert.deepEqual(back.pixels, image.pixels);
  assert.deepEqual(back.filters, image.filters);
  assert.equal(new TextDecoder().decode(back.chunks[1].data), "Comment\0hi");
});
