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

function stamp(image, map, size, margin, gain = 1) {
  const alpha = GWC.resize(GWC.maps[map], size);
  for (let i = 0; i < size * size; i++) {
    const a = alpha[i] * gain, y = image.height - margin - size + Math.floor(i / size);
    const at = (y * image.width + image.width - margin - size + (i % size)) * 3;
    for (let c = at; c < at + 3; c++) image.pixels[c] = Math.round(a * 255 + (1 - a) * image.pixels[c]);
  }
}

const cases = [
  ["old48", 1024, 1024, 48, 32], ["old96", 2048, 2048, 96, 64], ["new96", 2816, 1536, 96, 192],
  ["new96", 1376, 768, 48, 96], ["new36", 1024, 559, 36, 70],
  ["old48", 1344, 756, 48, 96], // first user sample: old mask at the new place, 2% stronger
];
for (const [map, width, height, size, margin] of cases) {
  test(`removes ${map} at ${size}px/${margin}px from ${width}x${height}`, () => {
    const original = scene(width, height).pixels, image = scene(width, height);
    stamp(image, map, size, margin, 1.02);
    const found = GWC.remove(image);
    assert.deepEqual([found?.size, found?.left, found?.top], [size, width - margin - size, height - margin - size]);
    let worst = 0, sum = 0;
    for (let i = 0; i < original.length; i++) {
      const x = Math.floor(i / 3) % width, y = Math.floor(i / 3 / width), diff = Math.abs(original[i] - image.pixels[i]);
      const inside = x >= found.left - 1 && x <= found.left + size && y >= found.top - 1 && y <= found.top + size;
      if (!inside) assert.equal(diff, 0, "a pixel outside the logo changed");
      worst = Math.max(worst, diff);
      sum += diff;
    }
    assert.ok(worst <= 12, `worst error ${worst}`);
    assert.ok(sum / (size * size * 3) < 2.5, `mean error ${sum / (size * size * 3)}`);
  });
}

test("leaves an image without a logo alone", () => {
  const image = scene(1344, 756), before = image.pixels.slice();
  assert.equal(GWC.remove(image), null);
  assert.deepEqual(image.pixels, before);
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
