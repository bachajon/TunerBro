# Platform detection and checksums

A platform identifies the opened byte array, explains its address mapping, verifies the current image, and can produce a corrected copy for export. All checksum regions are expressed in file offsets. The editor keeps an independent copy of the bytes as opened. A file whose platform cannot be identified remains available for raw editing.

## Yamaha Denso RH850

The full flash image is 2 MiB. The plain application BIN contains the final `0x1F0000` bytes of that image. Both must carry the expected little-endian start and end addresses in the checksum footer. A matching model and calibration marker identify the bundled Ténéré definition. A footer with different markers identifies the geometry only.

| File shape | Memory address of file byte 0 | Add to an address in the bundled XDF |
| --- | ---: | ---: |
| Full | 0 | 0x10000 |
| Plain application | 0x10000 | 0 |

A2L memory addresses map to file offsets by subtracting the memory address of file byte zero. The model's XDF uses addresses relative to the beginning of the application. Display both the file and memory addresses when explaining a selection.

The unsigned 32-bit little-endian sum of aligned words in the flash-address interval `[0x10000, 0x1FFEFC)` must equal `0x5AA5A55A`, modulo 2³². The 4-byte compensation word at `0x1FFEF8` is inside that interval. Correcting the sum writes only that word. A full dump retains its boot prefix and a plain BIN retains its original size.

## Toyota Denso Gen-2

The 17-byte calibration field at `0x100C` is space-padded. The known profiles pair 13 engine and five gearbox IDs with their exact image sizes. Other IDs with the module prefix and size below can use the self-check path.

| Module | Calibration prefix | Image bytes | Word at 0x3080 |
| --- | --- | --- | --- |
| Engine | 89663- | 0x180000 or 0x200000 | Balances the sum of little-endian u16 words to 0xAA55 |
| Gearbox | 89665- | 0x140000 | Zero |

The u32 at `0x3084` contains the Adler-32 of the entire image with bytes `[0x3080, 0x3088)` treated as zero. The engine balance word calculation includes the new Adler value and the existing u16 at `0x3082`. Both stored fields use little-endian order.

A verified profile can correct stale checksums. On an unlisted calibration, the original must have matching size and calibration, valid stored checksums and zero in the uncharacterized field at `0x3082`. The edited image must preserve that field. A failed check returns its reason and prevents finalized export. The verified-calibration path preserves the current value of that field while balancing the engine word sum, matching the host implementation.

Flash export also requires Toyota's 36-byte metadata block at `0x1000` to equal the image's last 36 bytes, and checks the module ID syntax. Use `finalizeImage` for editor saves and embed actions. It calls the checksum correction, enforces the offline format checks, and verifies the result. Use the low-level `checksum.fix` for parity with the standalone Go checksum CLI.

## Verification

`npm test` covers synthetic vectors from both Go CLIs, both Yamaha image shapes, all verified Toyota profiles, unlisted engine and gearbox reference paths, and rejection cases. [Vector format and regeneration](../fixtures/checksum/README.md).

Set `TUNERBRO_IMAGES` to the local reference folder to run byte-for-byte reproduction, single-edit repair, and plain/full Yamaha equivalence tests. For an independent comparison against both local Go Tune endpoints, also set `TUNERBRO_YOTAFLASH` and `TUNERBRO_YAMAFLASH` to the respective checkouts. These tests launch each CLI on a temporary loopback port, compare output in memory and close it after the check.
