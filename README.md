# TunerBro

Open a calibration BIN, find its maps and edit them locally in a browser. The landing page’s **Open demo** card opens a generated 30 × 30 response map. You can try a table edit, compare family members, undo it and download the result without supplying a file.

TunerBro saves the opened image with your byte edits applied. Your flashing tool is responsible for checksum correction and writing the ECU. XDF, A2L and JSON files describe the maps. Importing or exporting a definition leaves the image bytes untouched.

## Run locally

Use Node 22.12 or later and npm from the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed in the terminal. `npm run build` creates the standalone site in `apps/site/dist` and the embeddable bundle in `packages/editor/dist`. `npm run preview` serves an existing build. The static site works at a domain root or a nested path. A first visit on localhost or HTTPS caches the app, fonts and built-in definitions for offline use.

## Definitions

The library has 14 Toyota XDFs and one Yamaha XDF, with an A2L conversion for every pack. The converter checks the resulting A2L by importing it again and comparing the native models. The optional address offset translates source addresses into ECU memory addresses.

```sh
npm run convert:packs
npm run convert:xdf -- input.xdf output.a2l
npm run convert:xdf -- input.xdf output.a2l --address-offset 0x10000
```

[Converted A2L files](packages/core/packs/a2l/) · [Source pack provenance](packages/core/packs/README.md) · [Converter research](docs/converter-research.md) · [A2L compatibility](docs/a2l.md) · [Matching sample BINs and definitions](docs/sample-files.md)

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

GPL-3.0-or-later. Host-derived files retain their original notices. The embed licensing decision is open. Calibration changes are the user's responsibility and intended for the user's own vehicle in off-road or competition use. [License](LICENSE) · [Notices](NOTICE)
