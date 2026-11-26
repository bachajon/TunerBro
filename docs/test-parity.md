# Tune test parity

This audit covers every named test in YotaFlash’s `internal/tune`, `webui/tune_test.go` and `internal/firmware`, plus YamaFlash’s `internal/tune` and `internal/yamaha`. YotaFlash’s audited files are identical at `e4d1d6d` and `740f4c1`. YamaFlash’s base revision is `f6853c5`. The browser comparisons exercise the local hosts’ actual Tune pages.

**Ported** means the same externally observable editor behavior has a direct test. **Different coverage** names the replacement test and its limits. **Host only** covers transport, packages or ECU operations. **Superseded** identifies checksum or save-policy tests removed from the editor’s scope. The standalone editor exports the edited bytes. Checksum verification, correction and flashing belong to the host.

## YotaFlash scanner and naming

The replacement cases are in [scanner.test.ts](../packages/core/src/scanner.test.ts) and [xdf.test.ts](../packages/core/src/xdf/xdf.test.ts).

| Go test | Coverage | Vitest case |
| --- | --- | --- |
| `TestScanReadsTheShift` | Ported | `reads 2D and 3D shifts, strides, signed rows and raw cell values` |
| `TestScanReadsManyPlanes` | Ported | `recognizes 12 and 25 planes, retaining the final cell` |
| `TestScanSkipsThePointerTableDecoy` | Ported | `drops a pointer-table decoy that runs into a stronger map` |
| `TestScanPrefersTheUnshiftedReadingOfTheSameBytes` | Ported | `prefers an unshifted map on a tie` |
| `TestScanIgnoresAShiftedReadingInsideAMap` | Ported | `ignores a larger shifted candidate starting inside another map’s cells` |
| `TestScanSkipsAnUnsignedMapsShiftedReading` | Ported | `rejects a shifted interpretation when an unsigned interpretation of the same bytes is valid` |
| `TestScanSkipsAShiftedHeaderAcrossCurves` | Ported | `drops a shifted header when crossing curves cover the bytes better` |
| `TestScanKeepsThinMapsInRuns` | Ported | `keeps adjacent thin tables and standalone tall tables` |
| `TestNamingKeepsTheShift` | Different coverage | The Go test injects a synthetic naming rule. The only shipping naming rule requires three rows, while a shifted candidate requires at least four. `rejects a shifted record too narrow for the production naming profile` exercises the public scanner. The scanner and XDF shift tests verify retained shifts separately. |
| `TestXDFCarriesTheShift`, `TestUnshifted` | Ported | `preserves modern subtracting bases and split planes with output shifts` and `recognizes bounded, uniquely linear output shifts only in known authors’ tables` cover shifted planes, foreign authors, the Go expression matrix and refused writes. |
| `TestScanFindsTheDemoMaps`, `TestSeveralMatchesAreNumbered` | Ported | `names repeat matches in address order and retains scales and units` |
| `TestScanRejectsWhatIsNotAMap` | Ported | `rejects index runs, broken axes, invalid dimensions, standalone thin tables, and partial records` |
| `TestNamesNeedTheModelProfile` | Ported | `matches engine family identity in either formatted or compact form` and `names repeat matches in address order and retains scales and units` |
| `TestScanRealImages` | Different coverage | `agrees with the Go census and finds the three named profile maps` and `matches every map and axis from the local Go Tune open endpoint` compare all 311 maps on the supplied Toyota image. The host suite accepts a larger private corpus. |

## Built-ins, XDF and families

Optional parity tests read the original XDFs from local host checkouts. They exercise sparse family membership, map dimensions, byte order and round-trip encoding. The public suite exercises layout validation with synthetic data. [Layout tests](../packages/core/src/layout.test.ts) · [Family tests](../packages/core/src/families.test.ts) · [XDF tests](../packages/core/src/xdf/xdf.test.ts)

