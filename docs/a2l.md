# ASAP2 definitions

Open an A2L with its calibration image to read stored axes, values and image-dependent record counts. The editor reads the selected file in a worker. Include files resolve relative to the including file. The worker decodes each selected sidecar using its own encoding. If the file picker supplies filenames without folders, a basename can identify one relative path. Conflicting references require the directory structure. A missing include names the required file. The reader supports ISO-8859-1 and byte-order-marked UTF-8, UTF-16 and UTF-32. Export uses UTF-8 with a byte-order mark.

## Addresses

ASAP2 addresses refer to ECU memory. An explicit `addressOffset` on import adds a signed delta to convert them into definition-space offsets. The editor’s file mapping adds a second delta to locate the bytes. Known platforms supply their image shape. An unknown platform can use a manually chosen file offset or a single `MEMORY_SEGMENT` whose size matches the entire open image. The inferred mapping includes its signed offset in `recommendedFileOffset`. Multiple matching segments require a manual choice. `matchesA2lEpk` checks the EPK bytes at every declared address using the file mapping.

An export from a region-relative definition adds `addressOffset` to every physical address, including common axes, the EPK and memory segments. Generated Yamaha application definitions start at ECU address `0x10000`. The first Mode 1, Gear 0 ETV cell is at flash address `0x1BDC64`.

## Import and exchange

| Construct | Behavior |
| --- | --- |
| `PROJECT`, `MODULE`, `MOD_COMMON`, `MOD_PAR` | The caller can select a module. Byte order and alignment inherit from the module. The pack retains segment ranges and all declared EPK addresses. |
| `VALUE`, `CURVE`, `MAP`, `VAL_BLK`, `ASCII` | The importer resolves storage and dimensions. Scalars and table cells honor byte order, bit masks, physical limits and precision. Eight-bit ASCII uses a dedicated text editor and honors declared calibration access. Explicit Unicode string encodings produce an import diagnostic. |
| `RECORD_LAYOUT` | Supports direct function values in row or column order, standard axis fields, fixed and image-dependent axis counts, alignment, and interleaved row or column keys. Decreasing index order reverses the selected dimension of both breakpoints and cell data. An alternating record can place its axis key before or after each table row or column. |
| `STD_AXIS`, `COM_AXIS`, `FIX_AXIS` | The first two read image bytes. A common axis takes its byte order and maximum count from its common record, and its conversion and physical range from the referencing descriptor. Fixed axes accept shift, distance and explicit lists. A verbal conversion supplies named breakpoints. |
| `COMPU_METHOD` | Identical, linear, rational, interpolated, discrete, verbal and formula conversions use the same native format as XDF. Rational coefficients map physical values to internal values. The reader uses the declared physical interval to choose a unique root. ASAP2 version selects the formula syntax. Physical display uses the forward formula, while editing an adjustable FORM item requires an explicit `FORMULA_INV`. The exporter serializes known inverses for native expressions. Table defaults are for display. |
| `FUNCTION`, `MEASUREMENT` | Function membership and sub-functions form category paths. Measurements retain display and memory layout and are read-only. |
| `CUBOID`, `CUBE_4`, `CUBE_5` | Dimensions 3–5 share the plane selector. The native import retains the individual higher axes and exports their original dimension count. |
| `CURVE_AXIS`, `RES_AXIS` | A normalization axis looks up the referenced curve against current image bytes. A rescaling axis interpolates the physical/virtual point pairs. Both recompute their breakpoints when source bytes change. |
| `DEPENDENT_CHARACTERISTIC`, `VIRTUAL_CHARACTERISTIC` | `evaluateComputed` evaluates the formula using the physical values of its referenced parameters. Definitions shows the current physical result under **Calculated parameter**. Virtual parameters also appear in `pack.computed`. Their placeholder addresses never enter the editable map list. Dependent targets and their stored inputs, including inputs reached through virtual formulas, are read-only while atomic recalculation is pending. Export supports scalar virtual characteristics. |
| `STATUS_STRING_REF` | Grid cells display matching status strings ahead of the numeric conversion. Numeric edits that encode a reserved status are refused. |

An A2L export describes the currently resolved layout. If an image provided a variable count, the export report records that its current dimension was written as a fixed dimension. For owner-authored XDFs, external axes use standard `AXIS_PTS` references. A row with an embedded Y key uses `ALTERNATE_WITH_Y`. A fixed-label curve with a byte stride that leaves gaps between consecutive cells exports as a set of individually addressed scalar characteristics. A standard annotation carries each scalar’s group, index and labels. Reimport restores a curve only when all scalar records agree on the count, encoding and byte spacing. Removing the annotation leaves independently usable scalar records.

