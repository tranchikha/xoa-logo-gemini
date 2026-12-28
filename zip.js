// Packs files into one ZIP without compressing them again: PNG data is already compressed.
(() => {
  const LIMIT = 0xffffffff; // plain ZIP cannot hold 4 GB or more
  const UTF8_NAMES = 0x0800;

  // Two images can have the same name when they come from different folders: a.png, a (2).png
  function uniqueNames(names) {
    const used = new Set();
    return names.map((name) => {
      const dot = name.lastIndexOf("."), base = dot > 0 ? name.slice(0, dot) : name, end = dot > 0 ? name.slice(dot) : "";
      let result = name;
      for (let n = 2; used.has(result.toLowerCase()); n++) result = `${base} (${n})${end}`;
      used.add(result.toLowerCase());
      return result;
    });
  }

  // Each field is [size in bytes, value]; ZIP numbers are little-endian.
  function record(fields) {
    const view = new DataView(new ArrayBuffer(fields.reduce((sum, [size]) => sum + size, 0)));
    let pos = 0;
    for (const [size, value] of fields) {
      if (size === 4) view.setUint32(pos, value, true);
      else view.setUint16(pos, value, true);
      pos += size;
    }
    return new Uint8Array(view.buffer);
  }

  // files: [{ name, blob }]. Returns a Blob.
  async function pack(files, now = new Date()) {
    const names = uniqueNames(files.map((file) => file.name));
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const body = [], directory = [];
    let offset = 0, directorySize = 0;
    for (const [i, { blob }] of files.entries()) {
      const name = new TextEncoder().encode(names[i]);
      const crc = GWC_PNG.crc32(new Uint8Array(await blob.arrayBuffer()));
      const shared = [[2, 20], [2, UTF8_NAMES], [2, 0], [2, time], [2, date], [4, crc], [4, blob.size], [4, blob.size], [2, name.length], [2, 0]];
      const local = record([[4, 0x04034b50], ...shared]);
      const entry = record([[4, 0x02014b50], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]);
      body.push(local, name, blob);
      directory.push(entry, name);
      offset += local.length + name.length + blob.size;
      directorySize += entry.length + name.length;
      if (offset + directorySize > LIMIT) throw new Error("ZIP too large");
    }
    const end = record([[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, directorySize], [4, offset], [2, 0]]);
    return new Blob([...body, ...directory, end], { type: "application/zip" });
  }

  globalThis.GWC_ZIP = { pack };
})();
