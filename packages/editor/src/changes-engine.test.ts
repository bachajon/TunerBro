// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import type { MapItem } from '../../core/src/model'
import {
  buildChanges,
  byteRanges,
  changeSlots,
  coordinate,
  pointText,
  type ChangeRequest,
} from './changes-engine'
const axis = { bits: 8 as const, count: 1, offset: 0, stride: 1, labels: [0] }
const table: MapItem = {
  id: 'a',
  name: 'Demand',
  kind: 'table',
  origin: 'user',
  x: { ...axis, count: 2, labels: undefined, offset: 6 },
  y: { ...axis, count: 2, labels: [0, 1] },
  z: { ...axis, count: 2, labels: [0, 1] },
  address: 16,
  data: { bits: 8, offset: 16, colStride: 1, rowStride: 2, planeStride: 4 },
}

function sample(size = 128): ChangeRequest {
  return {
    kind: 'changes',
    items: [table],
    current: new Uint8Array(size),
    reference: new Uint8Array(size),
    delta: 0,
    referenceDelta: 0,
  }
}

it('finds changed axes, planes, cells and unmapped byte ranges', () => {
  const req = sample()
  req.current.set([3, 4], 6)
  req.current[21] = 150
  req.current[80] = 2
  const report = buildChanges(req)
  expect(report.bytes?.differences.count).toBe(4)
  expect(report.bytes?.regions).toBe(3)
  expect(byteRanges(report.bytes!, 0)).toEqual([
    { start: 6, end: 8 },
    { start: 21, end: 22 },
    { start: 80, end: 81 },
  ])
  const m = report.maps[0]
  const points = changeSlots(m.differences, 0).map((slot) => coordinate(m.dimensions, slot))
  expect(points).toEqual([
    { axis: 'x', index: 0, col: 0, row: 0, plane: 0 },
    { axis: 'x', index: 1, col: 1, row: 0, plane: 0 },
    { index: 5, col: 1, row: 0, plane: 1 },
  ])
  expect(pointText(table, new DataView(req.current.buffer), m.dimensions, 11, 0)).toEqual({
    text: '150',
    value: 150,
  })
})

it('paginates sparse regions, word boundaries and a terminal partial word', () => {
  const req = sample(199)
  for (let n = 0; n < 199; n += 2) req.current[n] = 1
  const bytes = buildChanges(req).bytes!
  expect(bytes.regions).toBe(100)
  const ranges = [0, 1, 2].flatMap((p) => byteRanges(bytes, p))
  expect(ranges).toEqual(Array.from({ length: 100 }, (_, i) => ({ start: 2 * i, end: 2 * i + 1 })))
  req.current.fill(1)
  expect(byteRanges(buildChanges(req).bytes!, 0)).toEqual([{ start: 0, end: 199 }])
})

it('compares physical units across definitions, byte orders and different offsets', () => {
  const req = sample()
  const m = {
    ...table,
    x: axis,
    y: axis,
    z: undefined,
    kind: 'value' as const,
    data: { bits: 16 as const, offset: 30, colStride: 2, rowStride: 2, scale: 0.5, unit: 'rpm' },
  }
  const peer = {
    ...m,
    id: 'different-id',
    data: { ...m.data, bits: 8 as const, offset: 4, scale: 1 },
  }
  req.items = [m]
  req.referenceItems = [peer]
  req.referenceDelta = 3
  req.current[30] = 100
  req.reference[7] = 50
  expect(buildChanges(req)).toEqual({ maps: [], count: 0, issues: [] })
  req.reference[7] = 51
  const report = buildChanges(req)
  expect(report.maps[0].differences.count).toBe(1)
  expect(
    pointText(peer, new DataView(req.reference.buffer), report.maps[0].dimensions, 0, 3).text,
  ).toBe('51')
  expect(report.bytes).toBeUndefined()
})

it('compares named axes, reports unmatched and duplicate items, units and differing shapes', () => {
  const req = sample()
  req.items = [table, { ...table, name: 'Own only' }]
  req.referenceItems = [
    { ...table, y: { ...table.y, labelText: ['A', null] }, x: { ...table.x, count: 1 } },
    { ...table, name: 'Peer only' },
  ]
  let report = buildChanges(req)
  expect(report.issues.map((s) => s.reason)).toEqual([
    'Only in the comparison definition',
    'Different dimensions. Compared the shared cells.',
    'No matching comparison item',
  ])
  expect(report.count).toBe(1)
  req.referenceItems.push(table)
  expect(buildChanges(req).issues.some((s) => s.reason === 'Duplicate item name')).toBe(true)
  req.referenceItems = [{ ...table, data: { ...table.data, unit: 'psi' } }]
  expect(buildChanges(req).issues[0].reason).toBe('Different value units')
})

it('counts a flag difference only when its mask was changed', () => {
  const req = sample()
  req.items = [{ ...table, kind: 'flag', x: axis, y: axis, z: undefined, mask: 0x40 }]
  req.current[16] = 1
  expect(buildChanges(req).count).toBe(0)
  req.current[16] |= 64
  expect(buildChanges(req).count).toBe(1)
})

it('pages millions of changed cells using one bit per cell and bounded pages', () => {
  const req = sample(2 * 1024 * 1024)
  req.current.fill(1)
  const fixed = (count: number) => ({
    ...axis,
    count,
    labels: Array.from({ length: count }, (_, i) => i),
  })
  req.items = [
    {
      ...table,
      x: fixed(2048),
      y: fixed(1024),
      z: undefined,
      address: 0,
      data: { bits: 8, offset: 0, colStride: 1, rowStride: 2048 },
    },
  ]
  const m = buildChanges(req).maps[0]
  expect(m.differences.count).toBe(req.current.length)
  expect(m.differences.words.byteLength).toBeLessThan(req.current.length / 7)
  expect(changeSlots(m.differences, 24567)).toHaveLength(40)
  expect(changeSlots(m.differences, m.differences.pages.length - 1).at(-1)).toBe(
    2048 * 1024 + 2048 + 1024 - 1,
  )
})