For a fixed-axis table with contiguous cells and padding between rows, export emits a standard single-row MAP at each row’s start address. The `tunerbro.padded-row` annotation records the group identifier, zero-based row index, row count and table name. On import, complete groups with consistent axes, formats and byte spacing become one table. An incomplete or inconsistent group stays available as individual maps. [Padded-row example](sample-files.md#padded-rows)

Unsupported records return diagnostics. Examples include indirect pointer layouts, mixed word order, 64-bit integer storage, and difference-deposited axes with an unspecified encoding convention. Computed axes with an ambiguous physical coordinate display an unavailable value. Skipped blocks such as `IF_DATA` and `A2ML` appear in the import summary.

## Programmatic use

```ts
import { parseA2lStream, exportA2l } from '@tunerbro/core'

const pack = await parseA2lStream(decodedChunks, {
  filename: 'main.a2l',
  includes: includeTextByRelativePath,
  image: openedBytes,
  addressOffset: -0x10000,
  onProgress: updateProgress,
  cancelled: checkCancellation,
})

const { text, diagnostics } = exportA2l(pack, { addressOffset: 0x10000 })
```

`parseA2l(text, options)` handles an already-decoded string. A worker can supply decoded chunks to `parseA2lStream` to bound temporary memory during tokenization. The 50 MiB synthetic regression exercises over 25,000 distinct characteristics.

## Validation

```sh
npx vitest run packages/core/src/a2l packages/editor/src/a2l-file.test.ts
npm run convert:xdf -- input.xdf output.a2l
a2ltool --strict --check output.a2l
```

The portable tests exercise generated inputs. With local host checkouts configured, the suite also compares cell addresses, formats, physical values and axis points across their XDFs. With `TUNERBRO_IMAGES` pointing to the local validation directory, the same checks run against actual image bytes. The parser tests exercise includes and incremental reads at single-character boundaries, mask-preserving writes, endian and alignment rules, named values, status strings, higher dimensions and derived axes.

Conversions of the 15 local reference definitions previously passed independent strict parsing and consistency checks using a2ltool 3.4.2. In the separate rescaling fixture, its consistency checker requires an `AXIS_PTS_X` field even when the referenced layout uses `AXIS_RESCALE_X`. The fixture follows the latter layout and has numerical assertions for its interpolated points. [a2ltool](https://github.com/DanielT/a2ltool) · [ASAM MCD-2 MC keyword reference](https://www.asam.net/standards/detail/mcd-2-mc/wiki/)

ASAP2 1.60 changed the formula operator `^` from exponentiation to bitwise XOR. The importer selects the newer convention from `ASAP2_VERSION` and applies the legacy interpretation when a file omits its version. For a modern file, `log` is the natural logarithm and `log10` is base 10. The writer emits modern `pow` for exponentiation. Unsupported expressions retain their diagnostic and display the stored number. [ASAM release notes on formula compatibility](https://www.asam.net/fileadmin/Standards/MCD-2_MC/ASAM_MCD-2_MC_what_is_new_in_V16.pdf)

The descending-index tests use a hand-addressed curve. A second reader independently flips the corresponding data dimension as well as the axis. [asamint calibration reader](https://github.com/christoph2/asamint/blob/1160b136250f28bd38e98c7baca1506bc17a551a/asamint/calibration/api.py#L1916-L1920)


A difference-deposited axis requires an explicit convention. ASAM's glossary diagram starts with the first point and adds successive deltas. Its `DEPOSIT` description gives a reference of 256 for a byte or 65,536 for a word. A published Motronic example starts at 256, subtracts the last byte, then subtracts preceding bytes moving toward the first point. The same bytes can therefore describe different axes. Supply `differenceConvention: "first-plus-deltas"` or `"maximum-minus-deltas"` when the ECU's convention is known. The importer accepts unsigned 8-, 16- and 32-bit points, preserves the selection in a standard annotation on exchange, and skips unqualified axes with a diagnostic. Moving a breakpoint updates the adjacent stored delta in one undoable edit. [ASAP2 specification, §5.3.19 and glossary](https://nyet.org/cars/info/ASAP2.pdf) · [Motronic 4.3 worked example, appendix I](https://www.villacarlota.net/volvo/motronicsuite/Volvo%20Motronic%204.3.pdf)
