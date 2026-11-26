# Port map

This inventory records the source symbols and their destination responsibilities. A row is an implementation target. Executed coverage is recorded separately in the build status.

Both hosts keep transport and writer-side checks. Tunerbro owns image editing, definitions and byte-preserving BIN export. Group selectors resolve ordinary items by coordinate, including sparse families. The Yamaha platform supplies the single address adjustment for a full dump. Patch edits verify every region before constructing an undo transaction. Package-derived Toyota values remain a separate provider.

## yotaflash (e4d1d6d, main)

| Source | Destination | Source symbols |
| --- | --- | --- |
| `webui/static/tune.js` | editor workspace, core values, history and families | `tuneRead`, `tuneWrite`, `tuneLimits`, `tuneCell`, `tunePlanes`, `tuneScale`, `tuneShown`, `tuneStored`, `tuneDiffers`, `tuneAxis`, `tuneFmt`, `tuneText`, `tuneUnit`, `tuneLabel`, `tuneHex`, `tuneType`, `tuneDims`, `tuneRegions`, `run`, `tuneFits`, `tuneIndex`, `tuneOpen`, `tuneSetMaps`, `tuneSetFamilies`, `tuneById`, `tuneMember`, `tuneFolded`, `tuneFamilyTarget`, `tuneRenderFamily`, `tuneOverlay`, `tuneOverlayData`, `tuneSetFlat`, `tunePickerOptions`, `tuneShowFamily`, `tuneRenderList`, `show`, `entry`, `item`, `family`, `group`, `tuneSelect`, `label`, `tuneFoldNote`, `tuneRange`, `tuneHeaderButton`, `tuneRenderTable`, `tunePaint`, `tuneRect`, `tuneSelected`, `tuneSetSelection`, `tuneDraw`, `value`, `tuneEdit`, `tuneSmooth`, `tuneRecount`, `tuneAfterEdit`, `tuneStep`, `tuneUpdateBar`, `tuneSetView`, `tuneNumber`, `tuneSetValue`, `tunePick`, `tuneSelectAll`, `at`, `tuneFinalize`, `tuneSave`, `tuneSend` |
| `webui/static/tunedefs.js` | definition form, XDF import, patch controls | `tuneDefine`, `typeOf`, `group`, `field`, `text`, `number`, `choice`, `types`, `show`, `sync`, `fill`, `format`, `read`, `num`, `whole`, `address`, `shown`, `named`, `open`, `close`, `create`, `index`, `edit`, `save`, `remove`, `failure`, `download`, `apply`, `values`, `free`, `replacedNote`, `mismatch`, `size`, `before`, `load`, `applyBuiltin`, `downloadBuiltin`, `reset`, `tuneToggles`, `refresh`, `differs`, `write`, `change`, `row`, `render`, `order`, `edited`, `opened` |
| `webui/static/tunehex.js` | editor virtual hex view | `tuneHexView`, `render`, `paint`, `selection`, `status`, `select`, `clamp`, `reveal`, `show`, `setDraft`, `reset` |
| `webui/static/tuneplot.js` | editor canvas plot | `tunePlot`, `heat`, `theme`, `fit`, `range`, `ticks`, `markers`, `surface`, `project`, `U`, `V`, `T`, `label`, `beside`, `nice`, `curves`, `X`, `Y`, `colour`, `overlay`, `grid`, `color`, `corner`, `draw`, `pick` |
| `webui/tune.go` | local editor open, definitions and patch controls, host-owned finalization | `serveTune`, `tuneOpenReply`, `finalized`, `serveBuiltinXDF` |
| `webui/tune_test.go` | local editor open, definitions and patch controls, host-owned finalization regression suite | `openTune`, `TestTuneEditFinalizeWriteReadBack`, `TestTuneEndpointsAreOfflineAndGated`, `TestTuneXDFEndpoints`, `openTuneReply`, `headerImage`, `TestTuneOpenReportsTheBuiltinDefinition`, `TestTuneOpenReportsWhatSaveRefuses`, `TestTuneSavesEveryBuiltinCalibration`, `TestTuneBuiltinXDFDownload`, `TestIntegrationTuneStockImages`, `bank1`, `tunePackage`, `tuneToggles`, `tuneEdits`, `TestTuneToggleEndpoints`, `TestTuneAndWriteTrustSelfCheckedCalibrations` |
| `internal/tune/builtin.go` | layout validation for imported XDFs | `BuiltinFor`, `BuiltinNamed`, `Builtins`, `File`, `Calibrations`, `Original`, `parsed`, `Definition`, `Check`, `checkBuiltinLayout`, `builtinHeader`, `builtinInside`, `builtinSize` |
| `internal/tune/builtin_test.go` | core/layout tests for imported definitions | `builtinImage`, `TestBuiltinIndex`, `TestBuiltinDefinitionIsShared`, `builtinPut`, `builtinLabels`, `builtinFixture`, `TestCheckBuiltinLayout`, `TestBuiltinsRefuseTheVirtualECUImage`, `builtinStockImages`, `TestBuiltinsOnStockImages`, `TestBuiltinsRefuseOtherBuilds`, `TestBuiltinsRefuseDisplacedImages`, `TestBuiltinsMatchTheTacomaRepo` |
| `internal/tune/combined.go` | core/families | `shiftStyle`, `gearStyle`, `capital`, `Families` |
| `internal/tune/combined_test.go` | core/families regression suite | `TestFamiliesResolveInEveryEngineXDF`, `TestFamilyRules` |
| `internal/tune/defs.go` | core scanner profiles and synthetic fixtures | `Profiles`, `ProfileFor`, `axisValues`, `name`, `DemoMaps` |
| `internal/tune/scan_test.go` | core scanner regression suite | `map2D`, `map3D`, `points`, `TestScanReadsTheShift`, `TestScanReadsManyPlanes`, `TestScanSkipsThePointerTableDecoy`, `TestScanPrefersTheUnshiftedReadingOfTheSameBytes`, `TestScanIgnoresAShiftedReadingInsideAMap`, `TestScanSkipsAnUnsignedMapsShiftedReading`, `TestScanSkipsAShiftedHeaderAcrossCurves`, `TestScanKeepsThinMapsInRuns`, `TestNamingKeepsTheShift`, `TestXDFCarriesTheShift`, `TestUnshifted` |
| `internal/tune/toggles.go` | core/patches and future CUW value source | `String`, `footprint`, `gather`, `sameShape`, `itemsByTitle`, `resolve`, `packageImageFrom`, `prepare`, `isStock`, `evaluate`, `list`, `plural`, `edits`, `findToggle`, `Error`, `toggles`, `applyToggle`, `revertToggle`, `Toggles`, `ApplyToggle`, `RevertToggle`, `cuwDirs`, `Packages` |
| `internal/tune/toggles_test.go` | core/patches and future CUW value source regression suite | `layoutImage`, `fill`, `newToggleFixture`, `source`, `states`, `write`, `inside`, `itemStates`, `TestToggleApplyAndRevert`, `TestToggleRefusals`, `TestToggleSpecs`, `TestPackages`, `repoCUW`, `TestIntegrationTogglePackages`, `stockImage`, `TestTogglesOnStockImages`, `TestFinalizeTakesTheRuleFromTheOpenedImage` |
| `internal/tune/tune.go` | core scanner, model and platforms | `Scan`, `word`, `run`, `rising`, `shiftable`, `raw`, `table`, `parse2D`, `parse3D`, `curve`, `found`, `byEnd`, `withinValues`, `explained`, `keep`, `choose`, `Describe`, `Finalize` |
| `internal/tune/tune_test.go` | core scanner, model and platforms regression suite | `demoImage`, `cell`, `TestScanFindsTheDemoMaps`, `put`, `TestScanRejectsWhatIsNotAMap`, `TestNamesNeedTheModelProfile`, `TestSeveralMatchesAreNumbered`, `TestScanRealImages` |
| `internal/tune/xdf.go` | core/xdf | `hex`, `shifted`, `unshifted`, `check`, `typeFlags`, `stride`, `number`, `equation`, `units`, `xdf`, `cells`, `xdfStrides`, `XDF`, `integer`, `integerOr`, `linear`, `splitUnits`, `warn`, `category`, `format`, `strideBytes`, `axis`, `table`, `single`, `ParseXDF` |
| `internal/tune/xdf_test.go` | core/xdf regression suite | `index`, `demoDefinition`, `layout`, `TestXDFRoundTrip`, `TestXDFRefusesWhatItCannotWrite`, `TestParseForeignXDF`, `TestLinear`, `TestXDFColumnStrideAndOmissions` |
| `internal/firmware/checksum.go` | calibration ID and geometry in core/platforms/toyota, checksum rules in host | `Calibration`, `Lookup`, `Verified`, `Rule`, `SelfCheck`, `Stored`, `WordSum`, `Calculate`, `Fix` |
| `internal/firmware/checksum_balance_test.go` | host-owned checksum tests | `bundledImages`, `independentWordSum`, `zeroedAdler`, `adlerS1Wraps`, `checkOriginal`, `TestBundledImagesRoundTripByteExactly`, `TestRealImagesRoundTripByteExactly`, `TestRandomEditsBalanceTo0xAA55`, `TestNonzero0x3082IsKeptAndCounted`, `TestGearboxEditsKeepU16Zero` |
| `internal/firmware/checksum_test.go` | host-owned checksum tests | `TestChecksumReferenceVectors`, `TestPlanAndRecoveryRejectDifferentValidImage`, `TestChecksumProfilesAndFinalizers`, `TestSelfCheckTrustsConsistentUnlistedImages` |
| `internal/firmware/cuw.go` | future CUW value source | `ascii`, `IsCUW`, `ParseCUW`, `BuildCUW`, `DecodeCUWPayload`, `decodeCUWHex`, `EncodeCUWPayload` |
| `internal/firmware/image.go` | future CUW value source | `parseTargets`, `identify`, `LoadImages`, `Images`, `CID`, `SelectImage`, `ReferenceProfile`, `ProfileFrom` |
| `internal/firmware/native.go` | future CUW value source | `decodeTable`, `transformPage`, `compressPage`, `nativeRecord`, `NativeRecords`, `nativeImageRecords` |
| `internal/firmware/native_decode.go` | future CUW value source | `NativeRecordList`, `DecodeNativeImage`, `decompressPage`, `inversePage` |
## yamaflash (f6853c5, working tree)

