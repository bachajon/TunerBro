# Architecture

A BIN is a fixed-length byte array. An edit session retains the original, a working copy, the set of changed byte offsets and an undo/redo history. Grid edits, pastes, family copies and patches validate their writes before committing. Undo restores the recorded bytes, including untouched neighboring bits in masked fields. Download and host handoff each receive an independent copy of the working bytes. Integrity correction and ECU writing belong to the flashing tool.

## Packages

| Package | Responsibility |
| --- | --- |
| `@tunerbro/core` | DOM-free storage formats, expressions, native definitions, parsers, address translation, scanner, registry, edits, family matching, comparison primitives and verified patch targets |
| `@tunerbro/editor` | Shadow DOM mount, local worker, file and definition pickers, map list, table, canvas plot, hex view, comparisons and save review |
| `apps/site` | Standalone entry point, install manifest, app icons and scoped service worker |
| `fixtures` | Generated test inputs, neutral demo response surface, synthetic A2L cases and the optional loopback test driver |

The browser needs a static HTTP origin. ESM and classic-script bundles resolve their worker, CSS, fonts and packs relative to their own URL. Hosts can override the asset directory at mount. The standalone site registers its own service worker. An embed loads its assets under the host's normal fetch and caching rules.

## Files and maps

XDF, A2L and native JSON share an item model. A cell's file offset combines the stored offset, file displacement and row, column and plane strides. Some A2L layouts reverse storage order or derive breakpoints. Use the core accessors to read coordinates and edit axes. Known Yamaha full and application-only images require different displacements. The same recognized map lands on identical application bytes in both.

The versioned native schema validates imported JSON in the parsing worker. Its precompiled validator runs without runtime code generation. After import, the editor checks unique IDs and address bounds against the open image. The format retains source-specific metadata, categories, conversions and import diagnostics. Regenerate the validator after changing the schema with `node scripts/compile-schema.mjs`. [Native JSON schema](../packages/core/schema/definition-v1.schema.json) · [Definition formats](definitions.md)

An opening worker identifies the platform, reads the selected definition pack and scans supported Denso headers. The file parser accepts selected local sidecars for A2L includes. Expensive parsing, definition export and the Changes index run in workers. Large parsed item lists cross the worker boundary in chunks. Cancelling an import terminates the worker. The editor replaces its session or definition only after the new result validates. Ordinary table and hex reads access the working byte array directly.

## UI and dependencies

Preact 10.29.0 supplies component state, events and keyed reconciliation. Shadow DOM and a single editor stylesheet isolate the UI from each host's Tailwind/daisyUI styles. The canvas plot and windowed map, table and hex views handle dense data. Styling is authored against semantic tokens shared by the site and embed. This keeps the classic-script distribution self-contained.

Saxes 6.0.0 and its xmlchars dependency read XML with namespace-aware tokenization. The A2L tokenizer, binary model and arithmetic parser are local implementations. Inter and IBM Plex Mono are bundled through Fontsource 5.3.0 and each carries a font license. Ajv compiles the native schema during development. esbuild bundles the runtime, TypeScript emits declarations, Vitest runs core checks, and Playwright exercises the shipped files. Exact package versions are locked.

## Local storage and offline access

The editor reads selected files directly from browser memory. The site ships its own fonts and has no account, analytics or upload service. Recent files are an explicit preference and use local IndexedDB. Clearing recent files removes those copies. Service-worker storage holds the public app assets. Cache names include the registration scope and a content-derived version, allowing multiple subpath installations on one origin.
