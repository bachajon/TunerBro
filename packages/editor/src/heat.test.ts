// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from 'vitest'
import { tableHeat, YOTAFLASH_CLASSIC, yotaSeriesColor, yotaSurfaceColor } from './heat'

test('YotaFlash uses its mid-color for constant tables and fixed colors for flags', () => {
  const cell = (value: number, low: number, high: number, flag = false) =>
    tableHeat(value, low, high, YOTAFLASH_CLASSIC, flag).backgroundColor
  expect(cell(450, 450, 450)).toBe('hsl(110 70% 40% / 0.55)')
  expect(cell(0, 0, 0, true)).toBe('hsl(176 70% 40% / 0.55)')
  expect(cell(1, 1, 1, true)).toBe('hsl(88 70% 40% / 0.55)')
  expect(cell(4, 3, 7)).toBe('hsl(165 70% 40% / 0.55)')
})

test('YotaFlash shades 3D faces and distinguishes individual and grouped curves', () => {
  expect(yotaSurfaceColor(0.5, 0, 0)).toBe('hsl(110 78% 48.8%)')
  expect(yotaSurfaceColor(1, -4, -2)).toBe('hsl(0 78% 26%)')
  expect(yotaSeriesColor(1, 4, false)).toBe('hsl(290 80% 62%)')
  expect(yotaSeriesColor(4, 9, false)).toBe('hsl(110 78% 58%)')
  expect(yotaSeriesColor(4, 9, true)).toBe('hsl(360 80% 62%)')
})
