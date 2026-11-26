# Browser performance and verification

Measurements on November 25, 2026 used an Apple M1 Max and headless Chromium 159.0.8154.6. The production build ran on a local static server. The image and benchmark data were generated synthetically. Machine speed, browser, display and storage affect these timings.

| Operation | Measured result | Brief target |
| --- | --- | --- |
| Open 2,097,152-byte Toyota image and 649,773-byte built-in XDF with 330 items | 75.0 ms median, 93.0 ms maximum across seven fresh browser contexts | First map within 1 s |
| Change a selected column in a visible 30 × 30 grid | 0.8 ms median, 1.0 ms p95, 1.0 ms maximum over 40 selections | Repaint within 8 ms |
| Apply an edit to all 900 cells in a visible 30 × 30 grid | 5.9 ms median, 7.5 ms p95, 7.8 ms maximum over 30 edits | Repaint within 8 ms |
| Parse a 52,481,249-byte A2L with 25,674 distinct characteristics | 1.21 s for the worker and result delivery, 1.23 s through the first map in the editor | Under 5 s |
| ESM editor, worker and CSS | 121,135 bytes gzip | Up to 250,000 bytes gzip |

Image-open timing starts at the file input’s change event and includes platform recognition, fetching and parsing the actual built-in XDF, initial table rendering and two animation frames. Each iteration disables the service worker and starts with a fresh HTTP cache. Grid timings cover input handling through DOM changes and forced layout. The edit test alternates a one-count increase and decrease across all 900 selected cells. GPU composition and display scanout are outside these measurements. The slowest whole-grid edit took 8.4 ms before the grid began reusing cell styles and handling double-clicks on the table. The maximum in the current build was 7.8 ms.

During the standalone A2L worker run the browser serviced 75 animation frames and the worker sent 202 progress reports. The worker returned 101 batches of parsed map records. The longest frame interval was 32 ms including result delivery. During the full import, the editor mounted 47 map-list buttons, serviced 74 frames and recorded a longest interval of 57 ms. The Long Tasks API recorded 0 main-thread tasks of at least 50 ms in the standalone test and 0 during the full import.

The ESM editor accounted for 65,136 gzip bytes, the worker 49,613 and CSS 6,386. The alternative classic-script editor measured 65,214 gzip bytes. Fonts and separately loaded definition packs are outside the editor budget.

Run the measurements and browser suite from a fresh production build.

```sh
npm run build
node --import tsx scripts/measure.mjs
npm run e2e
node scripts/screenshots.mjs
```

Playwright runs the editor and classic-script host on Chromium, Firefox and WebKit. It covers offline and nested-path hosting, demo entry, XDF loading, A2L import cancellation, grid editing, clipboard operations, copying seven family members, undo and redo, cross-definition comparison and saving. The suite compares the complete downloaded BIN against an independently constructed copy containing exactly the expected edits. It also exercises saving back through an in-memory OS file handle, navigating an 8 MiB image on a phone viewport, and reading a definition that contains an unsupported formula.

The screenshot script loads the synthetic demo and captures the landing page, table, fullscreen plot, constants, family-copy preview, diffs, hex view and save review at 390, 1024 and 1600 px in both themes. It captures modal dialogs at viewport size to show their full browser backdrop. [Screenshot directory](screenshots/).
