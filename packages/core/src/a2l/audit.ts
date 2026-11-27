// SPDX-License-Identifier: AGPL-3.0-or-later
import type { A2lNode } from './reader'

type Rules = Readonly<Record<string, number>>
const alignments: Rules = {
  ALIGNMENT_BYTE: 1,
  ALIGNMENT_WORD: 1,
  ALIGNMENT_LONG: 1,
  ALIGNMENT_FLOAT32_IEEE: 1,
  ALIGNMENT_INT64: 1,
  ALIGNMENT_FLOAT64_IEEE: 1,
}
const display = { FORMAT: 1, BYTE_ORDER: 1, PHYS_UNIT: 1 }
const commonItem = {
  ...display,
  DISPLAY_IDENTIFIER: 1,
  ENCODING: 1,
  BIT_MASK: 1,
  MATRIX_DIM: -1,
  NUMBER: 1,
  LIMITS: 2,
  EXTENDED_LIMITS: 2,
  READ_ONLY: 0,
  CALIBRATION_ACCESS: 1,
  ECU_ADDRESS_EXTENSION: 1,
  ADDRESS_TYPE: 1,
}

const rules: Record<string, [number, Rules]> = {
  FILE: [0, { ASAP2_VERSION: 2 }],
  PROJECT: [2, {}],
  MODULE: [2, {}],
  MOD_COMMON: [1, { ...alignments, BYTE_ORDER: 1, DEPOSIT: 1 }],
  MOD_PAR: [1, { EPK: 1, ADDR_EPK: 1 }],
  MEMORY_SEGMENT: [12, {}],
  FUNCTION: [2, {}],
  CHARACTERISTIC: [9, commonItem],
  MEASUREMENT: [8, { ...commonItem, ECU_ADDRESS: 1, LAYOUT: 1, ARRAY_SIZE: 1 }],
  AXIS_DESCR: [
    6,
    {
      ...display,
      READ_ONLY: 0,
      DEPOSIT: 1,
      AXIS_PTS_REF: 1,
      CURVE_AXIS_REF: 1,
      FIX_AXIS_PAR: 3,
      FIX_AXIS_PAR_DIST: 3,
    },
  ],
  AXIS_PTS: [10, { ...display, DEPOSIT: 1, READ_ONLY: 0, CALIBRATION_ACCESS: 1 }],
  COMPU_METHOD: [5, { COEFFS: 6, COEFFS_LINEAR: 2, COMPU_TAB_REF: 1, STATUS_STRING_REF: 1 }],
  FORMULA: [1, { FORMULA_INV: 1 }],
  ANNOTATION: [0, { ANNOTATION_LABEL: 1, ANNOTATION_ORIGIN: 1 }],
}

function visitFields(node: A2lNode, start: number, allowed: Rules, notes: string[]) {
  if (start >= node.args.length) return
  const optional = new Map<string, number | number[]>()
  node.optional = optional
  for (let i = start; i < node.args.length; ) {
    const position = i
    const key = node.args[i++]
    if (Object.hasOwn(allowed, key)) {
      const previous = optional.get(key)
      if (previous !== undefined && node.kind === 'MOD_PAR' && key === 'ADDR_EPK') {
        if (Array.isArray(previous)) previous.push(position)
        else optional.set(key, [previous, position])
      } else if (previous !== undefined) {
        optional.set(key, -1)
        notes.push(node.kind + ' ' + (node.args[0] ?? '') + ': duplicate field ' + key)
      } else optional.set(key, position)
      if (allowed[key] >= 0) i += allowed[key]
      else while (i < node.args.length && /^[0-9]+$/.test(node.args[i])) i++
    } else {
      notes.push(node.kind + ' ' + (node.args[0] ?? '') + ': skipped field ' + key)
      // A keyword's parameters may include names, numbers and prose.
      while (i < node.args.length && !/^[A-Z][A-Z_0-9]*$/.test(node.args[i])) i++
    }
  }
}

export function auditFields(node: A2lNode, notes: string[]) {
  const schema = rules[node.kind]
  if (schema) visitFields(node, schema[0], schema[1], notes)
  if (node.kind === 'COMPU_TAB' || node.kind === 'COMPU_VTAB' || node.kind === 'COMPU_VTAB_RANGE') {
    const range = node.kind === 'COMPU_VTAB_RANGE'
    const n = Number(node.args[range ? 2 : 3])
    if (Number.isSafeInteger(n) && n >= 0)
      visitFields(
        node,
        (range ? 3 : 4) + n * (range ? 3 : 2),
        { DEFAULT_VALUE: 1, DEFAULT_VALUE_NUMERIC: 1 },
        notes,
      )
  }
  if (
    node.kind === 'ANNOTATION' &&
    ![
      'tunerbro.item',
      'tunerbro.strided-curve',
      'tunerbro.padded-row',
      'tunerbro.axis',
      'tunerbro.difference',
    ].some((k) => node.args.includes(k))
  ) {
    notes.push(
      'Skipped external ANNOTATION ' + (node.args[node.args.indexOf('ANNOTATION_LABEL') + 1] ?? ''),
    )
  }
  for (const child of node.children) auditFields(child, notes)
}
