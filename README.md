# TunerBro

TunerBro is a cross-platform alternative to TunerPro for editing ECU maps. Open a BIN with a matching XDF or A2L, tune its tables and compare the result with stock in your browser on Windows, macOS or Linux. You can also embed the editor in your flashing tool. Mount it in your Tune page, open a BIN with your definitions and send the edited bytes back to your write screen. The JavaScript bundle and its assets can ship with your app for offline use. [Integration guide](docs/integration.md) · [Plain JavaScript example](examples/plain-host/)

The standalone landing page runs the editor with a synthetic demo file. The 17 × 17 second-gear torque request map from YotaFlash’s 89663-04B04 Tacoma calibration starts with 12 example changes. Use **Open demo** to continue in the full workspace with the same edits and history, or **Start from stock** for a clean session.

TunerBro saves the opened image with your byte edits applied. Your flashing tool is responsible for checksum correction and writing the ECU. XDF, A2L and JSON files describe the maps. Importing or exporting a definition leaves the image bytes untouched.

## Run locally

Use Node 22.12 or later and npm from the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed in the terminal. `npm run build` creates the standalone site in `apps/site/dist` and the embeddable bundle in `packages/editor/dist`. `npm run preview` serves an existing build. The static site works at a domain root or a nested path. A first visit on localhost or HTTPS caches the app and demo for offline use.

## Offline workspace

Open `packages/editor/dist/TunerBro.html` after building to run the editor directly from disk. Use **Overview** for file comparison and table discovery, **Hex → Full layout** for synchronized bytes, plots and waveforms, and **Files → Save project** to keep edits and bookmarks together. See the [offline guide](docs/offline.md) for file formats, limits, and verification commands.

## Definitions

The demo combines ten Tacoma torque tables (gears 2–6, lock-up engaged and converter open) and 28 Ténéré throttle tables (modes 1–4, gears 0–6) in a standalone example image. For your own BIN, open **Definitions** and select a matching XDF, A2L or native JSON file from your device. The converter checks the resulting A2L by importing it again and comparing the native models. The optional address offset translates source addresses into ECU memory addresses.

```sh
npm run convert:xdf -- input.xdf output.a2l
npm run convert:xdf -- input.xdf output.a2l --address-offset 0x10000
```

[Converter research](docs/converter-research.md) · [A2L compatibility](docs/a2l.md) · [Matching sample BINs and definitions](docs/sample-files.md)

## Checks

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium firefox webkit
npm run e2e
```

The public tests use generated data. To run the additional local comparisons, set `TUNERBRO_IMAGES` to the private paired-reference directory and set `TUNERBRO_YOTAFLASH` and `TUNERBRO_YAMAFLASH` to the respective Go checkouts. The comparisons run on loopback. The images and snapshots of them stay out of the repository.

## Project guide

- [Feature status and verification](docs/status.md)
- [Architecture and native format](docs/architecture.md)
- [Host integration and mount API](docs/integration.md)
- [Definition editing](docs/definitions.md) and [platform addressing](docs/platforms.md)
- [Design](docs/design.md), [screenshots](docs/screenshots/) and [performance measurements](docs/performance.md)
- [Host port inventory](docs/port-map.md) and [test parity](docs/test-parity.md)

AGPL-3.0-or-later. Host-derived files retain their original notices. The bundled embed carries its license and dependency notices. Calibration changes are the user's responsibility and intended for the user's own vehicle in off-road or competition use. [License](LICENSE) · [Notices](NOTICE)
