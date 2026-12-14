// SPDX-License-Identifier: AGPL-3.0-or-later
import type { MapItem } from '../../core/src'
import { extent } from './analysis'

export type WindowRange = { start: number; end: number }

// Work in whole samples. A partial word at the end of a file has no numeric value.
export function waveWindow(length: number, step: number, start: number, span: number): WindowRange {
  const size = length - (length % step)
  const width = Math.min(size, Math.max(16, Math.round(span / step)) * step)
  const left = Math.min(size - width, Math.max(0, Math.round(start / step) * step))
  return { start: left, end: left + width }
}

export function fitMap(length: number, step: number, map: MapItem, delta: number) {
  const left = Math.floor((map.data.offset + delta) / step) * step
  const right = Math.ceil(extent(map, delta) / step) * step
  const width = Math.max(step * 16, right - left)
  return waveWindow(length, step, (left + right - width) / 2, width)
}

export function zoomWindow(
  length: number,
  step: number,
  { start, end }: WindowRange,
  factor: number,
  origin: number,
) {
  const span = end - start
  const width = waveWindow(length, step, 0, span * factor).end
  return waveWindow(length, step, origin - ((origin - start) * width) / span, width)
}

export function sampleOffset({ start, end }: WindowRange, step: number, fraction: number) {
  const index = Math.floor((fraction * (end - start)) / step)
  return Math.max(start, Math.min(end - step, start + index * step))
}
