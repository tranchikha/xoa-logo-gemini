// Logo in videos. Gemini draws the same logo at the same place in every clip, so its measured
// opacity (videomask.js) undoes it; only the sharpness of the rim is adjusted to each clip.
// Works on the video's own brightness (Y) and colour (U, V) values, so nothing is converted.
(() => {
  const WHITE = 235, GREY = 128; // brightness of white in video; value of "no colour"
  const MIN_SCORE = 0.3; // brightness match; clips without a logo stayed below 0.2
  const MIN_COLOUR = 0.25; // match in both colours; 3 clips with a hidden logo had 0.39 and more

  const masks = Object.entries(globalThis.GWC_VIDEO_MASK).map(([height, { size, pad, base, dark }]) =>
    ({ height: Number(height), size, pad, base: unfold(base, size + 2 * pad), dark: dark && unfold(dark, size + 2 * pad) }));

  function unfold(text, width) {
    const bytes = Int8Array.from(atob(text), (c) => c.charCodeAt(0)), half = width / 2;
    const mirror = (n) => (n < half ? n : width - 1 - n);
    return Float32Array.from({ length: width * width }, (_, i) =>
      bytes[mirror(Math.floor(i / width)) * half + mirror(i % width)] / 300);
  }

  // Videos are made at 720p with a 48 px logo, 96 px from the edges, and may be enlarged afterwards.
  function area(width, height) {
    const short = Math.min(width, height), scale = short / 720, size = Math.round(48 * scale), margin = Math.round(96 * scale);
    const pad = Math.ceil(size / 3), side = 2 * Math.ceil(size / 2 + pad);
    const even = (n) => n - (n % 2); // colour is stored for blocks of 2x2 pixels
    const x = width - margin - size, y = height - margin - size, left = even(x - pad), top = even(y - pad);
    return { short, size, pad, side, left, top, logoX: x - left, logoY: y - top };
  }

  function average(frames) {
    const sum = new Float32Array(frames[0].length);
    for (const frame of frames) for (let i = 0; i < sum.length; i++) sum[i] += frame[i] / frames.length;
    return sum;
  }

  // frames: brightness of the area in many frames. Returns the logo inside the area, or null.
  function locate(frames, colours, { size, side, logoX, logoY }) {
    const image = { width: side, height: side, channels: 1, pixels: average(frames) };
    let best = { rank: -1 };
    for (let s = size - 2; s <= size + 2; s++) {
      const shape = GWC.resize(GWC.maps.old96, s);
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const score = GWC.score(image, shape, s, logoX + dx, logoY + dy);
        const rank = score - 0.02 * (Math.abs(dx) + Math.abs(dy) + Math.abs(s - size)); // the usual place is likely
        if (rank > best.rank) best = { rank, score, size: s, left: logoX + dx, top: logoY + dy };
      }
    }
    if (best.score >= MIN_SCORE) return best;
    return fadesColours(colours, { size, side, logoX, logoY }) ? { score: best.score, size, left: logoX, top: logoY } : null;
  }

  // On bright rough ground the logo is hardly brighter, but it still makes both colours paler.
  function fadesColours(colours, { size, side, logoX, logoY }) {
    const half = side / 2, small = Math.round(size / 2), shape = GWC.resize(GWC.maps.old96, small);
    return colours.length === 2 && colours.every((frames) => {
      const pixels = average(frames), mean = pixels.reduce((sum, v) => sum + v / pixels.length, 0);
      const score = GWC.score({ width: half, height: half, channels: 1, pixels }, shape, small, Math.round(logoX / 2), Math.round(logoY / 2));
      return score * Math.sign(GREY - mean) >= MIN_COLOUR;
    });
  }

  // A measured mask, resized to this logo and placed in the area.
  function place(mask, key, { size, left, top }, side) {
    const out = new Float32Array(side * side), from = mask.size + 2 * mask.pad, k = mask.size / size;
    if (!mask[key]) return out;
    const at = (x, y) => (x < 0 || y < 0 || x >= from || y >= from ? 0 : mask[key][y * from + x]);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const u = (x - left + 0.5) * k + mask.pad - 0.5, v = (y - top + 0.5) * k + mask.pad - 0.5;
      const i = Math.floor(u), j = Math.floor(v), p = u - i, q = v - j;
      out[y * side + x] = (1 - q) * ((1 - p) * at(i, j) + p * at(i + 1, j)) + q * ((1 - p) * at(i, j + 1) + p * at(i + 1, j + 1));
    }
    return out;
  }

  // Finds the logo and how much white it adds to each pixel. Returns null when there is no logo.
  // colours: the same frames' half-size U and V planes, [[...], [...]].
  function learn(frames, spot, colours = []) {
    const { side } = spot, logo = locate(frames, colours, spot);
    if (!logo) return null;
    const mask = masks.find(({ height }) => height >= spot.short) || masks.at(-1);
    const opacity = place(mask, "base", logo, side), dark = place(mask, "dark", logo, side);
    const distance = GWC_VIDEO_RIM.distances(logo, side), unit = logo.size / 72;
    GWC_VIDEO_RIM.adjust(frames, { opacity, dark, distance, side, unit });
    const found = { ...logo, side, opacity, dark, white: WHITE, mend: GWC_VIDEO_RIM.fillers(distance, side, 2.5 * unit) };
    return { ...found, shifts: findGhost(frames, colours, found) };
  }

  function findGhost(frames, colours, logo) {
    const some = (list) => list.filter((_, i) => i % Math.ceil(list.length / 12) === 0), small = halve(logo, logo.side);
    const cleaned = (list, mask) => some(list).map((frame) => {
      const copy = frame.slice();
      clean(copy, mask);
      return copy;
    });
    return GWC_VIDEO_GHOST.find([cleaned(frames, logo), ...colours.map((list) => cleaned(list, small))], logo, logo.side);
  }

  // Cleans one plane of the area in place.
  function clean(plane, { opacity, dark, mend, side, white, shifts }) {
    const undo = (i, a) => (plane[i] - white * a) / (1 - a);
    const first = Float32Array.from(plane, (_, i) => undo(i, opacity[i])), result = first.slice();
    if (dark) {
      for (let i = 0; i < result.length; i++) {
        if (dark[i]) result[i] = undo(i, opacity[i] + dark[i] * GWC_VIDEO_RIM.darkness(GWC_VIDEO_RIM.around(first, side, i)));
      }
    }
    if (shifts) for (let i = 0; i < result.length; i++) result[i] += shifts[0][i];
    GWC_VIDEO_RIM.mend(result, mend, white === WHITE ? 12 : 3);
    for (let i = 0; i < plane.length; i++) plane[i] = Math.max(0, Math.min(255, Math.round(result[i])));
  }

  // The same logo for a half-size colour plane (0 = U, 1 = V).
  function halve({ opacity, size, left, top, shifts }, side, plane = 0) {
    const half = side / 2, small = new Float32Array(half * half);
    opacity.forEach((a, i) => { small[Math.floor(i / side / 2) * half + Math.floor((i % side) / 2)] += a / 4; });
    const distance = GWC_VIDEO_RIM.distances({ size: size / 2, left: left / 2, top: top / 2 }, half);
    return { side: half, opacity: small, white: GREY, shifts: shifts?.[plane + 1] && [shifts[plane + 1]], mend: GWC_VIDEO_RIM.fillers(distance, half, (1.5 * size) / 72) };
  }

  globalThis.GWC_VIDEO_LOGO = { WHITE, area, learn, halve, clean };
})();
