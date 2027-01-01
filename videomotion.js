// In fast camera moves the source video itself is compressed badly under the logo: once the logo is
// undone, its area has slightly wrong colours for a few frames. There everything is blurred, so
// the area is fitted to what surrounds it, in each of these frames. Calm frames are not touched.
(() => {
  const SLOW = 8, FAST = 16; // mean change of brightness per frame around the logo
  const BLURRED = 0.8, SHARP = 2, SHARP_COLOUR = 3; // mean local contrast; slow pans have 3 and more
  const POINTS = 48; // places along the outline where inside and outside are compared

  // Weights to compare the two sides of the outline, and to spread the result over the logo.
  function prepare({ size, left, top }, side) {
    const distance = GWC_VIDEO_RIM.distances({ size, left, top }, side), unit = size / 72;
    const x = left + size / 2, y = top + size / 2, outline = [];
    for (let n = 0; n < POINTS; n++) { // walk outwards until the logo ends
      const angle = (2 * Math.PI * n) / POINTS, u = Math.cos(angle), v = Math.sin(angle);
      let r = 0;
      while (r < size / 2 && distance[Math.floor(y + v * r) * side + Math.floor(x + u * r)] > 0) r += 0.25;
      outline.push([x + u * r, y + v * r]);
    }
    const spot = (i) => [(i % side) + 0.5, Math.floor(i / side) + 0.5];
    const points = outline.map(([px, py]) => {
      const sides = [[], []]; // inside, outside
      distance.forEach((d, i) => {
        if (Math.abs(d) < 2.5 * unit || Math.abs(d) > 8 * unit) return;
        const [u, v] = spot(i), weight = Math.exp(-((u - px) ** 2 + (v - py) ** 2) / (2 * (5 * unit) ** 2));
        if (weight > 0.01) sides[d > 0 ? 0 : 1].push([i, weight]);
      });
      return sides;
    });
    const spread = [];
    distance.forEach((d, i) => {
      if (d <= -unit) return;
      const [u, v] = spot(i), weights = outline.map(([px, py]) => 1 / ((u - px) ** 2 + (v - py) ** 2 + (2 * unit) ** 2) ** 1.5);
      const total = weights.reduce((a, b) => a + b) / Math.min(1, (d / unit + 1) / 2);
      spread.push([i, weights.map((weight) => weight / total)]);
    });
    return { points, spread, around: [...distance.keys()].filter((i) => distance[i] < -3 * unit) };
  }

  // Changes the plane in place; strength 0..1.
  function fit(plane, { points, spread }, strength) {
    const mean = (list) => {
      let sum = 0, total = 0;
      for (const [i, weight] of list) {
        sum += plane[i] * weight;
        total += weight;
      }
      return total ? sum / total : null;
    };
    const steps = points.map(([inside, outside]) => {
      const a = mean(inside), b = mean(outside);
      return a === null || b === null ? 0 : b - a;
    });
    for (const [i, weights] of spread) {
      let change = 0;
      for (let n = 0; n < POINTS; n++) change += weights[n] * steps[n];
      plane[i] = Math.max(0, Math.min(255, Math.round(plane[i] + strength * change)));
    }
  }

  const ramp = (value, zero, one) => Math.max(0, Math.min(1, (value - zero) / (one - zero)));

  // Returns a function for the cleaned planes [Y, U, V] of each frame, in order. It changes them in
  // place and returns the strength used for brightness and for colour.
  function follower(logo, side) {
    const big = prepare(logo, side), small = prepare({ size: logo.size / 2, left: logo.left / 2, top: logo.top / 2 }, side / 2);
    const inner = (i) => i % side > 0 && i % side < side - 1 && i >= side && i < side * (side - 1);
    const around = big.around.filter(inner);
    let before = null;
    return (planes) => {
      const light = planes[0].slice();
      let change = 0, contrast = 0;
      for (const i of around) {
        if (before) change += Math.abs(light[i] - before[i]) / around.length;
        contrast += Math.abs(light[i] - (light[i - 1] + light[i + 1] + light[i - side] + light[i + side]) / 4) / around.length;
      }
      before = light;
      const moving = ramp(change, SLOW, FAST);
      const strengths = [SHARP, SHARP_COLOUR].map((limit) => moving * ramp(contrast, limit, BLURRED));
      planes.forEach((plane, n) => {
        const strength = strengths[n ? 1 : 0];
        if (strength) fit(plane, n ? small : big, strength);
      });
      return strengths;
    };
  }

  globalThis.GWC_VIDEO_MOTION = { follower };
})();
