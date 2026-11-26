# XDF to ASAP2 conversion

The BinUnlock XDF to A2L WinOLS Converter documents the requested direction. It builds an intermediate model from an XDF and its source BIN, validates it, then emits A2L for WinOLS. Its documentation shows explicit fixed-axis lists. Its download requires sign-in. The published description establishes the workflow. Compatibility with our definitions needs separate tests. [Publisher’s converter description](https://binunlock.com/r/xdf-to-a2l-winols-converter-tunerpro-map-conversion-tool.822/)

The format matrix for xdfkit lists XDF reading and writing, and A2L reading only. bri3d’s a2l2xdf reads A2L and writes XDF, and documents testing on a subset using referenced axes. Both are references for understanding interchange. Neither supplies the requested writer. [xdfkit format matrix](https://github.com/nyetlabs/xdfkit#formats) · [a2l2xdf](https://github.com/bri3d/a2l2xdf)

EVC documents a WinOLS plug-in for importing A2L definitions. DanielT’s a2ltool provides an independent parser and consistency checker with a strict mode. A strict check exercises grammar and cross-references. Address, stride and physical-value comparisons on the same image cover a different failure mode. [EVC ASAP2 import](https://www.evc.de/en/product/ols/damos.asp) · [a2ltool](https://github.com/DanielT/a2ltool)

## Acceptance criteria for the bundled conversions

Convert the owner-authored XDFs from the public pack directory. Preserve the original XDFs. Run conversion locally from definitions alone and verify every axis and every value address. Exercise signed values, floats, byte order, conversion equations and fixed breakpoint lists. Normalize Yamaha’s application-relative XDF addresses to flash addresses in A2L. When a layout requires a representation change, record the affected item and the representation used. A round trip through the project’s own reader and an independent parser check answer different questions and both belong in validation.
