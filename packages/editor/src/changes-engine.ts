// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, MapItem } from '../../core/src/model'
import {
  axisOffset,
  cellOffset,
  formatCellValue,
  axisValue,
  checkItem,
  dataView,
  formatValue,
  readCell,
  readRaw,
} from '../../core/src/values'

export interface ComparisonImage {
  name: string
  data: Uint8Array
  items?: MapItem[]
  delta: number
}

export interface ChangeRequest {
  kind: 'changes'
  current: Uint8Array
  items: MapItem[]
  delta: number
  reference: Uint8Array
  referenceDelta: number
  referenceItems?: MapItem[]
}

export const changePageSize = 40

/** One bit per address or map coordinate. The index of every page's first bit
 * lets paging avoid walking earlier cells. All-zero maps allocate no bitset. */
export interface Differences {
  count: number
  words: Uint32Array
  pages: number[]
}

function mark(index: Differences, slot: number, size: number, page = true) {
  if (!index.count) index.words = new Uint32Array(Math.ceil(size / 32))
  if (page && index.count % changePageSize === 0) index.pages.push(slot)
  index.words[slot >>> 5] |= 1 << (slot % 32)
  index.count++
}

const empty = (): Differences => ({ count: 0, words: new Uint32Array(0), pages: [] })

export interface Coordinates {
  cols: number
  rows: number
  planes: number
  axes: [number, number, number]
}

export interface MapChanges {
  itemIndex: number
  peerIndex: number
  dimensions: Coordinates
  differences: Differences
  shapeDiffers: boolean
}

export interface ChangeReport {
  maps: MapChanges[]
  count: number
  issues: { name: string; reason: string }[]
  bytes?: { differences: Differences; regionPages: number[]; regions: number; size: number }
}

function nextBit(words: Uint32Array, from: number, set: boolean, end: number): number {
  for (let i = from >>> 5; i < words.length; i++) {
    let word = set ? words[i] : ~words[i]
    if (i === from >>> 5) word &= -1 << (from % 32)
    if (word !== 0) return Math.min(end, i * 32 + 31 - Math.clz32(word & -word))
  }
  return end
}

export function changeSlots(changes: Differences, page: number) {
  const first = changes.pages[page]
  if (first === undefined) return []
  const limit = changes.words.length * 32
  const slots: number[] = []
  let i = first
  while (slots.length < changePageSize && i < limit) {
    slots.push(i)
    i = nextBit(changes.words, i + 1, true, limit)
  }
  return slots
}

export function byteRanges(index: NonNullable<ChangeReport['bytes']>, page: number) {
  const first = index.regionPages[page]
  if (first === undefined) return []
  const ranges: { start: number; end: number }[] = []
  let at = first
  while (at < index.size && ranges.length < changePageSize) {
    const end = nextBit(index.differences.words, at, false, index.size)
    ranges.push({ start: at, end })
    at = nextBit(index.differences.words, end, true, index.size)
  }
  return ranges
}

function compareBytes(
  current: Uint8Array,
  reference: Uint8Array,
): NonNullable<ChangeReport['bytes']> {
  const differences = empty(),
    regionPages: number[] = []
  let regions = 0,
    last = -2
  for (let i = 0; i < current.length; i++) {
    if (current[i] === reference[i]) continue
    mark(differences, i, current.length, false)
    if (i !== last + 1) {
      if (regions % changePageSize === 0) regionPages.push(i)
      regions++
    }
    last = i
  }
  return { differences, regionPages, regions, size: current.length }
}

function differentNumber(a: number, b: number): boolean {
  if (Object.is(a, b) || a === b) return false
  if (!Number.isFinite(a) || !Number.isFinite(b)) return true
  return Math.abs(a - b) > 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b), Number.MIN_VALUE)
}

function differentStorage(a: Uint8Array, b: Uint8Array, at: number, bt: number, width: number) {
  for (let i = 0; i < width; i++) if (a[at + i] !== b[bt + i]) return true
  return false
}

const axisKeys = ['x', 'y', 'z'] as const
type AxisKey = (typeof axisKeys)[number]

export function coordinate(
  d: Coordinates,
  slot: number,
): { axis?: AxisKey; index: number; row: number; col: number; plane: number } {
  for (let i = 0; i < 3; i++) {
    if (slot < d.axes[i])
      return {
        axis: axisKeys[i],
        index: slot,
        row: i === 1 ? slot : 0,
        col: i === 0 ? slot : 0,
        plane: i === 2 ? slot : 0,
      }
    slot -= d.axes[i]
  }
  return {
    index: slot,
    row: Math.floor(slot / d.cols) % d.rows,
    col: slot % d.cols,
    plane: Math.floor(slot / (d.rows * d.cols)),
  }
}

function unitsDiffer(left?: string, right?: string) {
  return (left?.trim() ?? '') !== (right?.trim() ?? '')
}

function axisText(a: Axis, i: number, view: DataView, delta: number) {
  const value = axisValue(view, a, i, delta)
  return { value, text: a.labelText?.[i] ?? formatValue(a, value) }
}

export function pointText(m: MapItem, view: DataView, d: Coordinates, slot: number, delta: number) {
  const point = coordinate(d, slot)
  const axis = point.axis ? m[point.axis]! : undefined
  const at = axis
    ? axisOffset(axis, point.index, delta)
    : cellOffset(m, point.row, point.col, point.plane, delta)
  try {
    if (axis) return axisText(axis, point.index, view, delta)
    const value = readCell(view, m, at)
    return {
      value,
      text: m.kind === 'flag' ? (value ? 'On' : 'Off') : formatCellValue(view, m, at),
    }
  } catch {
    // An unsupported conversion can still own edited bytes. Report its stored
    // number in the local changes list and keep the table navigable.
    const value = readRaw(view, axis ?? m.data, at)
    return { value, text: String(value) + ' raw' }
  }
}

