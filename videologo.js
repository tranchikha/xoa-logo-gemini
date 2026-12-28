// Logo in videos. It stays at one place, so many frames together show exactly how it was drawn,
// including the bright rim that Gemini's upscaling and sharpening adds.
// Works on the video's own brightness (Y) and colour (U, V) values, so nothing is converted.
(() => {
  const WHITE = 235; // brightness of white in video; colourless is 128
  const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // Videos are made at 720p with a 48 px logo, 96 px from the edges, and may be enlarged afterwards.
  function area(width, height) {
    const scale = Math.min(width, height) / 720, size = Math.round(48 * scale), margin = Math.round(96 * scale);
    const pad = Math.ceil(size / 3), side = 2 * Math.ceil(size / 2 + pad);
    const even = (n) => n - (n % 2); // colour is stored for blocks of 2x2 pixels
    return { size, pad, side, left: even(width - margin - size - pad), top: even(height - margin - size - pad) };
  }

  function average(frames) {
    const sum = new Float32Array(frames[0].length);
    for (const frame of frames) for (let i = 0; i < sum.length; i++) sum[i] += frame[i] / frames.length;
    return sum;
  }

  // frames: brightness of the area in many frames. Returns the logo inside the area, or null.
  function locate(frames, { size, pad, side }) {
    const image = { width: side, height: side, channels: 1, pixels: average(frames) };
    let best = { score: 0.3 };
    for (let s = size - 2; s <= size + 2; s++) {
      const shape = GWC.resize(GWC.maps.old96, s);
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const score = GWC.score(image, shape, s, pad + dx, pad + dy);
        if (score > best.score) best = { score, size: s, left: pad + dx, top: pad + dy, shape };
      }
    }
    return best.shape ? best : null;
  }

  // Marks the pixels within `reach` of the outline.
  function outlineBand(inside, side, reach) {
    const band = new Uint8Array(side * side), r = Math.floor(reach);
    for (let y = 1; y < side - 1; y++) for (let x = 1; x < side - 1; x++) {
      const i = y * side + x;
      if (!NEIGHBOURS.some(([u, v]) => inside[i] !== inside[i + u + v * side])) continue;
      for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) {
        const px = x + u, py = y + v;
        if (u * u + v * v <= reach * reach && px >= 0 && py >= 0 && px < side && py < side) band[py * side + px] = 1;
      }
    }
    return band;
  }

  // For every marked pixel, the clean pixels around it and their weights: [index, [[index, weight]]].
  function fillers(band, side, reach) {
    const list = [];
    for (let i = 0; i < band.length; i++) {
      if (!band[i]) continue;
      const x = i % side, y = Math.floor(i / side), near = [];
      let total = 0;
      for (let v = -reach; v <= reach; v++) for (let u = -reach; u <= reach; u++) {
        const px = x + u, py = y + v, j = py * side + px;
        if (px < 0 || py < 0 || px >= side || py >= side || band[j]) continue;
        const weight = (u * u + v * v) ** -1.5;
        near.push([j, weight]);
        total += weight;
      }
      if (total) list.push([i, near.map(([j, weight]) => [j, weight / total])]);
    }
    return list;
  }

  const blendAt = (near, pixels) => near.reduce((sum, [j, weight]) => sum + weight * pixels[j], 0);

  // Finds the logo and how much white it adds to each pixel (least squares over all frames).
  // Returns null when there is no logo.
  function learn(frames, place) {
    const { side } = place, logo = locate(frames, place);
    if (!logo) return null;
    const unit = logo.size / 72, inside = new Uint8Array(side * side);
    for (let y = 0; y < logo.size; y++) for (let x = 0; x < logo.size; x++) {
      inside[(logo.top + y) * side + logo.left + x] = logo.shape[y * logo.size + x] >= 0.5 ? 1 : 0;
    }
    const reach = Math.max(3, Math.round(4 * unit)), band = outlineBand(inside, side, reach);
    const core = coreOpacity(frames, inside, band, side, reach);
    if (core < 0.15 || core > 0.7) return null;
    const near = fillers(band, side, reach + 4), over = new Float64Array(side * side), under = new Float64Array(side * side);
    const clean = new Float32Array(side * side);
    for (const frame of frames) {
      for (let i = 0; i < clean.length; i++) clean[i] = inside[i] ? (frame[i] - WHITE * core) / (1 - core) : frame[i];
      for (const [i, list] of near) {
        const original = blendAt(list, clean);
        over[i] += (frame[i] - original) * (WHITE - original);
        under[i] += (WHITE - original) ** 2;
      }
    }
    const opacity = Float32Array.from(over, (sum, i) => (band[i] ? Math.min(0.9, sum / (under[i] || 1)) : inside[i] * core));
    return { ...logo, core, opacity, mend: fillers(outlineBand(inside, side, Math.max(1, 1.5 * unit)), side, 5) };
  }

  // Compares pixels just beyond both sides of the outline band.
  function coreOpacity(frames, inside, band, side, reach) {
    const gap = 2 * reach + 3, pairs = [];
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const i = y * side + x;
      if (!inside[i] || band[i]) continue;
      for (const [u, v] of NEIGHBOURS) {
        const px = x + u * gap, py = y + v * gap, j = py * side + px;
        if (px >= 0 && py >= 0 && px < side && py < side && !inside[j] && !band[j]) pairs.push([i, j]);
      }
    }
    let over = 0, under = 0;
    for (const frame of frames) for (const [i, j] of pairs) {
      over += (frame[i] - frame[j]) * (WHITE - frame[j]);
      under += (WHITE - frame[j]) ** 2;
    }
    const measured = under ? over / under : 0;
    return Math.abs(measured - 0.3) < 0.06 ? 0.3 : measured; // the usual logo is exactly 30% white
  }

  // Cleans one plane of the area in place. `white` is the value that the logo adds.
  function clean(plane, { opacity, mend }, white) {
    for (let i = 0; i < opacity.length; i++) {
      const a = opacity[i];
      if (a) plane[i] = Math.max(0, Math.min(255, Math.round((plane[i] - white * a) / (1 - a))));
    }
    const before = plane.slice();
    for (const [i, list] of mend) plane[i] = Math.round(blendAt(list, before));
  }

  // The same logo for the half-size colour planes.
  function halve({ opacity, mend }, side) {
    const half = side / 2, small = new Float32Array(half * half), band = new Uint8Array(half * half);
    const cell = (i) => Math.floor(i / side / 2) * half + Math.floor((i % side) / 2);
    opacity.forEach((a, i) => { small[cell(i)] += a / 4; });
    for (const [i] of mend) band[cell(i)] = 1;
    return { opacity: small, mend: fillers(band, half, 4) };
  }

  globalThis.GWC_VIDEO_LOGO = { WHITE, area, learn, halve, clean };
})();
