// A clip made from a picture that had a logo itself can show a second star under the real one: part
// of the scene, a little brighter or darker all around. Levels it with the ground around it.
(() => {
  const SECTORS = 8, MIN_STEP = 3; // other clips have steps of both signs, or hardly any

  // Brightness step from outside to inside the outline, in each of 8 directions.
  function steps(pixels, { distance, sector, side }, unit) {
    const sums = Array.from({ length: SECTORS }, () => [0, 0, 0, 0]);
    for (let i = 0; i < side * side; i++) {
      const d = distance[i] / unit, sum = sums[sector[i]];
      if (Math.abs(d) < 3.5 || Math.abs(d) > 11) continue;
      sum[d > 0 ? 0 : 2] += pixels[i];
      sum[d > 0 ? 1 : 3]++;
    }
    return sums.map(([inside, n, outside, m]) => (n && m ? inside / n - outside / m : 0));
  }

  function layout({ size, left, top }, side) {
    const x = left + size / 2, y = top + size / 2;
    const sector = Uint8Array.from({ length: side * side }, (_, i) => {
      const angle = Math.atan2(Math.floor(i / side) + 0.5 - y, (i % side) + 0.5 - x);
      return Math.floor((angle / Math.PI + 1) * (SECTORS / 2)) % SECTORS;
    });
    return { size, x, y, side, sector, distance: GWC_VIDEO_RIM.distances({ size, left, top }, side) };
  }

  // What to add to each pixel: the steps, blended between the directions.
  function shift(step, { size, x, y, side, distance }) {
    return Float32Array.from({ length: side * side }, (_, i) => {
      if (distance[i] <= -1) return 0;
      let sum = 0, total = 0;
      step.forEach((value, s) => {
        const angle = ((s + 0.5) / (SECTORS / 2) - 1) * Math.PI, reach = size * 0.3;
        const u = (i % side) + 0.5 - x - reach * Math.cos(angle), v = Math.floor(i / side) + 0.5 - y - reach * Math.sin(angle);
        const weight = 1 / (u * u + v * v + (size / 8) ** 2);
        sum += value * weight;
        total += weight;
      });
      return (-sum / total) * Math.min(1, (distance[i] + 1) / 2);
    });
  }

  // planes: cleaned frames of Y, and of U and V if known. Returns what to add to each plane, or null.
  function find([light, ...colours], logo, side) {
    const unit = logo.size / 72, big = layout(logo, side), seen = light.map((frame) => steps(frame, big, unit));
    const mean = (list) => list[0].map((_, s) => list.reduce((sum, step) => sum + step[s] / list.length, 0));
    const step = mean(seen), sign = Math.sign(step[0]);
    // Every direction, in every part of the clip: so it is no object that passes by.
    if (!step.every((value) => value * sign >= MIN_STEP)) return null;
    if (seen.some((frame) => frame.filter((value) => value * sign > 0).length < SECTORS - 1)) return null;
    const small = layout({ size: logo.size / 2, left: logo.left / 2, top: logo.top / 2 }, side / 2);
    return [shift(step, big), ...colours.map((frames) => shift(mean(frames.map((frame) => steps(frame, small, unit / 2))), small))];
  }

  globalThis.GWC_VIDEO_GHOST = { find };
})();
