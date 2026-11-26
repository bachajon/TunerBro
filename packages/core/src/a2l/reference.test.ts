// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseXdf } from "../xdf";
import { axisValue, cellOffset, dataView, formatValue, readCell } from "../values";
import { exportA2l, parseA2l } from "./index";

const folder = process.env.TUNERBRO_IMAGES;
describe.skipIf(!folder)("local XDF and A2L agreement on reference images", () => {
  const cases = [
    { dir: "tenere", image: "BRL-8591A-10_plain.bin", xdf: "tenere.xdf", offset: 0x10000, n: 120 },
    { dir: "tacoma", image: "89663-04B31.bin", xdf: "89663-04B31-04B33.xdf", offset: 0, n: 330 },
  ];
  for (const c of cases)
    it(c.dir, () => {
      const view = dataView(readFileSync(join(folder!, c.dir, c.image)));
      const before = parseXdf(readFileSync(join(folder!, c.dir, c.xdf)));
      expect(before.diagnostics).toEqual([]);
      const { text } = exportA2l(before, { addressOffset: c.offset });
      const after = parseA2l(text, { addressOffset: -c.offset });
      expect(after.diagnostics).toEqual([]);
      expect(after.items.length).toBe(c.n);
      for (let index = 0; index < before.items.length; index++) {
        const a = before.items[index],
          b = after.items[index];
        expect(b.name).toBe(a.name);
        expect(b.address).toBe(a.address);
        for (const key of ["x", "y"] as const) {
          const left = a[key],
            right = b[key];
          for (let i = 0; i < left.count; i++) {
            const original = axisValue(view, left, i),
              again = axisValue(view, right, i);
            if (!Object.is(original, again))
              throw Error(a.name + " differs at " + key + " axis index " + i);
            if (left.labelText?.[i] && left.labelText[i] !== right.labelText?.[i])
              throw Error(a.name + " lost named breakpoint " + i);
          }
        }
        for (let y = 0; y < a.y.count; y++)
          for (let x = 0; x < a.x.count; x++) {
            const at = cellOffset(a, y, x),
              bt = cellOffset(b, y, x);
            const first = readCell(view, a, at),
              second = readCell(view, b, bt);
            if (
              at !== bt ||
              !Object.is(first, second) ||
              formatValue(a.data, first) !== formatValue(b.data, second)
            )
              throw Error(a.name + " differs at row " + y + " column " + x);
          }
      }
    });
});
