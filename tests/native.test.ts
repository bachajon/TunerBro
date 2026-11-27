// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { demo } from '../fixtures/demo'
import { parseDefinitionJson } from '../packages/core/src/native'
import { setAscii, readAscii, EditSession, type MapItem } from '../packages/core/src'

it('preserves native metadata and rejects unsupported storage before access', () => {
  const pack = demo().pack
  expect(parseDefinitionJson(JSON.stringify(pack))).toEqual(pack)
  for (const invalid of [
    { bits: 7 },
    { float: true, bits: 16 },
    { colStride: -1 },
    { conversion: { kind: 'table', pairs: [['bad', 1]], interpolate: true } },
  ]) {
    const m = pack.items[0]
    expect(() =>
      parseDefinitionJson(
        JSON.stringify({ ...pack, items: [{ ...m, data: { ...m.data, ...invalid } }] }),
      ),
    ).toThrow(/Invalid native definition/)
  }
})
it('edits a fixed ASCII record atomically and preserves adjacent bytes', () => {
  const m: MapItem = {
    ...demo().pack.items[0],
    kind: 'ascii',
    x: { offset: 0, stride: 0, count: 4, bits: 8, labels: [0, 1, 2, 3] },
    y: { offset: 0, stride: 0, count: 1, bits: 8, labels: [0] },
    data: { bits: 8, offset: 1, colStride: 1, rowStride: 4 },
  }
  const s = new EditSession(Uint8Array.of(77, 65, 66, 67, 68, 88))
  expect(readAscii(m, s.bytes)).toBe('ABCD')
  expect(() => setAscii(s, m, 'ABCDE')).toThrow(/exceeds/)
  expect(() => setAscii(s, m, 'é')).toThrow(/ASCII/)
  expect(setAscii(s, m, 'Hi')).toBe(true)
  expect([...s.bytes]).toEqual([77, 72, 105, 0, 0, 88])
  s.undo()
  expect(readAscii(m, s.bytes)).toBe('ABCD')
})