| Go test | Coverage | Vitest case |
| --- | --- | --- |
| `TestBuiltinIndex`, `TestBuiltinDefinitionIsShared`, `TestBuiltinsMatchTheTacomaRepo` | Host only | The catalog and its asset cache belong to the original hosts. |
| `TestCheckBuiltinLayout`, `TestBuiltinsOnStockImages`, `TestBuiltinsRefuseDisplacedImages` | Imported definition checks | The layout tests cover four header layouts, shifted data, big-endian curves and a local Toyota BIN/XDF pair. |
| `TestBuiltinsRefuseTheVirtualECUImage`, `TestBuiltinsRefuseOtherBuilds` | Host only | Selecting a hosted definition by calibration ID belongs to the original hosts. |
| `TestFamiliesResolveInEveryEngineXDF` | Ported | `resolves the exact family dimensions, members and sparse coordinates in $file` checks each pack, unique ownership, missing coordinates, curve-only overlays and a failed copy to a missing destination. It also checks Yamaha’s six groups. The optional host comparison `matches every Toyota family member, selector and overlay style against Go` compares every member title, coordinate, option order, color group and dash setting with the original host on all 14 packs. |
| `TestFamilyRules` | Ported | `keeps shift pairs together and excludes values, singleton families and duplicate coordinates` checks the original option ordering, shared up/down colors and dashed downshifts. |
| `TestXDFRoundTrip` (both hosts), Yamaha `TestBundledXDFParses` | Ported | `imports and round-trips the encodings and geometry in a local XDF`; `handles each legacy endian dialect and writes standard endian flags`; `resolves old-style bases, sparse category indexes, stored and fixed axes, nonlinear math and legacy text encodings` |
| `TestXDFRefusesWhatItCannotWrite` | Ported | `refuses unrepresentable exports`; `refuses A2L layouts and conversions whose semantics cannot be written as XDF` extends the same guarantee. |
| `TestParseForeignXDF` | Ported | `resolves old-style bases, sparse category indexes, stored and fixed axes, nonlinear math and legacy text encodings`, `keeps a skipped-item diagnostic and identifies read-only equations`, and `preserves unsupported formulas on axes and cells, displays raw storage, and refuses writes` |
| `TestLinear` | Ported | `preserves the Go linear-equation corpus and retains every non-affine equation` |
| `TestXDFColumnStrideAndOmissions` | Different coverage | `supports padded column-major layouts` verifies both strides and the skipped-item import warning. `refuses unrepresentable exports` checks the standalone writer rejects a lossy export. The Go writer can omit an individual invalid item and annotate the output. |

The two optional cases named `matches every displayed axis and cell on the original {platform} Tune page` compare cell offsets and formatted values by item name. They use checkouts of the original hosts with their classic Tune scripts. Yamaha’s original importer omits one nested scalar. The test checks that scalar independently at its definition address. `addresses the same imported Yamaha map in plain and full flash shapes` exercises both mappings. The two additional fan thresholds belong to the original host. [Layout tests](../packages/core/src/layout.test.ts)

## Table updates and patches

The port tests atomic byte changes, verification of stock and applied states, reversibility and unavailable package data. Browser CUW decoding remains deferred. [Patch tests](../packages/core/src/patches.test.ts)

| Go test | Coverage | Vitest case or boundary |
| --- | --- | --- |
| Toyota `TestToggleApplyAndRevert` | Ported | `verifies a {side} baseline, completes a partial update, and restores the opened bytes`, `requires each entire table to equal stock or applied, including the stored axis`, and `preserves an image opened applied, including SHA-only tables with an unknown stock preimage` |
| Toyota `TestToggleRefusals` | Ported | `refuses missing or wrong packages, other builds, ambiguous titles, displaced headers and layout changes` |
| Toyota `TestToggleSpecs` | Ported | `resolves the two Toyota update sets on local XDFs using synthetic bytes` |
| Toyota `TestPackages`, `TestIntegrationTogglePackages`, `TestTogglesOnStockImages` | Different coverage for editable table bytes. Host only for package I/O and decoding. | `resolves the two Toyota update sets on local XDFs using synthetic bytes` uses an injected source of decoded table bytes. Reading package files from a host directory, selecting attachments, native decoding and the larger private stock corpus remain outside this run. |
| Toyota `TestFinalizeTakesTheRuleFromTheOpenedImage` | Superseded | Checksum policy belongs to the host. |
| Yamaha `TestPatchesWellFormed` | Ported | `ships exactly the two drivability patches, each with distinct reversible spans` and `refuses malformed or out-of-range definitions` |
| Yamaha `TestDetectApplyRoundTrip`, `TestApplyRefusesWrongImage` | Ported | `detects, applies and reverses every drivability patch at delta {delta}` and `refuses an unknown calibration, wrong offset, or custom region without modifying any other region` |

## Tune HTTP tests

