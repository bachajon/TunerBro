# TunerBro

TunerBro is an open-source ECU map editor for your browser. Edit tables, rotate 3D plots, and compare each changed byte with stock. It works offline on Windows, macOS, and Linux. Your files stay on your device.

**[Live demo](https://tunerbro.io/)** · [Open a BIN](#open-your-own-bin) · [Run locally](#run-locally) · [Embed](docs/integration.md)

<picture>
  <source media="(max-width: 640px) and (prefers-color-scheme: dark)" srcset="docs/screenshots/torque-map-mobile-dark.png">
  <source media="(max-width: 640px)" srcset="docs/screenshots/torque-map-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/torque-map-dark.png">
  <img src="docs/screenshots/torque-map-light.png" alt="TunerBro’s second-gear torque table with the 165.6 Nm cell selected, a waveform above the grid, and a 3D surface in the corner.">
</picture>

## Trace a single edit

The [live demo](https://tunerbro.io/) starts with 12 edits to a sample Tacoma torque map. Choose **Open demo** to follow one of them through the full editor.

1. Open **Diffs** and select **Row 7, column 8**. The table jumps to the cell that changed from **163.6 to 165.6 Nm**. Gold corners mark edited cells.
2. Click **Waveform** above the table. The chart shows all 289 samples in the 17 × 17 map and selects that cell at file offset `0x0200DA`.
3. Turn on **Side by side**. The first byte of the pair changed from `73` to `B3`. The second stayed at `2D`.

<picture>
  <source media="(max-width: 640px) and (prefers-color-scheme: dark)" srcset="docs/screenshots/waveform-mobile-dark.png">
  <source media="(max-width: 640px)" srcset="docs/screenshots/waveform-mobile-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/waveform-dark.png">
  <img src="docs/screenshots/waveform-light.png" alt="The waveform highlights offset 0x0200DA. The current sample is 11,699, the reference is 11,635, and the hex view highlights the changed byte below.">
</picture>

> **Why does the waveform show +64 when the table shows +2 Nm?** The waveform plots raw values. This map stores 32 counts per Nm, so a difference of 64 counts equals 2 Nm.

Scroll to zoom, drag to pan, or select a sample and choose **Open map** to return to its cell. Try entering a new value, pressing **Set**, then checking **Diffs** again. [Waveform controls and shortcuts](docs/offline.md#read-the-waveform)

You can also edit directly on the landing page. **Open demo** keeps your edits and undo history. **Start from stock** opens a clean sample.

## Open your own BIN

A **BIN** holds the calibration bytes. A **definition** tells TunerBro where the maps are and how to convert those bytes into values such as RPM or torque. Use a TunerPro XDF, A2L, or TunerBro JSON file that matches your calibration and file layout.

| What you have | Where to start |
| --- | --- |
| BIN and definition | Choose **Open BIN with definition** and select both files. If the BIN is already open, use **Definitions**. |
| BIN only | Choose **Open BIN file**. If no maps are known, **Maps** shows a full-file waveform. Try **Overview → Discover** to find possible tables. |
| Two BINs | Open the edited BIN, then use **Compare** to load the stock copy. Review changes in **Diffs**. |
| Saved project | Drop the `.tbr` file onto the editor to resume your work. |

Discovery suggests table shapes. Verify the addresses, axes, units, and scaling before relying on a result. See [matching sample files](docs/sample-files.md), [definition formats](docs/definitions.md), and [platform addressing](docs/platforms.md).

### Save your work

- **Files → Save project** bundles the original and edited images, any comparison image, definitions, bookmarks, and workspace settings in one `.tbr` file. Keep it private because the contents are unencrypted.
- **Save image** shows the changed byte ranges for review. Choose **Download BIN** to export the edited image. Importing or exporting a definition leaves the image bytes untouched.

**Your flashing tool handles checksum correction and writing to the ECU.**

## Run locally

With Node.js 22.12 or later and npm installed, run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [127.0.0.1:4173](http://127.0.0.1:4173/) or the URL printed in the terminal. The development command builds once and starts a static server. After source changes, run `npm run build` and refresh the page.

- **Use it offline** by opening `packages/editor/dist/TunerBro.html` directly in a browser. This single file includes the editor, demo, and workers. The hosted site also caches the app for offline use. [Offline guide and file limits](docs/offline.md)
- **Host the static site** from `apps/site/dist/` at a domain root or subpath. Use `npm run preview` to serve an existing build locally.
- **Embed the editor** in your app with the bundle in `packages/editor/dist/`. Supply a BIN and definition, then receive the edited bytes after review. [Integration guide](docs/integration.md) · [Plain JavaScript example](examples/plain-host/)

## Developer tools

<details>
<summary><strong>Convert XDF to A2L</strong></summary>

The converter imports the generated A2L and compares it with the original map model before writing the output. Use `--address-offset` when you need to translate source addresses into ECU memory addresses.

```sh
npm run convert:xdf -- input.xdf output.a2l
npm run convert:xdf -- input.xdf output.a2l --address-offset 0x10000
```

[A2L compatibility](docs/a2l.md) · [Converter research](docs/converter-research.md)

</details>

<details>
<summary><strong>Run checks and browser tests</strong></summary>

```sh
npm run typecheck
npm run lint
npm test
npm run build
node scripts/verify-offline.mjs
npx playwright install chromium firefox webkit
npm run e2e
```

The public suite uses generated data. For optional local comparisons, point `TUNERBRO_IMAGES` at the private reference directory and `TUNERBRO_YOTAFLASH` and `TUNERBRO_YAMAFLASH` at the corresponding Go checkouts. Host comparisons run on loopback. Keep personal images, definitions, and screenshots out of the repository.

</details>

## Project documentation

- [Demo data](fixtures/demo.ts) includes ten Tacoma torque tables from YotaFlash’s 89663-04B04 calibration and 28 Ténéré throttle tables in a synthetic image.
- [Architecture and native format](docs/architecture.md) · [Feature status](docs/status.md) · [Performance measurements](docs/performance.md)
- [Design](docs/design.md) · [Screenshot gallery](docs/screenshots/)
- [Host port inventory](docs/port-map.md) · [Test parity](docs/test-parity.md)

## License

[AGPL-3.0-or-later](LICENSE). Files derived from the host applications retain their original [notices](NOTICE). The embedded editor ships with its license and dependency notices.

TunerBro is intended for off-road or competition use on your own vehicle. You are responsible for any calibration changes.
