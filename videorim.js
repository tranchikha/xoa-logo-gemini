// The outline of the logo in videos: Gemini's enlarging and compression change it a little in
// every clip. Averages along the whole outline, so that the scene behind it cancels out.
(() => {
  const DETAIL = 4; // the outline is traced on a grid this much finer than the pixels

  // Distance of every pixel to the outline, positive inside the logo.
  function distances({ size, left, top }, side) {
    const fine = Math.round(size * DETAIL), shape = GWC.resize(GWC.maps.old96, fine), outline = [];
    const inside = (x, y) => x >= 0 && y >= 0 && x < fine && y < fine && shape[y * fine + x] >= 0.5;
    for (let y = -1; y < fine; y++) for (let x = -1; x < fine; x++) {
      for (const [u, v] of [[1, 0], [0, 1]]) {
        if (inside(x, y) !== inside(x + u, y + v)) outline.push([(x + 0.5 + u / 2) / DETAIL, (y + 0.5 + v / 2) / DETAIL]);
      }
    }
    return Float32Array.from({ length: side * side }, (_, i) => {
      const x = (i % side) - left + 0.5, y = Math.floor(i / side) - top + 0.5;
      const nearest = outline.reduce((low, [p, q]) => Math.min(low, (p - x) ** 2 + (q - y) ** 2), Infinity);
      return Math.sqrt(nearest) * (inside(Math.floor(x * DETAIL), Math.floor(y * DETAIL)) ? 1 : -1);
    });
  }

  // For every pixel within `reach` of the outline, the pixels beyond and their weights.
  function fillers(distance, side, reach) {
    const list = [], far = Math.ceil(2 * reach);
    for (let i = 0; i < distance.length; i++) {
      if (Math.abs(distance[i]) > reach) continue;
      const x = i % side, y = Math.floor(i / side), near = [];
      let total = 0;
      for (let v = -far; v <= far; v++) for (let u = -far; u <= far; u++) {
        const px = x + u, py = y + v, j = py * side + px;
        if (px < 0 || py < 0 || px >= side || py >= side || Math.abs(distance[j]) <= reach) continue;
        const weight = (u * u + v * v) ** -1.5;
        near.push([j, weight]);
        total += weight;
      }
      if (total) list.push([i, near.map(([j, weight]) => [j, weight / total])]);
    }
    return list;
  }

  // Mean and variance of the surrounding pixels.
  function blend(near, pixels) {
    let mean = 0, squares = 0;
    for (const [j, weight] of near) {
      mean += weight * pixels[j];
      squares += weight * pixels[j] ** 2;
    }
    return [mean, Math.max(0, squares - mean * mean)];
  }

  // How strongly the rim is sharpened on ground of this brightness: 1 on black, near 0 on bright.
  const darkness = (light) => Math.min(1, (23 / Math.max(16, light)) ** 1.2);

  // Mean of the 9x9 pixels around a pixel.
  function around(pixels, side, i) {
    const x = i % side, y = Math.floor(i / side);
    let sum = 0, count = 0;
    for (let v = Math.max(0, y - 4); v <= Math.min(side - 1, y + 4); v++) {
      for (let u = Math.max(0, x - 4); u <= Math.min(side - 1, x + 4); u++, count++) sum += pixels[v * side + u];
    }
    return sum / count;
  }

  // Corrects `opacity` and `dark` in place: one straight-line fit (rim strength against darkness
  // of the ground) for each distance from the outline, calm ground counting most.
  function adjust(frames, { opacity, dark, distance, side, unit }) {
    const { WHITE } = GWC_VIDEO_LOGO, reach = 5 * unit, width = unit / 2, middle = Math.ceil(reach / width) + 1;
    const list = fillers(distance, side, reach), sums = Array.from({ length: 2 * middle + 2 }, () => [0, 0, 0, 0, 0]);
    const split = (i) => { // the two nearest steps of distance and their shares
      const at = distance[i] / width + middle, low = Math.floor(at);
      return [[low, 1 - at + low], [low + 1, at - low]];
    };
    for (let t = 0; t < frames.length; t += Math.ceil(frames.length / 12)) {
      const frame = frames[t], plain = Float32Array.from(frame, (v, i) => (v - WHITE * opacity[i]) / (1 - opacity[i]));
      for (const [i, near] of list) {
        const [light, variance] = blend(near, plain), p = darkness(light), room = WHITE - light;
        if (room < 10) continue;
        const error = (frame[i] - light) / room - opacity[i] - dark[i] * p, trust = room ** 2 / (3 + variance) ** 1.5;
        for (const [k, share] of split(i)) [1, p, p * p, error, error * p].forEach((v, n) => { sums[k][n] += v * trust * share; });
      }
    }
    const lines = sums.map(([n, x, xx, y, xy]) => {
      const a = 1.02 * n, b = xx + 0.02 * n, d = a * b - x * x; // slightly pulled towards no correction
      return d ? [(y * b - xy * x) / d, (a * xy - x * y) / d] : [0, 0];
    });
    for (const [i] of list) for (const [k, share] of split(i)) {
      opacity[i] += lines[k][0] * share;
      dark[i] += lines[k][1] * share;
    }
  }

  // Calm ground: the outline is filled from its surroundings. Detailed ground: it is kept, since
  // filling would blur it and the small remaining errors (`noise`) cannot be seen there.
  // Pixels of similar brightness count most, so that the edge of an object does not look like detail.
  function mend(pixels, list, noise) {
    const before = pixels.slice(), range = 8 * noise * noise;
    for (const [i, near] of list) {
      let total = 0, mean = 0, squares = 0;
      for (const [j, share] of near) {
        const step = before[j] - before[i], weight = share * Math.exp((-step * step) / range);
        total += weight;
        mean += weight * step;
        squares += weight * step * step;
      }
      if (total < 0.02) continue; // nothing similar around: a detail of its own
      mean /= total;
      const variance = Math.max(0, squares / total - mean * mean);
      pixels[i] = before[i] + (mean * noise * noise) / (variance + noise * noise);
    }
  }

  globalThis.GWC_VIDEO_RIM = { distances, fillers, adjust, darkness, around, mend };
})();
