// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { EditSession } from '../session'
import { axisOffset, axisValue, axisValueEdits, cellOffset, dataView, readCell } from '../values'
import { exportA2l, parseA2l, type A2lOptions } from './index'

const indices = [0, 1, 2]
function fixture(order: string, deposit = 'ABSOLUTE', type = 'UBYTE') {
  return `ASAP2_VERSION 1 71
/begin PROJECT P "" /begin MODULE M ""
/begin MOD_COMMON "" DEPOSIT ${deposit} BYTE_ORDER MSB_FIRST /end MOD_COMMON
/begin RECORD_LAYOUT R AXIS_PTS_X 1 ${type} ${order} DIRECT FNC_VALUES 2 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT
/begin CHARACTERISTIC Cal "" CURVE 0 R 0 NO_COMPU_METHOD 0 255
/begin AXIS_DESCR STD_AXIS NO_INPUT_QUANTITY NO_COMPU_METHOD 3 0 255 /end AXIS_DESCR
/end CHARACTERISTIC /end MODULE /end PROJECT`
}

it('aligns both breakpoint and cell order with independent INDEX_DECR addresses', () => {
  const image = Uint8Array.of(100, 80, 30, 13, 8, 3)
  const view = dataView(image)
  const pack = parseA2l(fixture('INDEX_DECR'), { image })
  const item = pack.items[0]
  expect(indices.map((i) => axisOffset(item.x, i))).toEqual([2, 1, 0])
  expect(indices.map((i) => cellOffset(item, 0, i))).toEqual([5, 4, 3])
  expect(indices.map((i) => axisValue(view, item.x, i))).toEqual([30, 80, 100])
  expect(indices.map((i) => readCell(view, item, cellOffset(item, 0, i)))).toEqual([3, 8, 13])
  const exchanged = exportA2l(pack)
  expect(exchanged.diagnostics).toEqual([])
  const again = parseA2l(exchanged.text, { image }).items[0]
  expect(indices.map((i) => cellOffset(again, 0, i))).toEqual([5, 4, 3])
})

it('reports unspecified difference deposit and unsupported signed storage', () => {
  const source = fixture('INDEX_INCR', 'DIFFERENCE')
  expect(parseA2l(source).items).toHaveLength(0)
  expect(parseA2l(source).diagnostics.join(' ')).toMatch(/requires a verified differenceConvention/)
  const signed = parseA2l(fixture('INDEX_INCR', 'DIFFERENCE', 'SBYTE'), {
    differenceConvention: 'first-plus-deltas',
  })
  expect(signed.diagnostics.join(' ')).toMatch(/Signed or floating-point/)
  expect(signed.items).toHaveLength(0)
})

const cases: { convention: A2lOptions['differenceConvention']; raw: number[]; edited: number[] }[] =
  [
    // Absolute point followed by forward differences, as diagrammed in the ASAM glossary.
    { convention: 'first-plus-deltas', raw: [30, 50, 20], edited: [30, 45, 25] },
    // The highest logical point is 256 - 156. Moving left subtracts 20, then 50.
    { convention: 'maximum-minus-deltas', raw: [50, 20, 156], edited: [45, 25, 156] },
  ]
for (const { convention, raw, edited } of cases) {
  for (const order of ['INDEX_INCR', 'INDEX_DECR']) {
    it(`changes one absolute breakpoint atomically in ${convention}/${order}`, () => {
      const inMemory = (bytes: number[]) =>
        order === 'INDEX_DECR' ? [...bytes].reverse() : [...bytes]
      const image = Uint8Array.from([...inMemory(raw), ...inMemory([3, 8, 13])])
      const pack = parseA2l(fixture(order, 'DIFFERENCE'), {
        image,
        differenceConvention: convention,
      })
      const item = pack.items[0],
        axis = item.x
      const session = new EditSession(image)
      const points = () => indices.map((i) => axisValue(session.view, axis, i))
      expect(points()).toEqual([30, 80, 100])
      expect(indices.map((i) => readCell(session.view, item, cellOffset(item, 0, i)))).toEqual([
        3, 8, 13,
      ])
      expect(() => axisValueEdits(session.view, axis, 1, 110)).toThrow(/cross a neighbor/)
      session.commit('Move middle breakpoint', axisValueEdits(session.view, axis, 1, 75))
      expect(points()).toEqual([30, 75, 100])
      expect([...session.bytes.subarray(0, 3)]).toEqual(inMemory(edited))
      session.undo()
      expect(points()).toEqual([30, 80, 100])
      const exchanged = exportA2l(pack)
      expect(exchanged.diagnostics).toEqual([])
      const again = parseA2l(exchanged.text, { image })
      expect(indices.map((i) => axisValue(session.view, again.items[0].x, i))).toEqual([
        30, 80, 100,
      ])
    })
  }
}

it('uses the full unsigned width and byte order for word differentials', () => {
  // 65536 - 65436 = 100, 100 - 20 = 80, 80 - 50 = 30.
  const image = Uint8Array.of(0, 50, 0, 20, 255, 156, 3, 8, 13)
  const pack = parseA2l(fixture('INDEX_INCR', 'DIFFERENCE', 'UWORD'), {
    image,
    differenceConvention: 'maximum-minus-deltas',
  })
  const session = new EditSession(image)
  const axis = pack.items[0].x
  expect(indices.map((i) => axisValue(session.view, axis, i))).toEqual([30, 80, 100])
  session.commit('Move final breakpoint', axisValueEdits(session.view, axis, 2, 115))
  expect([...session.bytes.subarray(0, 6)]).toEqual([0, 50, 0, 35, 255, 141])
  expect(indices.map((i) => axisValue(session.view, axis, i))).toEqual([30, 80, 115])
})
