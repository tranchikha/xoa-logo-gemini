# Third-party components

One library and one set of third-party data are included:

| Component | Version | Source | License | Commercial use |
|---|---|---|---|---|
| Logo masks in `alpha.js` (from `assets/embedded_assets.hpp`) | commit 7c6a99f2c3df97eb3c430ef87a0c962aea5cb80e | https://github.com/allenk/GeminiWatermarkTool | MIT | Yes |
| Mediabunny (`mediabunny.js`, the unmodified `dist/bundles/mediabunny.min.cjs`) | 1.66.8 | https://github.com/Vanilagy/mediabunny, npm `mediabunny` | MPL-2.0 | Yes |

Mediabunny's only npm dependencies are two type packages (`@types/...`), which are not included.
The owner approved adding Mediabunny on 2026-12-29. It is free of charge.

The logo sizes and margins in `watermark.js` were also learned from that project.

MIT terms: use, change and sell freely; keep the copyright notice and license text with every copy; no warranty.

MPL-2.0 terms: use and sell freely, also inside a closed app; keep the license notices; tell recipients where the
source of the library is; changes to the library's own files must be published under MPL-2.0; no warranty.
