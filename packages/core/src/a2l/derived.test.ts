// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { axisValue, checkItem, dataView, rawForCell } from '../values'
import { evaluateComputed, exportA2l, parseA2l } from './index'

const source = readFileSync(
  new URL('../../../../fixtures/a2l/derived.a2l', import.meta.url),
  'utf8',
)
function setup() {
  const image = new Uint8Array(256)
  image.set([8, 5, 10], 8)
  image.set([0, 1, 3], 32)
  image.set([3, 0, 0, 100, 192, 216, 255], 64)
  return { image, view: dataView(image), pack: parseA2l(source, { image }) }
}
it('reads normalization and rescale axes from their live source bytes', () => {
  const { image, view, pack } = setup()
  const indexed = pack.items.find((m) => m.id === 'Indexed')!
  const scaled = pack.items.find((m) => m.id === 'Scaled')!
  checkItem(indexed, image.length)
  checkItem(scaled, image.length)
  expect([0, 1, 2, 3].map((i) => axisValue(view, indexed.x, i))).toEqual([0, 30, 60, 90])
  image[33] = 2
  expect(axisValue(view, indexed.x, 1)).toBe(15)
  expect([0, 3, 6, 8].map((i) => axisValue(view, scaled.x, i))).toEqual([0, 50, 100, 216])
  expect(axisValue(view, scaled.x, 7)).toBeCloseTo(100 + (32 * 116) / 63, 10)
  const exchanged = exportA2l(pack).text
  expect(exchanged).toContain('CURVE_AXIS_REF Normalize')
  expect(exchanged).toContain('AXIS_RESCALE_X')
  const roundtrip = parseA2l(exchanged, { image })
  expect(axisValue(view, roundtrip.items.find((m) => m.name === 'Scaled')!.x, 7)).toBeCloseTo(
    axisValue(view, scaled.x, 7),
    10,
  )
})
it('evaluates virtual and dependent formulas from physical inputs without reading a placeholder address', () => {
  const { view, pack } = setup()
  expect(pack.items.find((m) => m.id === 'VirtualSum')).toBeUndefined()
  expect(evaluateComputed(pack, 'VirtualSum', view)).toBe(13)
  expect(evaluateComputed(pack, 'StoredDouble', view)).toBe(10)
  expect(() => rawForCell(pack.items.find((m) => m.id === 'InputB')!, 2, 1)).toThrow(
    /atomic recalculation/,
  )
  view.setUint8(9, 9)
  expect(evaluateComputed(pack, 'VirtualSum', view)).toBe(17)
  const external = exportA2l(pack).text
  expect(external).toContain('/begin VIRTUAL_CHARACTERISTIC')
  const again = parseA2l(external, { image: new Uint8Array(view.buffer) })
  expect(evaluateComputed(again, 'VirtualSum', view)).toBe(17)
})

it('protects the stored leaves of a dependent characteristic that references a virtual sum', () => {
  const text = source.replace('"X1*2" InputB', '"X1*2" VirtualSum')
  const image = new Uint8Array(256)
  image.set([8, 5], 8)
  const pack = parseA2l(text, { image })
  expect(evaluateComputed(pack, 'StoredDouble', dataView(image))).toBe(26)
  for (const id of ['InputA', 'InputB'])
    expect(pack.items.find((m) => m.id === id)?.readOnly).toMatch(/atomic recalculation/)
})
