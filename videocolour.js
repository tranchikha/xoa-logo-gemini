// Browsers label every H.264 video they encode as BT.709, also when the values were left in the
// source's colour system: players then show shifted colours. Writes the source's label instead.
(() => {
  const CODES = { // numbers of ITU-T H.273
    primaries: { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 },
    transfer: { bt709: 1, smpte170m: 6, linear: 8, "iec61966-2-1": 13, pq: 16, hlg: 18 },
    matrix: { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, "bt2020-ncl": 9 },
  };

  // Bit reader for an H.264 parameter set; skips the 3 in "0 0 3", which is not part of the data.
  function reader(bytes) {
    const places = [];
    for (let i = 0, zeros = 0; i < bytes.length; i++) {
      if (zeros >= 2 && bytes[i] === 3) zeros = 0;
      else {
        places.push(i);
        zeros = bytes[i] ? 0 : zeros + 1;
      }
    }
    const state = { at: 0, place: (bit) => [places[bit >> 3], 7 - (bit & 7)] };
    state.bits = (count) => {
      let value = 0;
      for (; count > 0; count--) {
        if (state.at >= places.length * 8) throw new RangeError("parameter set");
        const [byte, shift] = state.place(state.at++);
        value = value * 2 + ((bytes[byte] >> shift) & 1);
      }
      return value;
    };
    state.number = () => { // Exp-Golomb code
      let zeros = 0;
      while (!state.bits(1)) zeros++;
      return 2 ** zeros - 1 + state.bits(zeros);
    };
    return state;
  }

  // Bit position of the three colour numbers in a sequence parameter set, or -1 if it has none.
  function findLabel(read) {
    const { bits, number } = read, skip = (count) => { while (count-- > 0) number(); };
    bits(8);
    const profile = bits(8);
    bits(16);
    number();
    if ([100, 110, 122, 244].includes(profile)) {
      if (number() === 3) bits(1);
      skip(2);
      bits(1);
      if (bits(1)) return -1; // scaling lists: not written by browsers
    }
    number();
    const order = number();
    if (order === 1) return -1;
    if (order === 0) number();
    number();
    bits(1);
    skip(2);
    if (!bits(1)) bits(1);
    bits(1);
    if (bits(1)) skip(4);
    if (!bits(1)) return -1;
    if (bits(1) && bits(8) === 255) bits(32);
    if (bits(1)) bits(1);
    if (!bits(1)) return -1;
    bits(4);
    return bits(1) ? read.at : -1;
  }

  // Changes the label inside a finished MP4 file (Uint8Array). Returns whether it was written.
  function label(file, colour) {
    const numbers = ["primaries", "transfer", "matrix"].map((key) => CODES[key][colour?.[key]]);
    if (numbers.includes(undefined)) return false;
    for (let i = 0; i + 12 < file.length; i++) {
      if (file[i] !== 97 || file[i + 1] !== 118 || file[i + 2] !== 99 || file[i + 3] !== 67 || file[i + 4] !== 1) continue; // "avcC"
      const start = i + 12, set = file.slice(start, start + file[i + 10] * 256 + file[i + 11]);
      if ((set[0] & 31) !== 7) continue;
      try {
        const read = reader(set), at = findLabel(read);
        if (at < 0) return false;
        for (let n = 0; n < 24; n++) {
          const [byte, shift] = read.place(at + n), bit = (numbers[n >> 3] >> (7 - (n & 7))) & 1;
          set[byte] = (set[byte] & ~(1 << shift)) | (bit << shift);
        }
        const check = reader(set); // a new "0 0 3" would shift everything after it
        if (findLabel(check) !== at || numbers.some((number) => check.bits(8) !== number)) return false;
      } catch {
        return false;
      }
      file.set(set, start);
      return true;
    }
    return false;
  }

  globalThis.GWC_VIDEO_COLOUR = { label };
})();
