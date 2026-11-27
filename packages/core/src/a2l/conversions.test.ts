// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import {
  axisValue,
  axisValueEdits,
  dataView,
  formatCellValue,
  formatValue,
  parseDisplayInput,
  rawForCell,
  readOnlyReason,
  shown,
} from '../values'
import { exportA2l, parseA2l } from './index'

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
 ${['Numeric', 'Textual', 'Named', 'Sensor', 'Square', 'Ambiguous'].map((method, i) => `/begin CHARACTERISTIC Value${i} "" VALUE ${i} R 0 ${method} -100 100 /end CHARACTERISTIC`).join('\n')}
 /end MODULE /end PROJECT`

it('honors fallback display values, explicit inverse formulas and status strings', () => {
  const pack = parseA2l(source)
  expect(pack.diagnostics).toEqual([
    'Value5 is read-only: Rational conversion has no unique inverse in the physical range',
  ])
  const [a, b, c, d, e, f] = pack.items
  expect(shown(a.data, 2)).toBe(-1)
  expect(() => rawForCell(a, -1, 1)).toThrow(/defined table value/)
  expect(formatValue(b.data, shown(b.data, 248))).toBe('outside')
  expect(shown(b.data, 2)).toBe(15)
  expect(formatValue(c.data, 255)).toBe('unused')
  expect(rawForCell(c, parseDisplayInput(c.data, 'Last'), 0)).toBe(5)
  expect(() => rawForCell(c, 4, 0)).toThrow(/defined verbal/)
  const v = new DataView(Uint8Array.of(255).buffer)
  expect(formatCellValue(v, d, 0)).toBe('Offline')
  expect(() => rawForCell(d, 25.5, 0)).toThrow(/named status/)
  expect(rawForCell(e, 16, 0)).toBe(4)
  expect(readOnlyReason(f)).toMatch(/unique inverse/)
  const back = parseA2l(exportA2l(pack).text)
  expect(back.items[4].data.inverseMath).toBe('sqrt(X)')
  expect(formatCellValue(v, back.items[3], 0)).toBe('Offline')
  expect(back.items[0].data.conversion).toEqual(a.data.conversion)
  expect(back.items[1].data.conversion).toEqual(b.data.conversion)
  expect(back.items[2].data.conversion).toEqual(c.data.conversion)
})

it('requires explicit FORMULA_INV on adjustable A2L values even if the expression is affine', () => {
  const text = source.replace('"X1 ^ 2" FORMULA_INV "sqrt(X1)"', '"X1 + 5"')
  const pack = parseA2l(text)
  const item = pack.items.find((m) => m.id === 'Value4')!
  expect(shown(item.data, 7)).toBe(12)
  expect(() => rawForCell(item, 12, 7)).toThrow(/FORMULA_INV/)
  expect(pack.diagnostics.join(' ')).toMatch(/FORMULA_INV/)
})

it('honors versioned power/XOR and logarithms when exchanging formulas', () => {
  function definition(version: string, forward: string, inverse: string) {
    return `${version}
/begin PROJECT P "" /begin MODULE M ""
/begin RECORD_LAYOUT R FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT
/begin COMPU_METHOD F "" FORM "%.2" "" /begin FORMULA "${forward}" FORMULA_INV "${inverse}" /end FORMULA /end COMPU_METHOD
/begin CHARACTERISTIC V "" VALUE 0 R 0 F 0 255 /end CHARACTERISTIC /end MODULE /end PROJECT`
  }
  const modern = parseA2l(definition('ASAP2_VERSION 1 71', 'X1 ^ 3', 'X1 ^ 3'))
  expect(shown(modern.items[0].data, 5)).toBe(6)
  expect(rawForCell(modern.items[0], 6, 0)).toBe(5)
  const again = parseA2l(exportA2l(modern).text)
  expect(shown(again.items[0].data, 5)).toBe(6)
  for (const header of ['', 'ASAP2_VERSION 1 51']) {
    const legacy = parseA2l(definition(header, 'X1 ^ 3', 'pow(X1, 0.3333333333333333)'))
    expect(shown(legacy.items[0].data, 5)).toBe(125)
    const written = exportA2l(legacy).text
    expect(written).toContain('pow(X1,3)')
    expect(shown(parseA2l(written).items[0].data, 5)).toBe(125)
  }
  const log = parseA2l(definition('ASAP2_VERSION 1 71', 'log(X1)', 'exp(X1)')).items[0]
  expect(shown(log.data, 4)).toBeCloseTo(Math.log(4), 12)
  expect(rawForCell(log, Math.log(4), 0)).toBe(4)
})

it('exports native nonlinear conversions with an explicit evaluable inverse', () => {
  const pack = parseA2l(source)
  const selected = pack.items[0]
  pack.items = [selected]
  for (const math of ['10*sqrt(X+1)', '-2*(X^3)+4', 'exp(X/2)', '100/(X+1)']) {
    selected.data = { bits: 16, signed: true, offset: 0, colStride: 2, rowStride: 2, math }
    selected.limits = [-32768, 32767]
    selected.readOnly = undefined
    const { text } = exportA2l(pack)
    expect(text).toContain('FORMULA_INV')
    const again = parseA2l(text).items[0]
    expect(again.readOnly).toBeUndefined()
    for (const raw of [1, 3, 7]) {
      const physical = shown(selected.data, raw)
      expect(shown(again.data, raw)).toBeCloseTo(physical, 10)
      expect(rawForCell(again, physical, 0)).toBe(raw)
    }
  }
})

it('uses descriptor conversion and physical limits with the common storage type, count and byte order', () => {
  const source = `/begin PROJECT P "" /begin MODULE M ""
    /begin COMPU_METHOD Square "" RAT_FUNC "%.1" "local" COEFFS 1 0 0 0 0 1 /end COMPU_METHOD
    /begin COMPU_METHOD Other "" LINEAR "%.3" "remote" COEFFS_LINEAR 10 8 /end COMPU_METHOD
    /begin RECORD_LAYOUT Pts AXIS_PTS_X 1 UWORD INDEX_INCR DIRECT /end RECORD_LAYOUT
    /begin RECORD_LAYOUT Fn FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT
    /begin AXIS_PTS Shared "" 0 NO_INPUT_QUANTITY Pts 0 Other 3 0 100 BYTE_ORDER MSB_FIRST /end AXIS_PTS
    /begin CHARACTERISTIC A "" CURVE 8 Fn 0 NO_COMPU_METHOD 0 255
      /begin AXIS_DESCR COM_AXIS NO_INPUT_QUANTITY Square 2 0 5 AXIS_PTS_REF Shared BYTE_ORDER MSB_LAST /end AXIS_DESCR
    /end CHARACTERISTIC /end MODULE /end PROJECT`
  const pack = parseA2l(source)
  const axis = pack.items[0].x
  const view = dataView(Uint8Array.of(0, 1, 0, 9, 0, 25, 0, 0, 0, 0, 0))
  expect(axis).toMatchObject({ count: 3, big: true, unit: 'local', digits: 1, limits: [0, 5] })
  expect([0, 1, 2].map((i) => axisValue(view, axis, i))).toEqual([1, 3, 5])
  expect([...axisValueEdits(view, axis, 1, 100)[0].bytes]).toEqual([0, 25])
  const again = parseA2l(exportA2l(pack).text)
  expect(again.items[0].x.limits).toEqual([0, 5])
})
