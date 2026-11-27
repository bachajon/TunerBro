// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { hexRegions, visibleOwners } from './hex-regions'
import type { MapItem } from '../../core/src/model'

const fixed = { offset: 0, count: 1, stride: 2, bits: 16 as const, labels: [0] }
const item: MapItem = {
  id: 'map',
  kind: 'table',
  origin: 'user',
  name: 'Padded map',
  address: 4,
  end: 54,
  x: { offset: 8, stride: 2, count: 3, bits: 16 },
  y: { offset: 14, stride: 8, count: 2, bits: 16 },
  data: { offset: 16, bits: 16, colStride: 2, rowStride: 8 },
}

it('assigns visible header, stored axis and interleaved values to the correct owner', () => {
  const delta = 0x10000
  const r = hexRegions([item], delta)
  const view = visibleOwners(r, delta + 3, delta + 32)
  expect(view.map((v) => v?.role[0] ?? '.').join('')).toBe(
    '.hhhh' + 'aaaaaa' + 'aa' + 'dddddd' + 'aa' + 'dddddd' + '..',
  )
})

it('handles gaps, column-major data and a clipped final plane', () => {
  const m = {
    ...item,
    x: { ...fixed, count: 3, labels: [0, 1, 2] },
    y: { ...fixed, count: 2, labels: [0, 1] },
    z: { ...fixed, count: 3, labels: [0, 1, 2] },
    data: { bits: 16 as const, offset: 48, rowStride: 4, colStride: 10, planeStride: 40 },
  }
  const r = hexRegions([m], 0)
  for (let start = 0; start <= 180; start++) {
    const found = visibleOwners(r, start, start + 3).map((x) => !!x)
    const want = [start, start + 1, start + 2].map((at) => {
      for (let p = 0; p < 3; p++)
        for (let row = 0; row < 2; row++)
          for (let col = 0; col < 3; col++) {
            const off = 48 + 40 * p + 4 * row + 10 * col
            if (at === off || at === off + 1) return true
          }
      return false
    })
    expect(found).toEqual(want)
  }
})

it('bounds work by the visible portion of an 8 MiB map and gives explicit definitions priority', () => {
  const huge = {
    ...item,
    id: 'found',
    origin: 'scan' as const,
    x: { ...fixed, count: 4096, labels: undefined, offset: 100, stride: 2 },
    y: { ...fixed, count: 1024, labels: undefined, offset: 200, stride: 2 },
    data: { bits: 16 as const, offset: 0, colStride: 2, rowStride: 8192 },
  }
  const last = 8 * 1024 * 1024
  const scalar = {
    ...item,
    id: 'custom',
    kind: 'value' as const,
    x: fixed,
    y: fixed,
    data: { bits: 16 as const, offset: last - 4, colStride: 2, rowStride: 2 },
  }
  const r = hexRegions([scalar, huge], 0)
  expect(r.length).toBeLessThan(10)
  expect(visibleOwners(r, last - 6, last).map((x) => x?.item.id)).toEqual([
    'found',
    'found',
    'custom',
    'custom',
    'found',
    'found',
  ])
})
