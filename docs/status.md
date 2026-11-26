# Build status

TunerBro opens, edits and saves local calibration images. The owner narrowed the original brief to editing. Checksum verification, correction and writing the ECU are responsibilities of the flashing tool. The landing page and save review state that boundary. The standalone site, embed, map definitions and exported BIN all follow it.

## P0

| Feature | Implementation and verification |
| --- | --- |
| Open and save | Pick or drop a BIN. Save in place through a supported file handle or download a new BIN. Tests independently compare every output byte after a grid edit, TSV paste and seven-member family copy, including the bytes outside the maps. Unknown images use the same editing workflow. |
| Address mapping | Detection distinguishes Toyota modules and Yamaha full/application images. The editor shows the file base and displacement. A2L memory segments, manual signed offsets and XDF base offsets have separate tests. The same memory address resolves correctly in both Yamaha layouts. |
| Definitions and scan | XDF, A2L and native JSON import and export. The library supplies 15 owner-authored XDFs and 15 independently checked A2Ls. The registry checks calibration identity, size, bounds and Toyota dimensions before applying a built-in. The structural scanner and model profiles provide suggested maps. A hex selection can become an editable definition. |
| Conversion and access | Physical displays use endian, bit widths, masks, strides, limits, unit and display precision. The expression parser interprets supported math safely and reports unknown expressions. Ambiguous conversions stay read-only. Fixed-size ASCII has a dedicated editor. See the format guide for the exact ASAP2 vocabulary. |
| Map browser | Category paths, fuzzy filtering, origin and change badges, list-every-item mode, and virtual scrolling. Family selectors cover the actual members of sparse families. |
| Table editing | Single, rectangular and multi-selection, row/column/all headers, Shift and arrow keys, editable step size, percentage edits, smooth, revert, set, flags, original-value tooltips and undo/redo. Both row and column windows scroll through large tables. |
| Constants | Search defined scalar values, edit in physical units, and apply or cancel inline. Edits use the shared history and export. |
| Clipboard | Internal display-unit clip and clipboard TSV. Paste anchors at the selection, clips at the edges and records one transaction. |
| Family copy | The dialog previews every source and destination. Tests apply Mode 3 to Mode 1 over all seven gears, then verify the edited, undone and redone bytes in plain and full layouts. |
| Plots | The plot floats in any table corner, minimizes in place and expands over the table. Curves and rotatable surfaces support touch zoom, hover readings and point-to-cell selection. Family overlays use shared colors for gear/shift pairs and dashed secondary lines. |
| Hex | Windowed hex view, typed file offsets, range selection, ownership coloring and navigation between bytes and maps. Browser tests include an 8 MiB generated image on a phone viewport. |
| Export review | Shows changed maps, bytes and contiguous byte ranges before saving. Ranges are computed in the worker and paginated. Downloads and host callbacks preserve image length and the exact edits. |
| Patches | Two reversible Yamaha drivability patches validate identity, layout and stock/patched contents. The common patch model supports exact byte spans and table-derived source data. Toyota CUW decoding is deferred. |
| Local storage and unsaved work | Image and definition edits have unsaved-change guards. Users can opt into recent files on the device, clear them, or disable the feature. A host can set a fixed persistence policy. |
| Standalone and embed | Static build for root or subpath hosting, offline PWA, classic script and ESM entry points, CSS and declarations. The no-build example and browser tests use the host's actual compiled stylesheet. |

## P1

| Feature | Status |
| --- | --- |
| Second BIN and changes | Physical differences appear in cells. Diffs filters changes across maps and constants, shows before/after values and signed differences, and links to each cell or breakpoint. Byte ranges and comparison notes are paged. |
| Cross-definition comparison | A second definition can be XDF, A2L or native JSON. Maps match by name. The report includes missing or duplicate names, incompatible units and differences in dimensions. |
| Editable axes | Stored breakpoints support format-specific edits, including adjacent-delta compensation where required. Fixed labels update the definition. Shared, normalized and rescaled axes respect their source rules. |
| Command palette | Ctrl/Cmd-K opens map and action search. |
| Native JSON | A versioned schema, compiled validator and byte-bounds checks cover import. Export preserves definition metadata and file displacement. |
| Higher-dimensional A2L | CUBOID, CUBE_4 and CUBE_5 flatten higher axes into selectable planes and preserve the higher-dimensional description on exchange. |
| Derived axes | CURVE_AXIS and RES_AXIS resolve from source curves and rescaling pairs. STATUS_STRING_REF displays named status values. |
| Computed characteristics | The core evaluates supported virtual and dependent formulas. **Definitions → Calculated parameter** shows current physical values. Dependent targets and their input chain stay read-only. Automatically rewriting dependent targets and general non-scalar virtual export remain open. |
| Inferred families | Host families retain their exact membership, order and overlay styles. Titles matching supported grouping patterns can form additional families. |

## Validation

A clean checkout passed install, type checking, lint, the production build and reproducible generation of all 15 A2Ls. The public suite passed 173 tests and skipped 14 tests that require local fixtures or host checkouts. Enabling the private tests passed all 187. All 78 browser cases passed across Chromium, Firefox and WebKit.

The public tests use synthetic inputs. Gated tests also compare with the original Go hosts over loopback. The two local reference images cover all stored cells and breakpoints in their shipped definitions, including XDF → A2L → model round trips. Tests check the Go scanner and Tune page displays, host pack provenance, family membership and exact image bytes after edits. The original test inventory records where a Go test targets the host or a feature outside this build. [Test-parity report](test-parity.md)

Two independently published sample pairs were also opened, edited, exported and reopened in all three browser engines. Every displayed cell matched the expected value, and each downloaded BIN matched the independently calculated edit. Separate browser runs on the two stock references verified edited downloads through the same open and save controls. [Sample files, offsets and reproduction steps](sample-files.md)

All 15 generated A2Ls passed a2ltool 3.4.2 strict parsing and consistency checking. The browser suite runs on Chromium, Firefox and WebKit. Screenshots show eight synthetic views at three viewport widths in both themes. Performance measurements report cold map open, column selection, all-cell editing, 50 MiB import, main-thread delays and compressed distribution size. [Performance](performance.md) · [Screenshots](screenshots/) · [Converter research](converter-research.md)

## Decisions and remaining work

- The demo BIN uses a perturbed, generated 30 × 30 response surface with a neutral name. Its stock reference was used only in local validation. The public demo is intended for practice.
- Default colors follow YamaFlash and YotaFlash. Preferences retain Viridis and blue alternatives. The editor uses Preact, shadow-root CSS and a 2D canvas renderer. A WebGL renderer is a later feature.
- The source checkout supplied no repository-local Git identity. The new repository uses the source checkout’s effective author identity, written only to the new repository’s local configuration.
- The site and packages currently use GPL-3.0-or-later. An embedded release in the MIT hosts needs the owner's licensing decision. The product name and domain are still working choices.
- P2 includes BinToolz patches, Intel HEX/S19, browser CUW decoding and datalog overlays. Neither host has been integrated or published as part of this work. The host integration guide identifies its update paths and writer responsibilities. [Integration guide](integration.md)
