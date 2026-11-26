# Platform recognition and address mapping

The editor identifies calibration images to select definitions and translate addresses. A BIN can still be opened and edited when its platform is unknown. Downloading a BIN returns the opened image plus the user's edits, preserving every byte outside the edits.

## Yamaha Denso RH850

The full image is 2 MiB. A plain application BIN holds the last `0x1F0000` bytes of the full image. Both contain the little-endian start and end address markers `0x10000` and `0x1FFEF7` at memory address `0x1FFEF0`. Matching these markers establishes the geometry. The Ténéré definition additionally requires the adjacent calibration and model identifiers at memory address `0x1FFD08` and the definition’s layout checks.

| Image shape | Memory address of file byte 0 | Offset added to an address in the bundled XDF |
| --- | ---: | ---: |
| Full | 0 | 0x10000 |
| Plain application | 0x10000 | 0 |

For example, the first throttle-response table at XDF offset `0x1ADC64` is at memory address `0x1BDC64`. Its file offset is `0x1ADC64` in a plain BIN and `0x1BDC64` in a full image. For an A2L memory address, subtract the memory address of file byte zero to find the corresponding file offset.

## Toyota Denso Gen-2

The reference 2019 Tacoma 3.5 L Gen-2 ECM is also identified as RH850 in YotaFlash. Its calibration tables use a different layout from the Yamaha tables. The Toyota scanner reads Toyota record headers. The Yamaha platform selects a matching definition for known software. [Map-discovery research](rh850-map-discovery.md)

The module’s 17-byte, space-padded calibration field begins at `0x100C`. The platform recognizes 13 engine and five gearbox calibrations by their exact ID and size. An unlisted calibration with a valid module ID and size provides structural context for scanning. The registry requires the correct calibration and checks the structure of the selected definition against the opened bytes.

| Module | ID prefix | Image size | Address of file byte 0 |
| --- | --- | --- | ---: |
| Engine | 89663- | 0x180000 or 0x200000 | 0 |
| Gearbox | 89665- | 0x140000 | 0 |

## Verification

The platform tests cover both Yamaha layouts, missing and mismatched identity markers, Toyota module families, all 18 registered Toyota calibrations, and unknown inputs. With `TUNERBRO_IMAGES` set to the local reference folder, the tests check original calibration identities and convert the Yamaha plain BIN to full geometry in memory. The family-copy parity test independently verifies each byte of both layouts after editing, undo and redo.
