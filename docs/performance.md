# Browser performance and verification

Measurements on November 26, 2026 used an Apple M1 Max and headless Chromium 159.0.8154.6. The production build ran on a local static server. The image and benchmark data were generated synthetically. Machine speed, browser, display and storage affect these timings.

| Operation | Measured result | Brief target |
| --- | --- | --- |
| Open 2,097,152-byte synthetic BIN and 89,452-byte local XDF with 34 items | 90.1 ms median, 94.2 ms maximum across seven fresh browser contexts | First map within 1 s |
| Change a selected column in a visible 30 × 30 grid | 1.0 ms median, 1.2 ms p95, 1.3 ms maximum over 40 selections | Repaint within 8 ms |
| Apply an edit to all 900 cells in a visible 30 × 30 grid | 7.8 ms median, 10.4 ms p95, 11.1 ms maximum over 30 edits | Repaint within 8 ms |
| Parse a 52,481,249-byte A2L with 25,674 distinct characteristics | 1.28 s for the worker and result delivery, 1.26 s through the first map in the editor | Under 5 s |
| ESM editor, worker and CSS | 120,986 bytes gzip | Up to 250,000 bytes gzip |

Image-open timing starts at the file input’s change event and includes platform recognition, opening and parsing a generated XDF through the local definition picker, initial table rendering and two animation frames. Each iteration disables the service worker and starts with a fresh HTTP cache. Grid timings cover input handling through DOM changes and forced layout. The edit test alternates a one-count increase and decrease across all 900 selected cells. GPU composition and display scanout are outside these measurements. The median whole-grid edit met the 8 ms target in this run. The slowest edit took 11.1 ms.

During the standalone A2L worker run the browser serviced 80 animation frames and the worker sent 202 progress reports. The worker returned 101 batches of parsed map records. The longest frame interval was 34 ms including result delivery. During the full import, the editor mounted 47 map-list buttons, serviced 76 frames and recorded a longest interval of 51 ms. The Long Tasks API recorded 0 main-thread tasks of at least 50 ms in the standalone test and 0 during the full import.

The ESM editor accounted for 65,810 gzip bytes, the worker 48,400 and CSS 6,776. The alternative classic-script editor measured 65,883 gzip bytes. The bundle budget excludes fonts.

Run the measurements and browser suite from a fresh production build.

```sh
npm run build
node --import tsx scripts/measure.mjs
npm run e2e
node scripts/screenshots.mjs
```

Playwright runs the editor and classic-script host on Chromium, Firefox and WebKit. It covers offline and nested-path hosting, demo entry, XDF loading, A2L import cancellation, grid editing, clipboard operations, copying seven family members, undo and redo, cross-definition comparison and saving. The suite compares the complete downloaded BIN against an independently constructed copy containing exactly the expected edits. It also exercises saving back through an in-memory OS file handle, navigating an 8 MiB image on a phone viewport, and reading a definition that contains an unsupported formula.

The screenshot script loads the synthetic demo and captures the landing page, table, expanded plot, constants, family-copy preview, diffs, hex view and save review at 390, 1024 and 1600 px in both themes. It captures modal dialogs at viewport size to show their full browser backdrop. [Screenshot directory](screenshots/).
