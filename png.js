// Lossless PNG reading and writing. Unchanged rows and metadata chunks are kept as they are.
(() => {
  const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
  const MAX_PIXELS = 50e6; // Gemini's largest images have about 17 million
  const CHANNELS = { 0: 1, 2: 3, 4: 2, 6: 4 };

  const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });

  function crc32(bytes) {
    let crc = -1;
    for (const b of bytes) crc = crcTable[(crc ^ b) & 255] ^ (crc >>> 8);
    return ~crc >>> 0;
  }

  // Reads the whole result, or returns null as soon as it grows beyond `limit` bytes.
  async function pipe(bytes, stream, limit = Infinity) {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(), parts = [];
    for (let total = 0; ;) {
      const { done, value } = await reader.read();
      if (done) return new Uint8Array(await new Blob(parts).arrayBuffer());
      total += value.length;
      if (total > limit) {
        reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  }

  // A manipulated file can claim any size and freeze the browser tab.
  function checkSize(width, height) {
    if (width * height > MAX_PIXELS) throw Object.assign(new Error("The image is too large"), { tooLarge: true });
  }

  function predict(type, a, b, c) {
    if (type === 1) return a;
    if (type === 2) return b;
    if (type === 3) return (a + b) >> 1;
    if (type !== 4) return 0;
    const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  }

  // Filters or unfilters one row; `pixels` always holds the plain values.
  function filterRow(type, pixels, start, stride, step, out, outStart, undo) {
    for (let x = 0; x < stride; x++) {
      const i = start + x;
      const a = x >= step ? pixels[i - step] : 0;
      const b = start ? pixels[i - stride] : 0;
      const c = start && x >= step ? pixels[i - stride - step] : 0;
      const guess = predict(type, a, b, c);
      if (undo) pixels[i] = out[outStart + x] + guess;
      else out[outStart + x] = pixels[i] - guess;
    }
  }

  function readChunks(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const chunks = [];
    for (let pos = 8; pos + 12 <= bytes.length;) {
      const size = view.getUint32(pos);
      const type = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
      chunks.push({ type, data: bytes.subarray(pos + 8, pos + 8 + size) });
      pos += size + 12;
    }
    return chunks;
  }

  // Returns null for PNG kinds that are not handled (palette, 16-bit, interlaced, animated, or
  // with more data than the size needs).
  async function decode(bytes) {
    if (!SIGNATURE.every((b, i) => bytes[i] === b)) return null;
    const chunks = readChunks(bytes);
    const head = chunks[0].data;
    const view = new DataView(head.buffer, head.byteOffset);
    const width = view.getUint32(0), height = view.getUint32(4), channels = CHANNELS[head[9]];
    if (head[8] !== 8 || !channels || head[12] || chunks.some((c) => c.type === "acTL")) return null;
    checkSize(width, height);
    const stride = width * channels;
    const packed = await new Blob(chunks.filter((c) => c.type === "IDAT").map((c) => c.data)).arrayBuffer();
    const raw = await pipe(packed, new DecompressionStream("deflate"), height * (stride + 1));
    if (!raw) return null;
    if (raw.length < height * (stride + 1)) throw new Error("The PNG file is damaged");
    const pixels = new Uint8Array(height * stride), filters = new Uint8Array(height);
    for (let y = 0; y < height; y++) {
      filters[y] = raw[y * (stride + 1)];
      filterRow(filters[y], pixels, y * stride, stride, channels, raw, y * (stride + 1) + 1, true);
    }
    return { width, height, channels, pixels, filters, chunks };
  }

  // Wraps plain pixels (for example a decoded JPEG) as an image that encode() accepts.
  function fromPixels(width, height, channels, pixels) {
    const head = new Uint8Array(13), view = new DataView(head.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    head.set([8, channels === 4 ? 6 : 2], 8);
    const chunks = ["IHDR", "IDAT", "IEND"].map((type) => ({ type, data: type === "IHDR" ? head : new Uint8Array(0) }));
    return { width, height, channels, pixels, filters: new Uint8Array(height).fill(4), chunks };
  }

  function writeChunk(type, data) {
    const out = new Uint8Array(data.length + 12), view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set([...type].map((c) => c.charCodeAt(0)), 4);
    out.set(data, 8);
    view.setUint32(data.length + 8, crc32(out.subarray(4, data.length + 8)));
    return out;
  }

  async function encode({ height, width, channels, pixels, filters, chunks }) {
    const stride = width * channels, raw = new Uint8Array(height * (stride + 1));
    for (let y = 0; y < height; y++) {
      raw[y * (stride + 1)] = filters[y];
      filterRow(filters[y], pixels, y * stride, stride, channels, raw, y * (stride + 1) + 1, false);
    }
    const packed = await pipe(raw, new CompressionStream("deflate"));
    const parts = [Uint8Array.from(SIGNATURE)];
    let written = false;
    for (const { type, data } of chunks) {
      if (type !== "IDAT") parts.push(writeChunk(type, data));
      else if (!written) written = !!parts.push(writeChunk("IDAT", packed));
    }
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }

  globalThis.GWC_PNG = { MAX_PIXELS, checkSize, decode, encode, fromPixels, crc32 };
})();
