// Finds the visible Gemini logo and undoes its blending: seen = a * light + (1 - a) * original.
(() => {
  const SEARCH = 3;
  const NOISE = 0.035; // the masks are measured, so their empty area is not exactly 0
  // Two kinds of logo exist. The faint one is plain white; the strong one varies in brightness.
  const MIN_SCORE = 0.15; // real logos scored 0.21 and more, chance matches 0.08 and less
  const FAINT = 0.3, STRONG = 0.502;
  const MAX_LOGOS = 3; // an image edited again in Gemini can carry more than one

  const maps = Object.fromEntries(Object.entries(globalThis.GWC_ALPHA).map(([name, { size, data }]) =>
    [name, { size, a: toShape(Uint8Array.from(atob(data), (c) => c.charCodeAt(0))) }]));

  // Only the shape of a mask is used (0..1); the opacity is measured in each image.
  function toShape(values) {
    const sorted = values.slice().sort(), peak = sorted[Math.floor(sorted.length * 0.9)];
    return Float32Array.from(values, (v) => (v / peak <= NOISE ? 0 : Math.min(1, v / peak)));
  }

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
    // Images enlarged after the logo was drawn, seen at 2720x1530: 102 px logo, 204 px margin.
    if (short > 1024 && long > 2560) places.push([Math.round((96 * long) / 2560), Math.round((192 * long) / 2560), ["new96"]]);
    if (short <= 1024) {
      for (const source of [2752, 2816, 2848]) {
        const size = Math.round((96 * long) / source);
        places.push([size <= 40 ? 36 : size, Math.round((192 * long) / source)]);
      }
    }
    const exact = { 36: ["new36"], 48: ["old48", "new96"], 96: ["old96", "new96"] };
    return places.flatMap(([size, margin, only]) =>
      (only || exact[size] || ["old96", "new96"]).map((map) => ({ map, size, margin })));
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

  // How much of the logo shape is left (0 = none) after undoing a white logo of this opacity.
  function leftover({ width, channels, pixels }, { alpha, size, left, top }, opacity) {
    const patch = { width: size, height: size, channels: 1, pixels: new Float32Array(size * size) };
    for (let i = 0; i < size * size; i++) {
      const at = ((top + Math.floor(i / size)) * width + left + (i % size)) * channels, a = alpha[i] * opacity;
      const light = channels < 3 ? pixels[at] : (pixels[at] + 2 * pixels[at + 1] + pixels[at + 2]) / 4;
      patch.pixels[i] = (light - a * 255) / (1 - a);
    }
    return Math.abs(score(patch, alpha, size, 0, 0));
  }

  // Compares pixels just inside the outline with those just outside. Texture averages out, a logo
  // does not: it brightens all four quarters by the same share. Null when that is not the case.
  function measureBlend(image, logo) {
    const { width, height, channels, pixels } = image, { map, alpha, size, left, top } = logo;
    const enlarged = size > maps[map].size; // its outline is soft: a wider step is needed to cross it
    const step = Math.max(3, Math.round(size / (enlarged ? 16 : 24))), colors = channels < 3 ? 1 : 3;
    const quarters = [[], [], [], []];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (alpha[y * size + x] < 0.97) continue;
      for (const [u, v] of [[x + step, y], [x - step, y], [x, y + step], [x, y - step]]) {
        const inMask = u >= 0 && v >= 0 && u < size && v < size;
        if (inMask && alpha[v * size + u] > 0) continue;
        if (left + u < 0 || top + v < 0 || left + u >= width || top + v >= height) continue;
        for (let c = 0; c < colors; c++) {
          const inside = pixels[((top + y) * width + left + x) * channels + c];
          const outside = pixels[((top + v) * width + left + u) * channels + c];
          if (outside < 250) quarters[(x * 2 >= size) + 2 * (y * 2 >= size)].push((inside - outside) / (255 - outside));
        }
      }
    }
    if (quarters.some((q) => q.length < 10)) return null;
    const shares = quarters.map((q) => q.sort((a, b) => a - b)[q.length >> 1]);
    const low = Math.min(...shares), high = Math.max(...shares), middle = (shares[0] + shares[1] + shares[2] + shares[3]) / 4;
    if (low < 0.1 || middle < 0.2 || middle > 0.75) return null;
    // Too few pairs fit a soft outline to average out rough ground: try both opacities instead.
    const faint = enlarged ? leftover(image, logo, FAINT) < leftover(image, logo, STRONG) : middle < 0.38;
    const opacity = faint ? FAINT : STRONG;
    // On a calm background the faint logo can be measured too; on texture its known white is safer.
    if (opacity === FAINT && high - low > 0.02) return { opacity, light: [255, 255, 255] };
    return { opacity, light: measureLight(image, logo, opacity) };
  }

  // Logo brightness per colour (bright scenes lose some colour at the 255 limit). Compares pixels
  // 4 px inside the outline with pixels 4 px outside it: closer ones carry compression halos.
  function measureLight({ width, height, channels, pixels }, { alpha, size, left, top }, opacity) {
    const depth = 4, colors = channels < 3 ? 1 : 3;
    const seen = [0, 0, 0], original = [0, 0, 0];
    const isLogo = (x, y) => x >= 0 && y >= 0 && x < size && y < size && alpha[y * size + x] >= 0.5;
    const isDeep = (x, y, inside) => [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [-2, 2], [2, -2], [-2, -2]].every(([u, v]) => isLogo(x + u, y + v) === inside);
    let count = 0;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!isLogo(x, y) || !isLogo(x + u * (depth - 1), y + v * (depth - 1)) || isLogo(x + u * depth, y + v * depth)) continue;
        const outX = x + u * (2 * depth - 1), outY = y + v * (2 * depth - 1), px = left + outX, py = top + outY;
        if (!isDeep(x, y, true) || !isDeep(outX, outY, false)) continue;
        if (px < 0 || py < 0 || px >= width || py >= height) continue;
        count++;
        for (let c = 0; c < colors; c++) {
          seen[c] += pixels[((top + y) * width + left + x) * channels + c];
          original[c] += pixels[(py * width + px) * channels + c];
        }
      }
    }
    if (!count) return [255, 255, 255];
    return seen.map((sum, c) => (sum - (1 - opacity) * original[c]) / opacity / count);
  }

  // Best position for every known place, then the best shape match among those with a real logo.
  function find(image) {
    let best = null;
    for (const { map, size, margin } of candidates(image.width, image.height)) {
      const alpha = resize(maps[map], size);
      let here = { score: -1 };
      for (let dy = -SEARCH; dy <= SEARCH; dy++) for (let dx = -SEARCH; dx <= SEARCH; dx++) {
        const left = image.width - margin - size + dx, top = image.height - margin - size + dy;
        const s = score(image, alpha, size, left, top) - 0.01 * (Math.abs(dx) + Math.abs(dy));
        if (s > here.score) here = { score: s, map, size, left, top, alpha };
      }
      if (here.score < MIN_SCORE || (best && here.score <= best.score)) continue;
      const blend = measureBlend(image, here);
      if (blend) best = { ...here, ...blend };
    }
    return best;
  }

  // How clearly the area inside the outline is brighter than outside: mean share / its spread.
  // Places without a logo stayed below 1.2 in 52 real photos; the resized logo of B5 reached 3.7.
  function clarity({ width, channels, pixels }, pairs, left, top) {
    const green = channels < 3 ? 0 : 1, sums = [0, 0, 0, 0], counts = [0, 0, 0, 0];
    let sum = 0, squares = 0;
    for (const [x, y, u, v, quarter] of pairs) {
      const outside = pixels[((top + v) * width + left + u) * channels + green];
      const gain = pixels[((top + y) * width + left + x) * channels + green] - outside;
      const share = Math.max(-1, Math.min(1, gain / (258 - outside)));
      sums[quarter] += share;
      counts[quarter]++;
      sum += share;
      squares += share * share;
    }
    if (sums.some((q, i) => q < 0.15 * counts[i])) return 0;
    const mean = sum / pairs.length;
    return mean / Math.sqrt(squares / pairs.length - mean * mean + 1e-4);
  }

  function outlinePairs(alpha, size) {
    const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : alpha[y * size + x]);
    const pairs = [], step = 3;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (at(x, y) < 0.9) continue;
      for (const [u, v] of [[x + step, y], [x - step, y], [x, y + step], [x, y - step]]) {
        if (at(u, v) < 0.05) pairs.push([x, y, u, v, (x * 2 >= size) + 2 * (y * 2 >= size)]);
      }
    }
    return pairs.filter((_, i) => i % 2 === 0);
  }

  // Slower search of the bottom right corner for a logo of unusual size or place, as left behind
  // when Gemini redraws an image that already had one.
  function findAnywhere(image) {
    const { width, height } = image, scale = Math.min(width, height) > 1024 ? 2 : 1, edge = 3;
    let best = { clear: 1 }; // the coarse grid can miss the peak; the final check is stricter
    for (let size = 28 * scale; size <= 60 * scale; size += 2 * scale) {
      const pairs = outlinePairs(resize(maps.old96, size), size);
      for (let top = Math.max(edge, height - 200 * scale); top <= height - size - edge; top += 2) {
        for (let left = Math.max(edge, width - 200 * scale); left <= width - size - edge; left += 2) {
          const clear = clarity(image, pairs, left, top);
          if (clear > best.clear) best = { clear, size, left, top };
        }
      }
    }
    if (!best.size) return null;
    let exact = { score: -1 };
    for (let size = best.size - 3; size <= best.size + 3; size++) {
      const alpha = resize(maps.old96, size);
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const left = best.left + dx, top = best.top + dy, s = score(image, alpha, size, left, top);
        if (s > exact.score) exact = { score: s, map: "old96", size, left, top, alpha };
      }
    }
    if (exact.score < MIN_SCORE || clarity(image, outlinePairs(exact.alpha, exact.size), exact.left, exact.top) < 1.4) return null;
    const blend = measureBlend(image, exact);
    return blend ? { ...exact, ...blend, soft: true } : null;
  }

  // Original value of one pixel before the logo was drawn over it.
  const unblend = (seen, a, light) => Math.max(0, Math.min(255, (seen - a * light) / (1 - a)));

  // Pixels on the logo outline carry compression halos: rebuild them from clean neighbours.
  function mendOutline({ width, height, channels, pixels }, { alpha, size, left, top, soft }, colors) {
    const at = (x, y) => (x < 0 || y < 0 || x >= size || y >= size ? 0 : alpha[y * size + x]);
    const isStep = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) =>
      Math.abs(at(x + u, y + v) - at(x, y)) > 0.16);
    // A logo that was resized together with the image has a wider, blurred outline.
    const isEdge = (x, y) => isStep(x, y) || (soft && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) => isStep(x + u, y + v)));
    const before = pixels.slice();
    const rim = soft ? 2 : 1;
    for (let y = -rim; y < size + rim; y++) for (let x = -rim; x < size + rim; x++) {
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

  function removeOne(image, logo) {
    const { width, channels, pixels } = image, colors = channels < 3 ? 1 : 3;
    for (let y = 0; y < logo.size; y++) for (let x = 0; x < logo.size; x++) {
      const a = logo.alpha[y * logo.size + x] * logo.opacity;
      if (!a) continue;
      const i = ((logo.top + y) * width + logo.left + x) * channels;
      for (let c = 0; c < colors; c++) pixels[i + c] = Math.round(unblend(pixels[i + c], a, logo.light[c]));
    }
    mendOutline(image, logo, colors);
  }

  // Changes image.pixels in place. Returns the logos that were removed (empty when there is none).
  function remove(image) {
    const logos = [];
    const overlaps = (a, b) => Math.abs(a.left - b.left) < a.size && Math.abs(a.top - b.top) < a.size;
    while (logos.length < MAX_LOGOS) {
      const logo = find(image) || findAnywhere(image);
      if (!logo || logos.some((done) => overlaps(done, logo))) break;
      removeOne(image, logo);
      logos.push(logo);
    }
    return logos;
  }

  globalThis.GWC = { find, remove, score, maps, resize };
})();
