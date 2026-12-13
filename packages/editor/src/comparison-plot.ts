// SPDX-License-Identifier: AGPL-3.0-or-later
import { axisValue, type MapItem } from '../../core/src'
export type Layer = { view: DataView; item: MapItem; delta: number }
export type Mode =
  | 'surface'
  | 'curves'
  | 'overlay'
  | 'reference'
  | 'mesh'
  | 'magnitude'
  | 'delta'
  | 'percent'
  | 'blend'
export function comparisonValue(mode: Mode, current: number, base: number, mix: number) {
  switch (mode) {
    case 'reference':
      return base
    case 'magnitude':
      return Math.abs(current - base)
    case 'delta':
      return current - base
    case 'percent':
      return base === 0 ? NaN : (100 * (current - base)) / Math.abs(base)
    case 'blend':
      return base + ((current - base) * mix) / 100
    default:
      return current
  }
}
export function aligned(left: Layer, right: Layer) {
  const a = left.item,
    b = right.item
  if (
    a.kind !== b.kind ||
    a.data.unit !== b.data.unit ||
    a.data.unsupportedEquation ||
    b.data.unsupportedEquation
  )
    return false
  for (const key of ['x', 'y', 'z'] as const) {
    const x = a[key],
      y = b[key]
    if (!x && !y) continue
    if (
      !x ||
      !y ||
      x.count !== y.count ||
      x.unit !== y.unit ||
      x.unsupportedEquation ||
      y.unsupportedEquation
    )
      return false
    for (let i = 0; i < x.count; i++) {
      if (
        x.labelText?.[i] !== y.labelText?.[i] ||
        axisValue(left.view, x, i, left.delta) !== axisValue(right.view, y, i, right.delta)
      )
        return false
    }
  }
  return true
}
