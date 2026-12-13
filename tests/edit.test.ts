// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { demo } from '../fixtures/demo'
import { families, familyPairs, copyFamily } from '../packages/core/src/families'
import { EditSession, parseTsv } from '../packages/core/src/session'
import { cellOffset, readCell, rawForCell } from '../packages/core/src/values'
import { patchState, applyPatch } from '../packages/core/src/patches'
it('copies every paired gear atomically and restores every byte on undo', () => {
  const { bytes, pack } = demo(),
    s = new EditSession(bytes)
  const pairs = familyPairs(families(pack.items).find(f => f.name === 'Response surface')!, 0, 'Mode 3', 'Mode 1')
  expect(pairs).toHaveLength(7)
  expect(copyFamily(s, pairs)).toBe(true)
  for (const { from, to } of pairs)
    expect(s.bytes.slice(to.address, to.address + 1800)).toEqual(
      bytes.slice(from.address, from.address + 1800),
    )
  expect(s.undo()).toBe('Copy across family')
  expect(s.changed.size).toBe(0)
  expect(s.redo()).toBe('Copy across family')
})
it('clamps storage, preserves flag neighbors and clips a TSV paste', () => {
  const { bytes, pack } = demo(),
    m = pack.items.find(m => m.name === 'Response / Mode 1 / Gear 0')!,
    s = new EditSession(bytes)
  const flag = { ...m, kind: 'flag' as const, mask: 4 }
  expect(rawForCell(flag, 0, 15)).toBe(11)
  expect(rawForCell(flag, 1, 11)).toBe(15)
  expect(rawForCell(m, 999999, 25)).toBe(65535)
  s.paste(m, parseTsv('6.2\t77\r\n5\t8'), 29, 29)
  expect(readCell(s.view, m, cellOffset(m, 29, 29))).toBeCloseTo((43 * 100) / 696)
  s.undo()
  expect(s.dirty).toBe(false)
})
it('refuses incompatible patches before writing any byte and supports reversible partial states', () => {
  const p = {
    id: 'p',
    name: 'Pair',
    note: '',
    regions: [
      { offset: 0, stock: '01', applied: '04' },
      { offset: 2, stock: '02', applied: '03' },
    ],
  }
  const s = new EditSession(Uint8Array.of(1, 0, 99))
  expect(() => applyPatch(s, p, true)).toThrow()
  expect([...s.bytes]).toEqual([1, 0, 99])
  expect(s.canUndo).toBe(false)
  const t = new EditSession(Uint8Array.of(1, 0, 3))
  expect(patchState(t.bytes, p)).toBe('partial')
  applyPatch(t, p, true)
  expect(patchState(t.bytes, p)).toBe('applied')
  t.undo()
  expect(t.dirty).toBe(false)
})

it('counts changes across descending axes, row padding, shared bytes and reversed planes', () => {
  const sample = demo(),
    base = sample.pack.items[0]
  const map = {
    ...base,
    x: { ...base.x, count: 3, descending: true },
    y: { ...base.y, count: 2, descending: true },
    z: { ...base.y, count: 2, descending: true },
    data: { bits: 16 as const, offset: 4, colStride: 2, rowStride: 10, planeStride: 40 },
  }
  const session = new EditSession(new Uint8Array(72))
  for (const offset of [4, 9, 15, 29, 49, 55])
    session.commit('byte', [{ offset, bytes: Uint8Array.of(1) }])
  expect(session.changedCellCount(map, 4, 55)).toBe(5)
  expect(session.changedCellCount(map, 49, 49)).toBe(1)
  expect(session.changedCellCount(map, 29, 29)).toBe(0)
  expect(session.changedCellCount({ ...map, data: { ...map.data, colStride: 0 } }, 4, 4)).toBe(3)
})
