// SPDX-License-Identifier: AGPL-3.0-or-later
/** Public grid breakpoints and coarsened, perturbed demo control points in display units. */
export const throttle = [
  1.1, 1.3, 1.7, 2.3, 3.6, 4.7, 5.9, 7.0, 8.2, 9.4, 11.0, 12.0, 14.0, 16.0, 19.0, 21.0, 23.0, 26.0,
  29.0, 35.0, 41.0, 47.0, 53.0, 59.0, 65.0, 70.0, 76.0, 82.0, 88.0, 100.0,
]
export const rpm = [
  50.0, 800.0, 1300.0, 1400.0, 1500.0, 1600.0, 1800.0, 2000.0, 2200.0, 2400.0, 2600.0, 2800.0,
  3000.0, 3250.0, 3500.0, 3750.0, 4000.0, 4250.0, 4500.0, 4750.0, 5000.0, 5500.0, 6000.0, 6500.0,
  7000.0, 7500.0, 8000.0, 9000.0, 10000.0, 11000.0,
]
const rowKnots = [0, 1, 2, 4, 8, 13, 16, 18, 23, 26, 29]
const columnKnots = [0, 4, 8, 12, 16, 19, 22, 24, 26, 28, 29]
const percentGrid = [
  [0, 0.25, 1.25, 2.5, 4.0, 6.75, 9.0, 10.5, 12.5, 15.75, 17.75],
  [0.25, 1.75, 2.0, 3.75, 7.75, 13.0, 18.0, 20.75, 24.75, 30.25, 35.0],
  [0.5, 1.0, 2.25, 4.75, 10.25, 15.75, 22.75, 27.5, 32.0, 41.25, 47.25],
  [0, 0.5, 1.5, 6.5, 10.75, 16.0, 23.0, 28.25, 33.5, 41.5, 47.0],
  [0.75, 1.25, 2.25, 6.75, 10.75, 17.0, 24.0, 28.25, 33.5, 41.75, 46.75],
  [0.25, 2.0, 6.5, 10.75, 19.0, 30.5, 44.0, 52.0, 60.0, 66.0, 67.25],
  [0.75, 2.75, 8.0, 14.25, 24.25, 39.0, 58.5, 67.5, 77.25, 83.5, 83.5],
  [0.5, 3.5, 8.25, 14.5, 25.0, 38.5, 59.25, 68.0, 78.0, 83.25, 83.25],
  [0, 3.5, 8.5, 13.25, 24.5, 38.25, 58.25, 67.75, 77.5, 83.0, 83.0],
  [0, 3.25, 8.75, 13.25, 24.75, 38.5, 59.25, 68.75, 77.5, 83.5, 83.75],
  [0, 4.0, 7.5, 14.75, 23.75, 39.25, 57.75, 68.0, 78.0, 82.5, 82.75],
]

function interval(knots: number[], at: number) {
  const next = knots.findIndex((k) => k >= at)
  const hi = next < 0 ? knots.length - 1 : Math.max(1, next),
    lo = hi - 1
  return { lo, hi, f: (at - knots[lo]) / (knots[hi] - knots[lo]) }
}
export function responsePercent(row: number, column: number) {
  const y = interval(rowKnots, row),
    x = interval(columnKnots, column)
  const interpolate = (r: number) =>
    percentGrid[r][x.lo] + x.f * (percentGrid[r][x.hi] - percentGrid[r][x.lo])
  return interpolate(y.lo) + y.f * (interpolate(y.hi) - interpolate(y.lo))
}
