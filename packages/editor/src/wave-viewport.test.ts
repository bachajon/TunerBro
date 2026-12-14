// SPDX-License-Identifier: AGPL-3.0-or-later
import { it, expect } from 'vitest'
import { demo } from '../../../fixtures/demo'
import { traces } from './waveform'
import { fitMap, sampleOffset, waveWindow, zoomWindow } from './wave-viewport'

it('fits the actual mapped words, including a definition offset', () => {
  const { bytes, pack } = demo()
  const range = fitMap(bytes.length, 2, pack.items[0], 0x100)
  expect(range).toEqual({ start: 0x20100, end: 0x20100 + 289 * 2 })
  expect(sampleOffset(range, 2, 0)).toBe(range.start)
  expect(sampleOffset(range, 2, 1)).toBe(range.end - 2)
  expect(sampleOffset(range, 2, 0.5)).toBe(range.start + 144 * 2)
})

it('keeps an anchor in place during zoom and clamps to whole samples at both edges', () => {
  const view = waveWindow(1001, 4, 200, 400)
  expect(zoomWindow(1001, 4, view, 0.5, 300)).toEqual({ start: 252, end: 452 })
  expect(zoomWindow(1001, 4, view, 10, 300)).toEqual({ start: 0, end: 1000 })
  expect(waveWindow(1001, 4, 980, 16)).toEqual({ start: 936, end: 1000 })
  expect(waveWindow(7, 2, -40, 40)).toEqual({ start: 0, end: 6 })
  expect(waveWindow(1, 1, 0, 10)).toEqual({ start: 0, end: 1 })
})

it('marks changes hidden within identical extrema and ignores missing reference words', () => {
  const current = new Uint8Array([0, 0, 2, 0, 8, 0, 9, 0, 6, 0, 7, 0])
  const reference = new Uint8Array([0, 0, 3, 0, 8, 0, 9, 0, 1])
  const { values, differences } = traces(
    [current, reference],
    {
      kind: 'wave',
      seq: 0,
      start: 0,
      end: 12,
      step: 2,
      little: true,
      signed: false,
    },
    2,
  )
  expect(values[0].slice(0, 2)).toEqual(values[1].slice(0, 2))
  expect([...differences]).toEqual([1, 0])
})
