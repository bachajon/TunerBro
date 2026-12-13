// SPDX-License-Identifier: AGPL-3.0-or-later
import { it, expect } from 'vitest'
import { demo } from '../../../fixtures/demo'
import { cellOffset, dataView, readCell } from '../../core/src/values'
import { demand, rpm, values, selected, delta } from './torque-sample'

it('previews the same breakpoints and values as the stock demo', () => {
  const { pack, bytes } = demo()
  const first = pack.items[0]
  const view = dataView(bytes)
  expect(demand).toEqual(first.x.labels)
  expect(rpm).toEqual(first.y.labels)
  values.forEach((row, r) =>
    row.forEach((value, c) => {
      expect(value).toBe(readCell(view, first, cellOffset(first, r, c)))
    }),
  )
})

it('applies both slider extremes to just the twelve highlighted cells without changing stock', () => {
  const snapshot = structuredClone(values)
  let count = 0
  values.forEach((row, r) =>
    row.forEach((value, c) => {
      if (selected(r, c)) count++
      expect(delta(r, c, 0)).toBe(0)
      for (const percent of [-15, 8, 15]) {
        const adjustment = delta(r, c, percent)
        expect(Number.isInteger(adjustment * 32)).toBe(true)
        const expected = selected(r, c) ? (value * percent) / 100 : 0
        expect(Math.abs(adjustment - expected)).toBeLessThanOrEqual(1 / 64)
      }
    }),
  )
  expect(count).toBe(12)
  expect(values).toEqual(snapshot)
})
