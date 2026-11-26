# Automatic map discovery in Denso RH850 calibrations

TunerBro has two reference vehicles in this investigation. YotaFlash identifies the 2019 Tacoma 3.5 L ECM as Denso Gen-2 RH850. AutoTuner lists the Yamaha XT700 Ténéré under Denso RH850 R7F701201. The stock BINs have different table layouts. The sources reviewed in November 2026 yielded several working discovery techniques, but no independently validated tool that locates **and names** maps on an unfamiliar BIN from both platforms. [TunerBro reference platforms](platforms.md) · [AutoTuner Yamaha compatibility](https://us.autotuner.com/pages/ecu/denso-rh850-r7f701201)

## Available software

| Software | What the evidence establishes |
| --- | --- |
| Woolich Racing Tuned | Its stock definitions explicitly list the Yamaha `BRL-8591A-10` and expose throttle, fuel and ignition maps. This establishes coverage for our Yamaha calibration. The product page describes a definition keyed to supported ECUs. [Stock definitions](https://www.woolichracing.com/products/yamaha/xt700-tnr/2026/1864/2025-2026-yamaha-xt700-tnr-stock-bin-file-definitions.aspx) |
| Map Decoder | The vendor advertises automatic table location across Toyota Denso Gen2 software versions. Its public Gen2 page identifies three diesel emissions operations and six stored modifications. It gives no gasoline 2GR-FKS or Ténéré map-discovery benchmark. [Vendor coverage](https://mapdecoder.com/ecu/denso/gen2/) |
| WinOLS | Background statistical search proposes map locations. A separate map database can assign names and scaling when user-defined rules match. Sections 7.22 and 11.6 describe these mechanisms. EVC gives no measured success rate for these two BINs there. [WinOLS manual](https://www.evc.de/ftp/winols/WinOLS%20HelpEn.pdf) |
| DensoToXDF | Finds a sequence of binary descriptors and extracts dimensions, addresses and element formats, with generic names. Its authors document SuperH/M32R targets. We ran its automatic search locally on both stock BINs. [Tested source revision](https://github.com/tientuk3/DensoToXDF/blob/15fdf85a8c1042c928a9e65ab5a68e354887226a/src/xdfgenerator.py) |
| Denso ECU Toolkit | Starts from references to common interpolation functions and recovers the tables their callers use. Its author reports 398 surfaces and 327 curves on a reference SH705x image. This is a documented extraction method with an explicit processor and test image. Porting it requires identifying how each target firmware supplies tables and axes. [Author’s results](https://github.com/PabloSoage/Denso-ECU-Toolkit/blob/main/Readme.md) |
| ECU Studio AI | The v1.20.1 support matrix reports Denso results for three Subaru 5EAT SH-2 binaries against partial RomRaider references. It lists neither reference vehicle in this investigation. [Support matrix](https://github.com/PCTestAdmin/ECU-Studio-AI/blob/v1.20.1/docs/ECU_SUPPORT.md) |

## Read-only tests on our two stock images

| Experiment | Tacoma 89663-04B31 | Ténéré BRL-8591A-10 |
| --- | --- | --- |
| DensoToXDF, automatic offset | No descriptor table found | No descriptor table found |
| TunerBro’s Toyota header scanner, calibration ID withheld | 311 candidates. Four had the exact data offset and dimensions of a table in the supplied XDF. | Zero candidates in the Toyota search window. The known response family is outside that window. |
| Shipped XDF as a reference | 307 tables, including curves, and 23 constants | 119 tables, including curves, and one scalar |

The upstream DensoToXDF program also recovered all five descriptors from a synthetic positive control in its documented format. The Toyota scanner looks for a narrower set of records than the XDF covers, and the XDF describes a subset of the image. Consequently 311 is a candidate count, and the four exact matches do not establish scanner precision. These are two individual builds. [Toyota scanner](../packages/core/src/scanner.ts)

**The Yamaha experiment shows why table boundaries matter.** We scanned every 16-bit-aligned offset in the plain BIN, using the known 30 × 30 geometry and little-endian storage but withholding the known addresses. The rule required each row to start at zero, end above zero, and never decrease. It returned 518 candidate starts. Nineteen were exact starts among the 28 defined throttle maps. The other 499 fell **inside** those maps. Nine genuine starts failed the rule. A rising surface located the right region while frequently starting a table one or more rows late.

Even an exact byte match can be ambiguous. Searching the whole BIN for the complete Mode 1 / Gear 0 surface returned two known starts and no extra positions. Repeating with Mode 3 / Gear 0 returned 14 known starts and 377 other positions. Repeated rows allow a complete window to match across boundaries. Neither experiment determines the units or gear assignment from the bytes.

**Implication for TunerBro.** The Tacoma has enough record structure to propose location and dimensions from headers. For another Yamaha software revision, start with a confirmed table and check the spacing of its siblings, axis references and the lookup code that consumes them. Keep map location, table boundary, function name and unit as separate claims. Test any proposed detector on a second revision held out during development, grading exact starts and dimensions separately from names and scaling. Current results support exploratory candidates on the tested images. Automatic identification on an unseen Yamaha revision remains unverified.

To reproduce the TunerBro and Yamaha shape experiments locally, provide both stock BIN/XDF pairs in this order. The script only reads its inputs and prints aggregate counts.

```sh
npx tsx scripts/research-denso.ts TACOMA.bin TACOMA.xdf TENERE.bin TENERE.xdf
```