YotaFlash’s HTTP tests combine editor, web server and transport behavior. The browser equivalents run through the mounted editor. Token gates, adapter ownership, transfer jobs and the virtual writer belong to the server. YamaFlash has no dedicated Tune HTTP test file. [Editor browser tests](../tests/e2e/editor.spec.ts) · [Layout tests](../packages/core/src/layout.test.ts) · [XDF tests](../packages/core/src/xdf/xdf.test.ts) · [Patch tests](../packages/core/src/patches.test.ts)

| Go test | Coverage | Replacement or boundary |
| --- | --- | --- |
| `TestTuneEditFinalizeWriteReadBack` | Different coverage for edits. Superseded for checksums. Host only for transfer. | `opens a BIN and XDF, edits and pastes, copies a family, undoes, and saves exact bytes` crosses the real browser file boundary. The virtual ECU write/readback remains with the Go host. |
| `TestTuneEndpointsAreOfflineAndGated` | Different coverage for offline editing. Host only for HTTP gating. | `keeps the subpath app available offline and opens the synthetic demo after reload`; the BIN/XDF browser case also checks its network requests. |
| `TestTuneXDFEndpoints` | Different coverage | The browser BIN/XDF case opens an imported XDF. The XDF tests `refuses non-XDF input`, `refuses unrepresentable exports` and the per-pack round trip exercise the parser and writer directly. HTTP status codes and MIME headers belong to the host. |
| `TestTuneOpenReportsTheBuiltinDefinition`, `TestTuneSavesEveryBuiltinCalibration` | Host only | TunerBro opens a recognized BIN and lets the user import its matching definition. |
| `TestTuneOpenReportsWhatSaveRefuses`, `TestTuneAndWriteTrustSelfCheckedCalibrations` | Superseded | The host owns checksum and write eligibility decisions. |
| `TestTuneBuiltinXDFDownload` | Host only | The standalone browser test checks the former XDF and A2L download URLs return 404. |
| `TestIntegrationTuneStockImages` | Different coverage | `matches every displayed axis and cell on the original toyota Tune page`, `matches every map and axis from the local Go Tune open endpoint` and `accepts a local Toyota definition and refuses shifted headers` use one supplied Toyota reference. The multi-image host corpus, write policy and checksum checks stay with the host. |
| `TestTuneToggleEndpoints` | Different coverage | `verifies a {side} baseline, completes a partial update, and restores the opened bytes` exercises the edit operation. Session tokens, HTTP dispatch and server-side package lookup remain host concerns. |

## Host-owned firmware and transport tests

| Source | Go tests | Disposition |
| --- | --- | --- |
| YotaFlash firmware checksum | `TestChecksumReferenceVectors`, `TestChecksumProfilesAndFinalizers`, `TestSelfCheckTrustsConsistentUnlistedImages`, `TestBundledImagesRoundTripByteExactly`, `TestRealImagesRoundTripByteExactly`, `TestRandomEditsBalanceTo0xAA55`, `TestNonzero0x3082IsKeptAndCounted`, `TestGearboxEditsKeepU16Zero` | Superseded. The Go host retains these checksum assertions. |
| YotaFlash firmware recovery | `TestPlanAndRecoveryRejectDifferentValidImage` | Host only. Recovery and writing are transport operations. |
| YotaFlash firmware CUW and native records | `TestIntegrationBundledCUWMatchesTacomaReference`, `TestCUWRejectsCorruptContainers`, `TestCUWNativeRoundTripAndInvalidStreams`, `TestReferenceProfileConfirmsUnknownEngineRule`, `TestNativeRecordsMatchTacoma`, `TestNativeRecordFallsBackToRawTransformedPage` | Host only. CUW package decoding, native records and checksum reference validation remain in Go. |
| YamaFlash checksum | `TestSum32RoundTrip` | Superseded. The host retains the checksum assertion. |
| YamaFlash transport | `TestSeedToKeyKnownVectors`, `TestCalMD5`, `TestFeistelKnownAnswer`, `TestFeistelRoundTrip`, `TestFeistelECB`, `TestFeistelPartialBlockRejected` | Host only. These tests target security access, transfer integrity and the encrypted transfer codec. |

## Reproduction

The public suite uses synthetic bytes and synthetic definitions. Run `npm test` from the repository root. The private comparisons also need the two paired reference BIN/XDF directories, local host checkouts, Go and Playwright Chromium. Set `TUNERBRO_IMAGES`, `TUNERBRO_YOTAFLASH` and `TUNERBRO_YAMAFLASH` to those locations before running the suite. Their absence skips the affected tests. The browser parity harness talks to loopback and compares digests in memory. The reference files remain outside version control.
