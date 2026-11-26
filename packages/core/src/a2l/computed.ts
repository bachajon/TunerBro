// SPDX-License-Identifier: GPL-3.0-or-later
import type { Format } from "../model";
import { compileExpression } from "../expression";
import { cellOffset, readCell } from "../values";
import type { A2lDefinition } from "./import";

export interface ComputedCharacteristic {
  id: string;
  name: string;
  description: string;
  kind: "virtual" | "dependent";
  shape: string;
  formula: string;
  refs: string[];
  limits: [number, number];
  category?: string;
  format: Partial<Format>;
}

/** Compute in physical units. A referenced stored characteristic always reads the current image. */
export function evaluateComputed(
  pack: A2lDefinition,
  id: string,
  view: DataView,
  row = 0,
  col = 0,
  plane = 0,
  delta = 0,
): number {
  const objects = new Map(pack.computed.map((item) => [item.id, item]));
  const maps = new Map(pack.items.map((item) => [item.id, item]));
  function evaluate(key: string, stack: Set<string>): number {
    const target = objects.get(key);
    if (!target) throw Error("Unknown computed characteristic " + key);
    if (stack.has(key)) throw Error("Circular computed characteristic " + key);
    if (stack.size >= 64) throw Error("Computed characteristic dependency depth exceeds 64");
    const active = new Set(stack).add(key);
    const expression = target.formula.replace(/\bX(\d*)\b/gi, (_, suffix: string) => {
      if (!suffix && target.refs.length !== 1) throw Error("Ambiguous characteristic input X");
      const index = suffix ? Number(suffix) - 1 : 0;
      const ref = target.refs[index];
      if (!ref) throw Error("Missing characteristic input " + (index + 1));
      const item = maps.get(ref);
      const value = item
        ? readCell(
            view,
            item,
            cellOffset(
              item,
              item.y.count === 1 ? 0 : row,
              item.x.count === 1 ? 0 : col,
              (item.z?.count ?? 1) === 1 ? 0 : plane,
              delta,
            ),
          )
        : evaluate(ref, active);
      if (!Number.isFinite(value)) throw Error("Non-numeric characteristic input " + ref);
      return "(" + value + ")";
    });
    const value = compileExpression(expression).evaluate(0);
    if (!Number.isFinite(value)) throw Error("Invalid computed value for " + key);
    return value;
  }
  return evaluate(id, new Set());
}
