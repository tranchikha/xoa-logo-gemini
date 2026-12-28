import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { deflateSync } from "node:zlib";

await import("../png.js");
const { GWC_PNG } = globalThis;

// PNG file with a chosen size in its header and any image data.
function forge(width, height, data) {
  const chunk = (type, body) => {
    const out = Buffer.concat([Buffer.alloc(4), Buffer.from(type), body, Buffer.alloc(4)]);
    out.writeUInt32BE(body.length);
    out.writeUInt32BE(GWC_PNG.crc32(out.subarray(4, -4)), out.length - 4);
    return out;
  };
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 2, 0, 0, 0]);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return new Uint8Array(Buffer.concat([signature, chunk("IHDR", head), chunk("IDAT", deflateSync(data)), chunk("IEND", Buffer.alloc(0))]));
}

test("S1: refuses a PNG that claims a huge size (it could freeze the tab)", async () => {
  await assert.rejects(GWC_PNG.decode(forge(20000, 20000, Buffer.alloc(10))), { tooLarge: true });
});

test("S1: stops unpacking when there is more data than the size needs", async () => {
  assert.equal(await GWC_PNG.decode(forge(4, 4, Buffer.alloc(30e6))), null);
});

test("S1: still reads an image of Gemini's largest size", async () => {
  const image = await GWC_PNG.decode(forge(4096, 4096, Buffer.alloc(4096 * (4096 * 3 + 1))));
  assert.deepEqual([image.width, image.height], [4096, 4096]);
});

test("S2: the page blocks connections and foreign scripts", async () => {
  const page = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const policy = page.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1].split("; ");
  for (const rule of ["default-src 'none'", "script-src 'self'", "connect-src 'none'"]) assert.ok(policy.includes(rule), rule);
  assert.match(await readFile(new URL("../_headers", import.meta.url), "utf8"), /frame-ancestors 'none'/);
});
