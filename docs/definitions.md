# Working with definitions

A definition describes where an image stores calibration values and how to interpret them. Open a BIN, then choose **Definitions** to import an XDF, an A2L with its include files, or a native JSON definition. The editor checks that every retained item fits in the open image before installing the definition. A structural scan can contribute additional Toyota maps outside the imported definition's coverage.

Definition edits change the map layout or labels. Export the definition to keep those changes. Saving a BIN saves the image bytes.

## Addresses and storage

Item offsets live in definition space. The active mapping adds a byte displacement to reach the open file. For a stored table whose axes use increasing physical addresses, the byte address of an element is

```text
file offset = data.offset + mapping
            + plane × data.planeStride
            + row × data.rowStride
            + column × data.colStride
```

For an A2L axis with decreasing physical storage, the editor reverses the logical index before applying the stride.

The hex view and definition form show **file offsets**. To define a table, select a range in Hex, choose **Map selection**, set its dimensions, storage type and byte order, then specify how its axes are stored. **Open map** on an owned byte returns to the table. Fixed labels belong to the definition. Stored breakpoints belong to the image.

| Input | Mapping |
| --- | --- |
| XDF | Import applies the header's signed `BASEOFFSET` adjustment to embedded addresses once. The legacy `baseoffset` field is also recognized. Export retains the adjustment. |
| A2L | Addresses refer to ECU memory. The importer uses the detected platform's flash base or an explicit mapping. For a manual import on an unidentified image, a single matching memory segment can identify the file region. |
| Native JSON | Numeric offsets use the definition space in which the pack was authored. The editor applies the selected file mapping when reading or writing a value. |

The **Definition-to-file offset** accepts signed decimal or hexadecimal byte displacements. For the independent ECU Studio sample, enter `-0x800000` to map ECU address `0x801000` to file offset `0x1000`. [Sample files](sample-files.md)

For instance, the bundled Ténéré definition's offset zero corresponds to flash address `0x10000`. Its file displacement is zero for an application-region BIN and `0x10000` for a full dump. The same element at definition offset `0x100` lands at file offsets `0x100` and `0x10100` respectively. [Platform addressing](platforms.md)

## XDF

The importer handles tables, constants and bit flags with 8-, 16- or 32-bit integer storage and 32-bit floats. Row-major and column-major layouts can include padding between elements or between runs. An axis can point into the file or carry fixed numeric and text labels. The reader accepts storage widths in bits (`mmedelementsizebits`) or bytes (`mmedelementsize`). A checksum declaration produces an import notice and is omitted from definition exports. The reader accepts UTF-8 and falls back to Latin-1 for legacy files. XML document type declarations are refused.

The host generators use two byte-order conventions. The Toyota convention assigns little-endian storage to type flag `0x02`. The original Ténéré generator and YamaFlash exports assign big-endian storage to this flag. The registry selects the appropriate dialect for each asset. A manual import recognizes the original Ténéré generator comment or the YamaFlash author. A tool importing a derivative that lost its provenance can pass `{ dialect: 'yamaflash' }` to `parseXdf`. The writer emits one standard dialect with the resolved byte order recorded for each stored element.

Linear formulas use the host editors' slope and offset convention, including their rounding at display ties. A safe expression evaluator handles supported nonlinear formulas. A formula with a known inverse can be edited in display units. A formula without a unique inverse stays read-only. For an unknown XDF equation, the editor labels the stored reading **raw**, preserves the expression on XDF export and names the issue in the import diagnostics.

A native item with planes exports as a separate XDF table for each plane. Some native constructs, including descending, derived or difference-encoded A2L axes, named lookup conversions, explicit inverse formulas and masked numeric fields, exceed the writer's XDF vocabulary. The export reports these incompatibilities. Native JSON retains the model directly.

## Built-in packs

The registry contains fourteen Toyota XDFs for eighteen calibration IDs and one Ténéré XDF. Each matched pack is a separate, locally served asset. The source XDFs are shipped byte-for-byte with their provenance. [Definition asset inventory](../packages/core/packs/README.md)

For Toyota, the calibration ID picks the candidate pack. The image must have the declared region size and every item must fit. Each eligible 16-bit stored X axis must have its Denso dimension header in the expected location. Curves carry their point count four bytes before X. Tables carry the X and Y counts in one of the recognized two-, three- or four-word header layouts. A candidate with no checkable header, or with any mismatching header, is refused. A manual XDF import can still report a structural mismatch and let the user inspect in-range items.

For Yamaha, the application footer and calibration marker identify the supported build. Both file shapes receive the correct displacement. The open XDF supplies 119 tables and one constant. The built-in pack adds two cooling-fan threshold values expressed in raw sensor counts and assigns categories to the mapped families.

## Native JSON

A version 1 pack contains a name and a list of items with unique IDs. Each item records its kind, origin, name, axes and value storage. A format records width, signedness, floating-point encoding, byte order, units and conversion. Optional metadata carries category, description, limits, bit mask and read-only reason. Stable item IDs preserve references inside the pack. [JSON Schema](../packages/core/schema/definition-v1.schema.json) · [TypeScript model](../packages/core/src/model.ts)

## Compare two images

Under **Constants**, select a scalar’s value to edit it. Enter applies and Escape cancels. **Diffs** lists edits across maps and constants against the opened BIN. Filter by map or parameter name and select a location to return to its cell.

Choose **Compare**, load the second BIN, and optionally load its own definition. A separate definition allows the two images to differ in file size, table address, storage width, byte order or scale. The **Diffs** view matches item names exactly and compares values in display units. It identifies duplicate names, missing items, incompatible units and nonmatching dimensions. For matching names with different dimensions it compares the shared cells.

The **Opened image** view shows edits against the bytes originally opened. Byte ranges include unmapped bytes. Map entries distinguish values from axis breakpoints. Select a location to jump to its row, column and plane. A worker builds the comparison index and the list pages through differences, including large runs.

## Convert XDF to A2L

From the repository root, after `npm ci`, convert a single file with

```sh
npm run convert:xdf -- input.xdf output.a2l
```

The converter chooses the application-to-flash offset for the identified Ténéré dialect and region size. Other XDFs default to zero. If the source uses another address base, pass the displacement in bytes explicitly.

```sh
npm run convert:xdf -- input.xdf output.a2l --address-offset 0x10000
npm run convert:packs
```

The second command regenerates the A2L files for all shipped XDF assets in `packages/core/packs/a2l/`. The converter reads definitions only. Before replacing an output it reimports the generated A2L and checks item counts, identities, data addresses, geometry, formats, units and representative conversion results. Review any export diagnostics for constructs that required a different representation. [A2L import and export](a2l.md) · [Converter research and independent checks](converter-research.md)
