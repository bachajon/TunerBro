# Sample files for testing the editor

These two projects publish synthetic BINs alongside the definitions and source code that describe their contents. Download both files from the pinned revision in each row. Open the BIN in TunerBro, choose **Definitions**, enter the indicated **Definition-to-file offset**, then choose **Load XDF, A2L or JSON**.

| Project | Files | Offset | Contents |
| --- | --- | --- | --- |
| [ECU Studio AI](https://github.com/PCTestAdmin/ECU-Studio-AI/tree/c27796ccf15b88236094fbfef60b2038eee20bc0/examples/demo) | `demo_multi_map.bin` and `demo_multi_map.a2l` | `-0x800000` | 36 KiB. Eleven maps, two curves and one scalar. |
| [MapForge](https://github.com/mapforger/mapforge/tree/2e819a9c1249bf5a6b96a5d3b3bac56f3f5c48b9/sample_data) | `test_ecu.bin` and `test_ecu.xdf` | Leave blank | 64 KiB. Eight maps and six constants. |

## Reproduce the edit checks

1. In **BOOST_REQUEST** in the ECU Studio AI file, select the third data row and fourth data column. The cell shows 42. Set it to 43. The A2L places this word at ECU address `0x801046`. Its low byte at file offset `0x1047` changes from `2A` to `2B`. [Publisher’s data layout](https://github.com/PCTestAdmin/ECU-Studio-AI/blob/c27796ccf15b88236094fbfef60b2038eee20bc0/src/ecu_studio/core/extended_demo.py)
2. In **Main Injection Quantity** in the MapForge file, set the first cell from 40 to 41. The XDF stores each unit as two counts in a big-endian word. File offset `0x1001` changes from `50` to `52`. The checksum field at `0xFF00` keeps its original bytes. [Publisher’s data layout](https://github.com/mapforger/mapforge/blob/2e819a9c1249bf5a6b96a5d3b3bac56f3f5c48b9/sample_data/generate_test_files.py)
3. For each edit, choose **Undo**, **Redo**, **Save image**, then **Download BIN**. Compare the entire download against the original, then reopen it with the same definition and offset.

In Chromium, Firefox and WebKit, the editor showed the expected breakpoints and all 4,071 displayed cell values across the two pairs. Each export matched the expected BIN byte for byte, and the edited value was present after reopening.

The upstream ECU Studio A2L uses explicit fixed breakpoints. Its RPM and LOAD measurement references have no declarations, and its declared limits for IGNITION_ADVANCE and NOX_MODEL exceed their storage ranges. These account for 26 findings from a2ltool 3.4.2. Use the sample to test address mapping and stored values. The MapForge XDF converts to an A2L with all 14 items and passes the same tool’s strict consistency check.

## Padded rows

The ECU Studio AI demo directory also contains `xdf_stride_demo.bin` and `xdf_stride_demo.xdf`. The second row starts at `0x14`, immediately after a padding byte at `0x13`. Setting the first cell of that row from 4 to 9 changes only `0x14`, from `08` to `12`. The padding stays `FE`. The converted A2L describes each row as an individually addressed standard map. TunerBro reads the documented grouping annotation to show the complete table. [Source files](https://github.com/PCTestAdmin/ECU-Studio-AI/tree/c27796ccf15b88236094fbfef60b2038eee20bc0/examples/demo)
