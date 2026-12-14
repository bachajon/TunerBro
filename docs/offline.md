# TunerBro offline editor

Run `npm ci` once to install the development dependencies. Run `npm run build` from the repository root. Open `packages/editor/dist/TunerBro.html` directly in a modern browser. It contains the app, demo, styles, licenses and worker code. Loading an image and using the editor requires no server. External documentation and source links need an internet connection. The regular site build also caches its assets after a successful service worker install on HTTPS or localhost.

## Try the live demo

The first screen is an editable example. The grid, 3D plot, Overview, Discover, Hex + waveform, Diffs and Constants all share the same in-memory image.

1. Open **Diffs** to see six increases and six decreases on the sample torque map. Choose a cell location to jump to it.
2. Select a cell, enter a value and press **Set**. Use **3D plot** and choose **Both** or **Blend** to compare with the original. Undo and Redo work across views.
3. Choose **Hex + waveform** for the linked waveform, plot and paired bytes. **Discover** scans a separate synthetic 17 × 17 table. Use **View waveform** to inspect its samples before reviewing the proposed definition. This leaves the definition list unchanged.
4. Use **Open demo** to continue with your edits in the full workspace, **Reset demo** to restore the 12 example changes, or **Start from stock** to open a clean sample. Opening a personal image replaces the demo session.

## Compare two images

1. Open the image you want to inspect or edit. Choose **Compare** and load a reference, typically the original. Alternatively, drop two images together in that order. For a single image the reference is the file as opened.
2. Open **Overview** for a coverage strip, identifier hints and sortable map previews. Click the strip to inspect an offset. Coverage counts overlapping definitions once and excludes scanner guesses. Raw differences use the same file offsets. Check identifiers, base addresses and file layouts before drawing conclusions.
3. Use **Diffs** for detailed changes. With separate definitions, matching uses unique names and shared coordinates. Different dimensions and units can limit comparisons. The reference selector accepts a separate definition.
4. In **Maps**, expand the plot to rotate, label sampled points, overlay a dashed reference mesh or blend both surfaces. The blend slider only affects visualization. Delta uses current minus reference. Absolute Δ takes its magnitude. Delta % divides the signed difference by the absolute reference value and omits zero denominators. Comparison plots require matching axes and units. Large tables display up to 45 sampled points per axis. **CSV** exports the selected plane with the displayed axes.
5. **Overview → Transfer edits** reviews a separate target. Only equal-length images with matching identified calibrations qualify, with an exact baseline copy allowed for consistent unverified identities. The tool groups nearby edits and includes the surrounding four-byte words. A region differing from both the baseline and the edit is a conflict and stays unchanged. The output is a new BIN. Review the output separately. TunerBro does not correct ECU checksums or flash devices.

## Inspect and edit

Choose **Open BIN with definition** to select an image and its XDF, A2L or JSON together. You can also open a BIN first. If it has no maps, **Maps** shows the full file as a waveform. Pick a sample and choose **Inspect in Hex** to see its bytes. Choose **Load definition** to add maps.

For a numeric map, the **Waveform** preview above the table tracks the selected cell. Click the preview to open **Hex + waveform** fitted to that map. Choose **Open map** to return to the selected cell. Use the layout menu to add the 3D plot with **Full layout** or hide the chart with **Hex**. Saved projects restore their chosen layout. Enable **Side by side** to compare bytes at the same file offsets. On narrow screens each reference row appears below its current row.

### Read the waveform

- Hover to preview a sample. Click or tap to select its first byte. On the chart, the arrow keys step by one sample, **Home** and **End** select the first and last visible samples, and **+** and **−** zoom. Double-click a mapped byte or press **Enter** in the byte grid to open its cell.
- Scroll over the chart to zoom around the pointer. Drag the chart to pan or drag the **File** strip to move through the entire image. **Center selection** brings an offscreen selection back into view. **Fit map** frames the selected map. **Fit file** returns to the entire image.
- The readout shows raw integers. The solid line tracks the current bytes. Use **Reference** to toggle the dashed comparison with the opened image or a separate reference. Amber ticks mark differences, including edits that leave the lowest and highest values in a group of samples unchanged. For example, the initial torque cell shows a raw difference of +64, which the map definition converts to +2 Nm.
- Samples align to the start of the file. A 16-bit or 32-bit sample can begin before the byte selected in Hex. Choose **8 bit** to inspect individual bytes, including an incomplete word at the end of the file. The chart preserves the minimum and maximum in each group when zoomed out.

**Find / edit** accepts complete hexadecimal bytes or printable ASCII. Find wraps. Replacement requires the selected bytes to match the search and the replacement to have identical length. Fill repeats a pattern that divides the selection exactly. Both operations ask for confirmation, support Undo, and are limited to 256 KiB per operation.

**Overview → Discover** searches 16-bit tables in both byte orders. It checks count headers with increasing axes and ranks headerless shapes by regularity. Specify a custom shape such as 17×17 or 30×30. Offsets are hexadecimal and the end is exclusive. The search steps by two bytes from the starting offset. Narrow the range or adjust the starting alignment to investigate a particular region. Results are limited to 100 non-overlapping candidates. Scores indicate geometric regularity. They cannot establish map purpose, units, scaling, signedness or ECU compatibility. Review candidates and display presets against a verified definition before using them. Re-run discovery after edits.

**Files → Save project** downloads a TunerBro .tbr file containing the original and current images, any comparison image, definitions, notes and workspace settings. The SHA-256 digest checks file integrity. The contents are unencrypted. Save the file privately. Opening a project restores the changes as one undoable operation. Save image exports the edited BIN separately. The optional recent-file setting uses IndexedDB for up to five raw files and their definitions and bookmarks. It associates notes with both filename and original content hash. Browser data can be cleared, so keep a project for long-term use.

## Formats and checks

The local file picker accepts BIN, ROM, ORI, MOD, Intel HEX, Motorola S-record and TunerBro projects. Record imports verify checksums, reject conflicting overlaps, fill gaps with FF and use the lowest address as the base. Exports are contiguous binary images. Maximum image size is 64 MiB including gaps. Record text is limited to 128 MiB. Project metadata is limited to 48 MiB. The project restore operation supports up to 1,000,000 changed bytes and 100,000 runs. HexRegius .hxr projects are a separate format.

Run the following from the repository root to check the compiled artifact and measure the algorithms locally.

~~~sh
npm run typecheck
npm run lint
npm test
npm run build
node scripts/verify-offline.mjs
node --import tsx scripts/benchmark-analysis.ts
npm run e2e -- --project=chromium offline.spec.ts
~~~

The benchmark measures JavaScript processing on synthetic data in Node. It excludes browser rendering, worker startup and message transfer. A limited scan means the candidate or search budget was reached.
