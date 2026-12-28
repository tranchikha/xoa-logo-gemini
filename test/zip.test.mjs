import assert from "node:assert/strict";
import { test } from "node:test";

for (const name of ["png", "zip"]) await import(`../${name}.js`);

// Minimal reader that starts from the end record, as unpacking programs do.
async function unpack(blob) {
  const bytes = Buffer.from(await blob.arrayBuffer()), end = bytes.length - 22, files = {};
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  let pos = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    assert.equal(bytes.readUInt32LE(pos), 0x02014b50);
    const size = bytes.readUInt32LE(pos + 24), nameSize = bytes.readUInt16LE(pos + 28), local = bytes.readUInt32LE(pos + 42);
    const name = bytes.toString("utf8", pos + 46, pos + 46 + nameSize);
    assert.equal(bytes.readUInt32LE(local), 0x04034b50);
    const data = bytes.subarray(local + 30 + nameSize, local + 30 + nameSize + size);
    assert.equal(bytes.readUInt32LE(pos + 16), globalThis.GWC_PNG.crc32(data));
    files[name] = data.toString();
    pos += 46 + nameSize;
  }
  assert.equal(pos, end);
  return files;
}

test("ZIP holds every file unchanged, with Vietnamese and repeated names", async () => {
  const files = [["ảnh_clean.png", "one"], ["a_clean.png", "two"], ["A_clean.png", "three"], ["a_clean.png", ""]]
    .map(([name, text]) => ({ name, blob: new Blob([text]) }));
  assert.deepEqual(await unpack(await globalThis.GWC_ZIP.pack(files)), {
    "ảnh_clean.png": "one", "a_clean.png": "two", "A_clean (2).png": "three", "a_clean (3).png": "",
  });
});
