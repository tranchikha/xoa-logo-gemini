// Cleans a video in the browser: decode, clean the logo area, encode again; the sound is copied.
(() => {
  const SAMPLES = 120; // frames used to learn the logo
  let library;

  // The library is large, so it is only loaded for the first video.
  function load() {
    library ??= new Promise((resolve, reject) => {
      globalThis.module = { exports: {} };
      globalThis.exports = globalThis.module.exports;
      const script = document.createElement("script");
      script.src = "mediabunny.js";
      script.onload = () => {
        resolve(globalThis.module.exports);
        delete globalThis.module;
        delete globalThis.exports;
      };
      script.onerror = () => reject(new Error("mediabunny.js"));
      document.head.append(script);
    });
    return library;
  }

  // Position of the brightness and colour planes in a copied frame, or null for rare formats.
  function planes(format, layout) {
    const [y, u, v] = layout;
    if (format === "I420") return { y, u: { ...u, step: 1 }, v: { ...v, step: 1 } };
    if (format === "NV12") return { y, u: { ...u, step: 2 }, v: { offset: u.offset + 1, stride: u.stride, step: 2 } };
    return null;
  }

  async function copy(sample) {
    if (sample.format !== "I420" && sample.format !== "NV12") throw new Error(`video format ${sample.format}`);
    const data = new Uint8Array(sample.allocationSize());
    return { data, ...planes(sample.format, await sample.copyTo(data)) };
  }

  // Calls visit(position in the frame data, position in the square) for a square part of a plane.
  function eachPixel({ offset, stride, step = 1 }, left, top, side, visit) {
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      visit(offset + (top + y) * stride + (left + x) * step, y * side + x);
    }
  }

  function read(data, plane, left, top, side) {
    const out = new Uint8Array(side * side);
    eachPixel(plane, left, top, side, (from, to) => { out[to] = data[from]; });
    return out;
  }

  async function sampleArea(media, track, { left, top, side }, duration) {
    const count = Math.min(SAMPLES, Math.max(1, Math.floor(duration * 24)));
    const times = Array.from({ length: count }, (_, i) => ((i + 0.5) * duration) / count), frames = [], colours = [[], []];
    for await (const sample of new media.VideoSampleSink(track).samplesAtTimestamps(times)) {
      if (!sample) continue;
      const { data, y, u, v } = await copy(sample);
      sample.close();
      frames.push(read(data, y, left, top, side));
      [u, v].forEach((plane, i) => colours[i].push(read(data, plane, left / 2, top / 2, side / 2)));
    }
    return { frames, colours };
  }

  async function cleanSample(media, sample, { left, top, side }, masks, follow) {
    const frame = await copy(sample);
    const places = [[frame.y, left, top, side], ...[frame.u, frame.v].map((plane) => [plane, left / 2, top / 2, side / 2])];
    const parts = places.map((place) => read(frame.data, ...place));
    parts.forEach((part, i) => GWC_VIDEO_LOGO.clean(part, masks[i]));
    follow(parts);
    places.forEach((place, i) => eachPixel(...place, (to, from) => { frame.data[to] = parts[i][from]; }));
    const { format, codedWidth, codedHeight, timestamp, duration, colorSpace } = sample;
    return new media.VideoSample(frame.data, { format, codedWidth, codedHeight, timestamp, duration, colorSpace });
  }

  // Returns { blob, width, height }, or null when the video has no logo.
  async function clean(file, onProgress = () => {}) {
    const media = await load();
    const input = new media.Input({ formats: media.ALL_FORMATS, source: new media.BlobSource(file) });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error("video codec");
    const width = track.displayWidth, height = track.displayHeight, place = GWC_VIDEO_LOGO.area(width, height);
    const { frames, colours } = await sampleArea(media, track, place, await track.computeDuration());
    const logo = frames.length ? GWC_VIDEO_LOGO.learn(frames, place, colours) : null;
    if (!logo) return null;

    const { averageBitrate } = await track.computePacketStats(200);
    const masks = [logo, ...[0, 1].map((plane) => GWC_VIDEO_LOGO.halve(logo, place.side, plane))];
    const follow = GWC_VIDEO_MOTION.follower(logo, place.side);
    const bitrate = Math.round(Math.max(4 * averageBitrate, width * height * 8));
    const output = new media.Output({ format: new media.Mp4OutputFormat({ fastStart: "in-memory" }), target: new media.BufferTarget() });
    const conversion = await media.Conversion.init({
      input,
      output,
      video: {
        codec: "avc",
        forceTranscode: true,
        // Far above the source, so that encoding again costs no visible quality.
        // Constant, since with a variable rate some encoders use far less than allowed.
        bitrate: new media.Quality({ bitrate, bitrateMode: "constant" }),
        process: (sample) => cleanSample(media, sample, place, masks, follow),
      },
    });
    if (!conversion.isValid) throw new Error("video conversion");
    conversion.onProgress = onProgress;
    await conversion.execute();
    GWC_VIDEO_COLOUR.label(new Uint8Array(output.target.buffer), await track.getColorSpace());
    return { blob: new Blob([output.target.buffer], { type: "video/mp4" }), width, height };
  }

  globalThis.GWC_VIDEO = { clean };
})();