| Source | Destination | Source symbols |
| --- | --- | --- |
| `webui/static/tune.js` | editor workspace, core values, history and families | `tuneRead`, `tuneWrite`, `tuneLimits`, `tuneCell`, `tunePlanes`, `tuneShown`, `tuneStored`, `tuneDiffers`, `tuneAxis`, `tuneFmt`, `tuneText`, `tuneUnit`, `tuneLabel`, `tuneHex`, `tuneType`, `tuneDims`, `tuneRegions`, `run`, `tuneFits`, `tuneIndex`, `tuneOpen`, `tuneSetMaps`, `tuneRenderList`, `show`, `group`, `inCat`, `tuneSelect`, `tuneRange`, `tuneHeaderButton`, `tuneRenderTable`, `tunePaint`, `tuneRect`, `tuneSelected`, `tuneSetSelection`, `tuneDraw`, `value`, `tuneEdit`, `tuneSmooth`, `tunePlaneName`, `tuneGrab`, `tuneTSV`, `tuneParseTSV`, `tunePasteData`, `tuneCopy`, `tunePaste`, `tuneRecount`, `tuneAfterEdit`, `tuneStep`, `tuneUpdateBar`, `tuneSetView`, `tuneNumber`, `tuneSetValue`, `tunePick`, `tuneSelectAll`, `at`, `tuneFinalize`, `tuneSave` |
| `webui/static/tunedefs.js` | definition form, XDF import, patch controls | `tuneDefine`, `typeOf`, `group`, `field`, `text`, `number`, `choice`, `types`, `show`, `sync`, `fill`, `format`, `read`, `num`, `whole`, `address`, `shown`, `named`, `open`, `close`, `create`, `index`, `edit`, `save`, `remove`, `failure`, `download`, `load`, `values`, `free`, `reset` |
| `webui/static/tunehex.js` | editor virtual hex view | `tuneHexView`, `render`, `paint`, `selection`, `status`, `select`, `clamp`, `reveal`, `show`, `setDraft`, `reset` |
| `webui/static/tunepatches.js` | core patches and editor controls | `esc`, `parseHex`, `eq`, `detect`, `apply`, `render`, `load` |
| `webui/static/tuneplot.js` | editor canvas plot | `tunePlot`, `heat`, `theme`, `fit`, `range`, `ticks`, `markers`, `surface`, `project`, `U`, `V`, `T`, `label`, `beside`, `nice`, `curves`, `X`, `Y`, `colour`, `draw`, `pick` |
| `webui/tune.go` | local editor open, definitions and patch controls, host-owned finalization | `tuneXDF`, `serveTune` |
| `internal/tune/builtins.go` | host-only built-ins | `BuiltinMaps` |
| `internal/tune/combined.go` | core/families | `seq`, `CombinedMaps`, `Categorize`, `combineFamily`, `slug` |
| `internal/tune/patches.go` | core/patches | `enabled`, `disabled`, `Patches`, `DetectAt`, `Detect`, `Apply`, `bytesEqual` |
| `internal/tune/patches_test.go` | core/patches regression suite | `stockImage`, `TestPatchesWellFormed`, `TestDetectApplyRoundTrip`, `TestApplyRefusesWrongImage` |
| `internal/tune/tune.go` | core scanner, model and platforms | `BundledXDF`, `BundledXDFBytes`, `Describe`, `Finalize`, `word`, `run`, `Scan`, `parse` |
| `internal/tune/xdf.go` | core/xdf | `hex`, `check`, `typeFlags`, `stride`, `number`, `equation`, `units`, `xdf`, `cells`, `xdfStrides`, `XDF`, `integer`, `integerOr`, `linear`, `splitUnits`, `warn`, `category`, `format`, `strideBytes`, `axis`, `table`, `single`, `ParseXDF` |
| `internal/tune/xdf_test.go` | core/xdf regression suite | `index`, `TestBundledXDFParses`, `TestXDFRoundTrip` |
| `internal/yamaha/yamaha.go` | host-owned sum32, image geometry in core/platforms/yamaha | `Sum32`, `FixSum32`, `VerifySum32` |

## HTTP replacements

| Host route | Local boundary |
| --- | --- |
| POST /api/tune/open | mount handle opens bytes, worker identifies platform, scans supported headers and accepts a user-supplied definition |
| POST /api/tune/finalize | retire from the editor, keep checksum correction in the flashing host |
| POST /api/tune/xdf/import and /export | XDF reader and writer |
| GET /api/tune/xdf (Yamaha) | user-supplied definition |
| GET /api/tune/patches (Yamaha) | local patch catalogue |
| GET /api/tune/xdf/builtin | host-only route |
| POST /api/tune/toggles, /apply and /revert | patch inspection and atomic application, owner-supplied CUW decoding deferred |

The reference web editor provides UX comparisons only. No code from it is included.
