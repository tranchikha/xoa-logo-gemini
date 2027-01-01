# Gemini logo cleaner

Removes the visible Gemini sparkle from your own Gemini / Nano Banana images and Gemini videos.
Open `index.html` in a current browser and drop images in. No install, no upload.

- **Same size:** the image is never cropped or resized. Only the logo area (about 50x50 px on a
  1344x756 image) changes; every other pixel stays identical for PNG input.
- **Lossless output:** always PNG. Metadata chunks of PNG input are kept. JPEG and WebP input is saved
  as PNG so that nothing is compressed again; the file gets larger and its metadata is not carried over.
- **Many images:** with two or more results, one button downloads them all as a ZIP, built in the browser.
- **How:** the logo is a light overlay, so the pixels under it are computed back from its shape, opacity
  (30% or 50%) and brightness, measured in each image. Several logos in one image are all removed.
  Only the 1-2 px outline, damaged by compression, is filled from its neighbours.
- **Privacy:** the page's Content-Security-Policy makes the browser block every connection to other servers.
- **Videos:** MP4, MOV and WebM in current Chrome or Edge. The logo is undone with a measured mask; up to 120 frames of the clip are used to find it and adjust its rim.
  Video must be encoded again (H.264, at least 4 times the source bitrate); the sound is copied. Checked on 1080p and 720p Gemini clips.
- **Limits:** at most 50 million pixels per image. Use the original download. Images enlarged to 2720x1530 work too; other cropped or resized images are mostly reported as "no logo found" and left alone.
  The invisible SynthID mark is not targeted; the image can still be identified as AI-made.

Deploy on Cloudflare Workers (static files, `wrangler.jsonc`), connected to this repository: project name
`xoa-logo-gemini`, build command `mkdir -p dist && cp -r index.html _headers *.js NOTICE.md licenses dist/`,
deploy command `npx wrangler deploy`

Tests (Node.js 22 or later): `node --test`

Licenses: [LICENSE_INFO.md](LICENSE_INFO.md), [NOTICE.md](NOTICE.md), full texts: [MIT](licenses/GeminiWatermarkTool-MIT.txt), [MPL-2.0](licenses/Mediabunny-MPL-2.0.txt)
