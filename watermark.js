// Finds the visible Gemini logo and undoes its blending: seen = a * 255 + (1 - a) * original.
(() => {
  const MIN_SCORE = 0.45;
  const SEARCH = 3;
  const NOISE = 4 / 255; // the masks are measured, so their empty area is not exactly 0

  const maps = Object.fromEntries(Object.entries(globalThis.GWC_ALPHA).map(([name, { size, data }]) =>
    [name, { size, a: Float32Array.from(atob(data), (c) => c.charCodeAt(0) / 255) }]));

  // Area-average resize, so a half-size logo gets correctly softened edges.
  function resize({ size: from, a }, size) {
    if (size === from) return a;
    const out = new Float32Array(size * size), k = from / size;
    const cover = (i, j) => Math.max(0, Math.min((j + 1) * k, i + 1) - Math.max(j * k, i));
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      let sum = 0;
      for (let v = Math.floor(y * k); v < Math.min(from, (y + 1) * k); v++) {
        for (let u = Math.floor(x * k); u < Math.min(from, (x + 1) * k); u++) {
          sum += a[v * from + u] * cover(v, y) * cover(u, x);
        }
      }
      out[y * size + x] = sum / (k * k);
    }
    return out;
  }

  // Sizes and margins seen in Gemini images. Any mask can appear at any known place.
  function candidates(width, height) {
    const long = Math.max(width, height), short = Math.min(width, height);
    const places = short > 1024 ? [[96, 192], [96, 64]] : [[48, 32], [48, 96]];
    if (short <= 1024) {
      for (const source of [2752, 2816, 2848]) {
        const size = Math.round((96 * long) / source);
        places.push([size <= 40 ? 36 : size, Math.round((192 * long) / source)]);
      }
    }
    const exact = { 36: ["new36"], 48: ["old48", "new96"], 96: ["old96", "new96"] };
    return places.flatMap(([size, margin]) =>
      (exact[size] || ["old96", "new96"]).map((map) => ({ map, size, margin })));
  }

  // Correlates brightness steps in the image with those of the logo (1 = same shape).
  function score({ width, height, channels, pixels }, alpha, size, left, top) {
    if (left < 0 || top < 0 || left + size > width || top + size > height) return -1;
    const light = (x, y) => {
      const i = ((top + y) * width + left + x) * channels;
      return channels < 3 ? pixels[i] : (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) / 4;
    };
    let both = 0, image = 0, logo = 0;
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      const here = light(x, y), i = y * size + x;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const p = light(x + dx, y + dy) - here, q = alpha[i + dx + dy * size] - alpha[i];
        both += p * q;
        image += p * p;
        logo += q * q;
      }
    }
    return image ? both / Math.sqrt(image * logo) : 0;
  }

  function find(image) {
    let best = { score: -1 };
    for (const { map, size, margin } of candidates(image.width, image.height)) {
      const alpha = resize(maps[map], size);
      for (let dy = -SEARCH; dy <= SEARCH; dy++) for (let dx = -SEARCH; dx <= SEARCH; dx++) {
        const left = image.width - margin - size + dx, top = image.height - margin - size + dy;
        const s = score(image, alpha, size, left, top);
        if (s > best.score) best = { score: s, map, size, left, top, alpha };
      }
    }
    return best;
  }

  // Original value of one pixel before the logo was drawn over it.
  const unblend = (seen, a) => Math.max(0, Math.min(255, (seen - a * 255) / (1 - a)));

  // The logo strength varies by a few percent. Picks the one that leaves no brightness step
  // between core and background. Outline pixels are skipped: compression halos distort them.
  function strength({ width, height, channels, pixels }, { alpha, size, left, top }, colors) {
    const peak = alpha.reduce((a, b) => Math.max(a, b)), pairs = [];
    const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : alpha[y * size + x]);
    const around = [[2, 0], [-2, 0], [0, 2], [0, -2]];
    const isCore = (x, y) => around.every(([u, v]) => at(x + u, y + v) > 0.9 * peak);
    const isOutside = (x, y) => [[0, 0], ...around].every(([u, v]) => at(x + u, y + v) <= NOISE);
    const value = (x, y) => {
      let sum = 0;
      const px = left + x, py = top + y;
      if (px < 0 || py < 0 || px >= width || py >= height) return null;
      for (let c = 0; c < colors; c++) sum += pixels[(py * width + px) * channels + c];
      return sum / colors;
    };
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (!isCore(x, y)) continue;
      for (const [u, v] of around) {
        let k = 1;
        while (k < 6 && !isOutside(x + u * k, y + v * k)) k++;
        const outside = k < 6 ? value(x + u * k, y + v * k) : null;
        if (outside !== null) pairs.push([value(x, y), at(x, y), outside]);
      }
    }
    let best = 1, least = Infinity;
    for (let gain = 0.9; gain < 1.1; gain += 0.0025) {
      let sum = 0;
      for (const [seen, a, outside] of pairs) sum += (seen - gain * a * 255) / (1 - gain * a) - outside;
      if (Math.abs(sum) < least) [best, least] = [gain, Math.abs(sum)];
    }
    return pairs.length ? best : 1;
  }

  // Pixels on the logo outline carry compression halos: rebuild them from clean neighbours.
  function mendOutline({ width, height, channels, pixels }, { alpha, size, left, top }, colors) {
    const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : alpha[y * size + x]);
    const isEdge = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) =>
      Math.abs(at(x + u, y + v) - at(x, y)) > 0.08);
    const before = pixels.slice();
    for (let y = -1; y <= size; y++) for (let x = -1; x <= size; x++) {
      if (!isEdge(x, y)) continue;
      for (let c = 0; c < colors; c++) {
        let sum = 0, total = 0;
        for (let v = -3; v <= 3; v++) for (let u = -3; u <= 3; u++) {
          const px = left + x + u, py = top + y + v;
          if (px < 0 || py < 0 || px >= width || py >= height || isEdge(x + u, y + v)) continue;
          const weight = 1 / (u * u + v * v) ** 1.5;
          sum += weight * before[(py * width + px) * channels + c];
          total += weight;
        }
        if (total) pixels[((top + y) * width + left + x) * channels + c] = Math.round(sum / total);
      }
    }
  }

  // Changes image.pixels in place. Returns where the logo was, or null when there is none.
  function remove(image, { mend = true } = {}) {
    const found = find(image);
    if (found.score < MIN_SCORE) return null;
    const { width, channels, pixels } = image, colors = channels < 3 ? 1 : 3;
    found.gain = strength(image, found, colors);
    for (let y = 0; y < found.size; y++) for (let x = 0; x < found.size; x++) {
      const a = found.alpha[y * found.size + x];
      if (a <= NOISE) continue;
      const i = ((found.top + y) * width + found.left + x) * channels;
      for (let c = 0; c < colors; c++) pixels[i + c] = Math.round(unblend(pixels[i + c], a * found.gain));
    }
    if (mend) mendOutline(image, found, colors);
    return found;
  }

  globalThis.GWC = { find, remove, maps, resize };
})();