function compareItem(
  req: ChangeRequest,
  m: MapItem,
  other: MapItem,
  left: DataView,
  right: DataView,
): Omit<MapChanges, 'itemIndex' | 'peerIndex'> {
  checkItem(m, req.current.length, req.delta)
  checkItem(other, req.reference.length, req.referenceDelta)
  if (m.kind !== other.kind) throw Error('Different item types')
  const cross = !!req.referenceItems
  if (cross && (m.data.unsupportedEquation || other.data.unsupportedEquation))
    throw Error('Physical conversion unavailable')
  if (cross && unitsDiffer(m.data.unit, other.data.unit)) throw Error('Different value units')
  const cols = Math.min(m.x.count, other.x.count),
    rows = Math.min(m.y.count, other.y.count)
  const planes = Math.min(m.z?.count ?? 1, other.z?.count ?? 1)
  if (cols * rows * planes > Math.max(req.current.length, req.reference.length))
    throw Error('The layout has more cells than addressable bytes')
  const axes: [number, number, number] =
    m.kind === 'table' ? [cols, rows, m.z && other.z ? planes : 0] : [0, 0, 0]
  const dimensions = { cols, rows, planes, axes }
  const size = axes[0] + axes[1] + axes[2] + cols * rows * planes
  const differences = empty()
  let slot = 0
  for (let k = 0; k < 3; k++) {
    const a = m[axisKeys[k]],
      b = other[axisKeys[k]]
    if (!a || !b || axes[k] === 0) continue
    if (cross && (a.unsupportedEquation || b.unsupportedEquation))
      throw Error('Physical axis conversion unavailable')
    if (cross && unitsDiffer(a.unit, b.unit))
      throw Error(`Different ${axisKeys[k].toUpperCase()} axis units`)
    if (!cross && a.labels && !a.derived) {
      slot += axes[k]
      continue
    }
    for (let i = 0; i < axes[k]; i++, slot++) {
      const changed =
        cross || a.derived || b.derived || a.deposit || b.deposit
          ? differentNumber(
              axisValue(left, a, i, req.delta),
              axisValue(right, b, i, req.referenceDelta),
            ) || (a.labelText?.[i] ?? null) !== (b.labelText?.[i] ?? null)
          : differentStorage(
              req.current,
              req.reference,
              axisOffset(a, i, req.delta),
              axisOffset(b, i, req.referenceDelta),
              a.bits / 8,
            )
      if (changed) mark(differences, slot, size)
    }
  }
  for (let p = 0; p < planes; p++)
    for (let r = 0; r < rows; r++) {
      let at = cellOffset(m, r, 0, p, req.delta),
        bt = cellOffset(other, r, 0, p, req.referenceDelta)
      for (
        let c = 0;
        c < cols;
        c++,
          slot++,
          at += m.data.colStride * (m.x.descending ? -1 : 1),
          bt += other.data.colStride * (other.x.descending ? -1 : 1)
      ) {
        let changed = false
        if (cross) {
          const a = readCell(left, m, at),
            b = readCell(right, other, bt)
          changed =
            differentNumber(a, b) ||
            ((m.data.conversion?.kind === 'verbal' || other.data.conversion?.kind === 'verbal') &&
              formatValue(m.data, a) !== formatValue(other.data, b))
        } else if (m.mask) {
          changed = ((readRaw(left, m.data, at) ^ readRaw(right, other.data, bt)) & m.mask) !== 0
        } else changed = differentStorage(req.current, req.reference, at, bt, m.data.bits / 8)
        if (changed) mark(differences, slot, size)
      }
    }
  const shapeDiffers =
    !!m.z !== !!other.z ||
    m.x.count !== other.x.count ||
    m.y.count !== other.y.count ||
    (m.z?.count ?? 1) !== (other.z?.count ?? 1)
  return { dimensions, differences, shapeDiffers }
}

export function buildChanges(req: ChangeRequest): ChangeReport {
  const result: ChangeReport = { maps: [], count: 0, issues: [] }
  const left = dataView(req.current),
    right = dataView(req.reference)
  const peers = new Map<string, number>()
  const duplicates = new Set<string>()
  const names = new Set<string>()
  for (const m of req.items) {
    if (names.has(m.name)) duplicates.add(m.name)
    names.add(m.name)
  }
  req.referenceItems?.forEach((item, i) => {
    if (peers.has(item.name)) duplicates.add(item.name)
    peers.set(item.name, i)
    if (!names.has(item.name))
      result.issues.push({ name: item.name, reason: 'Only in the comparison definition' })
  })
  if (!req.referenceItems && req.current.length === req.reference.length)
    result.bytes = compareBytes(req.current, req.reference)
  for (let i = 0; i < req.items.length; i++) {
    const m = req.items[i],
      j = req.referenceItems ? peers.get(m.name) : i
    try {
      if (req.referenceItems && duplicates.has(m.name)) throw Error('Duplicate item name')
      if (j === undefined) throw Error('No matching comparison item')
      const other = req.referenceItems?.[j] ?? m
      const changes = compareItem(req, m, other, left, right)
      if (changes.shapeDiffers)
        result.issues.push({
          name: m.name,
          reason: 'Different dimensions. Compared the shared cells.',
        })
      if (!changes.differences.count) continue
      result.maps.push({ itemIndex: i, peerIndex: j, ...changes })
      result.count += changes.differences.count
    } catch (e) {
      result.issues.push({
        name: m.name,
        reason: e instanceof Error ? e.message : 'Unsupported layout',
      })
    }
  }
  return result
}
