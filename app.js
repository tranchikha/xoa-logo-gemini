// Page logic: read the dropped files, clean them, offer the result for download.
(() => {
  const list = document.getElementById("list");
  const drop = document.getElementById("drop");
  const pick = document.getElementById("pick");
  const bulk = document.getElementById("bulk");
  const all = document.getElementById("all");
  const note = document.getElementById("note");
  const results = []; // { name, blob } of every cleaned file
  let waiting = 0, packing = false;
  const megabytes = (n) => `${(n / 1048576).toFixed(2)} MB`;

  function showBulk() {
    bulk.hidden = results.length < 2;
    all.disabled = waiting > 0 || packing;
    all.textContent = `Tải tất cả ${results.length} file (.zip)`;
    note.textContent = packing ? "Đang tạo file ZIP…" : waiting ? `Còn ${waiting} file đang xử lý…` : "";
  }

  async function downloadAll() {
    packing = true;
    showBulk();
    let problem = "";
    try {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await GWC_ZIP.pack(results));
      link.download = "da_xoa_logo.zip";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch {
      problem = "Không tạo được file ZIP (có thể quá lớn). Hãy tải từng file.";
    }
    packing = false;
    showBulk();
    if (problem) note.textContent = problem;
  }

  // JPEG, WebP and rare PNG kinds: let the browser decode them, then save as PNG.
  async function decodeWithBrowser(file) {
    const bitmap = await createImageBitmap(file);
    GWC_PNG.checkSize(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0);
    const { width, height, data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
    if (data.some((v, i) => i % 4 === 3 && v < 255)) return GWC_PNG.fromPixels(width, height, 4, data);
    const rgb = new Uint8Array(width * height * 3);
    for (let i = 0, o = 0; i < data.length; i += 4) {
      rgb[o++] = data[i];
      rgb[o++] = data[i + 1];
      rgb[o++] = data[i + 2];
    }
    return GWC_PNG.fromPixels(width, height, 3, rgb);
  }

  const isVideo = (file) => file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/i.test(file.name);

  function addResult(status, name, blob, text) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    results.push({ name, blob });
    status.textContent = text;
    status.append(link);
    return link;
  }

  async function cleanVideo(file, item) {
    const status = document.createElement("div");
    status.textContent = `${file.name}: đang đọc video…`;
    item.append(status);
    try {
      const result = await GWC_VIDEO.clean(file, (part) => {
        status.textContent = `${file.name}: đang xử lý ${Math.floor(part * 100)}%…`;
      });
      if (!result) {
        status.textContent = `${file.name}: không tìm thấy logo Gemini, video được giữ nguyên. `
          + "Có thể video đã sạch logo. Nếu vẫn thấy logo, hãy dùng video gốc (chưa cắt khung hình, chưa đổi kích thước).";
        return;
      }
      const { blob, width, height } = result, name = file.name.replace(/\.\w+$/, "") + "_clean.mp4";
      const link = addResult(status, name, blob, `${file.name}: ${width}×${height}, ${megabytes(file.size)} → ${megabytes(blob.size)}. `);
      link.textContent = "Tải video";
      const preview = document.createElement("video");
      preview.controls = true;
      preview.src = link.href;
      item.append(preview);
    } catch (error) {
      status.textContent = `${file.name}: không xử lý được video (${error.message}). Hãy thử Chrome hoặc Edge bản mới.`;
    }
  }

  async function clean(file, item) {
    const status = document.createElement("div");
    status.textContent = `${file.name}: đang xử lý…`;
    item.append(status);
    try {
      const image = await GWC_PNG.decode(new Uint8Array(await file.arrayBuffer())) || await decodeWithBrowser(file);
      const logos = GWC.remove(image);
      if (!logos.length) {
        status.textContent = `${file.name}: không tìm thấy logo Gemini, ảnh được giữ nguyên. `
          + "Hãy dùng ảnh gốc tải từ Gemini (chưa cắt, chưa đổi kích thước).";
        return;
      }
      const blob = new Blob([await GWC_PNG.encode(image)], { type: "image/png" });
      const link = addResult(status, file.name.replace(/\.\w+$/, "") + "_clean.png", blob,
        `${file.name}: ${image.width}×${image.height}, ${megabytes(file.size)} → ${megabytes(blob.size)}, đã xóa ${logos.length} logo. `);
      link.textContent = "Tải ảnh";
      const preview = new Image();
      preview.src = link.href;
      preview.alt = `Ảnh đã xóa logo: ${file.name}`;
      item.append(preview);
    } catch (error) {
      status.textContent = error.tooLarge
        ? `${file.name}: ảnh quá lớn, tối đa ${GWC_PNG.MAX_PIXELS / 1e6} triệu pixel.`
        : `${file.name}: không đọc được ảnh (${error.message}).`;
    }
  }

  async function addFiles(files) {
    waiting += files.length;
    showBulk();
    for (const file of files) {
      const item = document.createElement("section");
      item.className = "item";
      list.prepend(item);
      await (isVideo(file) ? cleanVideo : clean)(file, item);
      waiting--;
      showBulk();
    }
  }

  all.addEventListener("click", downloadAll);
  pick.addEventListener("change", () => {
    addFiles([...pick.files]);
    pick.value = "";
  });
  addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("over");
  });
  addEventListener("dragleave", () => drop.classList.remove("over"));
  addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("over");
    addFiles([...event.dataTransfer.files]);
  });
})();
