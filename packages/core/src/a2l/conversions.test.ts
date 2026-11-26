// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import {
  formatCellValue,
  formatValue,
  parseDisplayInput,
  rawForCell,
  readOnlyReason,
  shown,
} from "../values";
import { exportA2l, parseA2l } from "./index";

const source = `/begin PROJECT P "" /begin MODULE M ""
 /begin RECORD_LAYOUT R FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT
 /begin COMPU_TAB NumberTable "" TAB_NOINTP 2 1 10 3 20 DEFAULT_VALUE_NUMERIC -1 /end COMPU_TAB
 /begin COMPU_METHOD Numeric "" TAB_NOINTP "%.0" "" COMPU_TAB_REF NumberTable /end COMPU_METHOD
 /begin COMPU_TAB StringTable "" TAB_INTP 2 1 10 3 20 DEFAULT_VALUE "outside" /end COMPU_TAB
 /begin COMPU_METHOD Textual "" TAB_INTP "%.0" "" COMPU_TAB_REF StringTable /end COMPU_METHOD
 /begin COMPU_VTAB_RANGE Labels "" 2 1 3 "First" 5 7 "Last" DEFAULT_VALUE "unused" /end COMPU_VTAB_RANGE
 /begin COMPU_METHOD Named "" TAB_VERB "%.0" "" COMPU_TAB_REF Labels /end COMPU_METHOD
 /begin COMPU_VTAB StatusCodes "" TAB_VERB 1 255 "Offline" /end COMPU_VTAB
 /begin COMPU_METHOD Sensor "" LINEAR "%.1" "V" COEFFS_LINEAR 0.1 0 STATUS_STRING_REF StatusCodes /end COMPU_METHOD
 /begin COMPU_METHOD Square "" FORM "%.0" "" /begin FORMULA "X1 ^ 2" FORMULA_INV "sqrt(X1)" /end FORMULA /end COMPU_METHOD
 /begin COMPU_METHOD Ambiguous "" RAT_FUNC "%.0" "" COEFFS 1 0 0 0 0 1 /end COMPU_METHOD
 ${["Numeric", "Textual", "Named", "Sensor", "Square", "Ambiguous"].map((method, i) => `/begin CHARACTERISTIC Value${i} "" VALUE ${i} R 0 ${method} -100 100 /end CHARACTERISTIC`).join("\n")}
 /end MODULE /end PROJECT`;

it("honors fallback display values, explicit inverse formulas and status strings", () => {
  const pack = parseA2l(source);
  expect(pack.diagnostics).toEqual([
    "Value5 is read-only: Rational conversion has no unique inverse in the physical range",
  ]);
  const [a, b, c, d, e, f] = pack.items;
  expect(shown(a.data, 2)).toBe(-1);
  expect(() => rawForCell(a, -1, 1)).toThrow(/defined table value/);
  expect(formatValue(b.data, shown(b.data, 248))).toBe("outside");
  expect(shown(b.data, 2)).toBe(15);
  expect(formatValue(c.data, 255)).toBe("unused");
  expect(rawForCell(c, parseDisplayInput(c.data, "Last"), 0)).toBe(5);
  expect(() => rawForCell(c, 4, 0)).toThrow(/defined verbal/);
  const v = new DataView(Uint8Array.of(255).buffer);
  expect(formatCellValue(v, d, 0)).toBe("Offline");
  expect(() => rawForCell(d, 25.5, 0)).toThrow(/named status/);
  expect(rawForCell(e, 16, 0)).toBe(4);
  expect(readOnlyReason(f)).toMatch(/unique inverse/);
  const back = parseA2l(exportA2l(pack).text);
  expect(back.items[4].data.inverseMath).toBe("sqrt(X)");
  expect(formatCellValue(v, back.items[3], 0)).toBe("Offline");
  expect(back.items[0].data.conversion).toEqual(a.data.conversion);
  expect(back.items[1].data.conversion).toEqual(b.data.conversion);
  expect(back.items[2].data.conversion).toEqual(c.data.conversion);
});
