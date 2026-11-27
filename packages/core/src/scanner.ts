// SPDX-License-Identifier: AGPL-3.0-or-later
// Ported from YotaFlash internal/tune/{tune,defs}.go. See NOTICE.
import type { Axis, MapItem } from './model'
import { toyotaCalibration } from './platforms/toyota'

const AREA_START = 0x4000
const AREA_END = 0x80000
const MAX_CURVE = 128
const word16 = { bits: 16 as const, signed: true, scale: 1 }
interface Interval {
  start: number
  end: number
  weight: number
}
interface Candidate extends Interval {
  map: MapItem
}

function axis(offset: number, count: number, stride = 2): Axis {
  return { offset, stride, count, ...word16 }
}

/** 0 for a non-rising run, 1 for unit steps, 2 for other rising axes. */
function rise(
  view: DataView,
  offset: number,
  count: number,
  stride: number,
  unsigned = false,
): number {
  let step = false
  let previous = unsigned ? view.getUint16(offset, true) : view.getInt16(offset, true)
  for (let i = 1; i < count; i++) {
    offset += stride
    const current = unsigned ? view.getUint16(offset, true) : view.getInt16(offset, true)
    if (current <= previous) return 0
    if (current - previous !== 1) step = true
    previous = current
  }
  return step ? 2 : 1
}

function candidate(
  view: DataView,
  start: number,
  nx: number,
  ny: number,
  planes: number,
  shift: number,
): Candidate | null {
  if (shift < 0 || shift > 15 || (shift && Math.min(nx, ny) < 4)) return null
  const x = start + (planes ? 8 : 6)
  const y = x + 2 * nx
  const z = y + 2 * ny
  const row = planes ? 2 * nx : 2 * (nx + 1)
  const data = planes ? z + 2 * planes : y + 2
  const end = planes ? data + 2 * nx * ny * planes : y + ny * row
  if (end > view.byteLength) return null

  const yStride = planes ? 2 : row
  const xRise = rise(view, x, nx, 2)
  const yRise = rise(view, y, ny, yStride)
  if (!xRise || !yRise || (xRise === 1 && yRise === 1)) return null
  if (planes && !rise(view, z, planes, 2)) return null
  // Unsigned 2D records have no shift word. If their own layout is
  // plausible, the shifted interpretation one word later is a false hit.
  if (!planes && shift && rise(view, x - 2, nx, 2, true) && rise(view, y - 2, ny, row, true))
    return null

  const address = start.toString(16).toUpperCase().padStart(6, '0')
  const dimensions = planes ? [nx, ny, planes] : [nx, ny]
  const map: MapItem = {
    id: 'm' + address,
    kind: 'table',
    origin: 'scan',
    address: start,
    end,
    name:
      'Map 0x' +
      address +
      ' · ' +
      dimensions.join('×') +
      (shift ? ' · output = cell >> ' + shift : ''),
    x: axis(x, nx),
    y: axis(y, ny, yStride),
    data: { offset: data, colStride: 2, rowStride: row, ...word16 },
  }
  if (planes) {
    map.z = axis(z, planes)
    map.data.planeStride = row * ny
  }
  if (shift) map.shift = shift
  return { start, end, weight: 20 * (end - start) - (shift ? 1 : 0), map }
}

function curve(view: DataView, start: number, count: number, shift: number): Interval | null {
  const end = start + 4 + 4 * count
  if (count < 2 || count > MAX_CURVE || shift < 0 || shift > 15 || end > view.byteLength)
    return null
  if (!rise(view, start + 4, count, 2) && !rise(view, start + 4, count, 2, true)) return null
  return { start, end, weight: 17 * (end - start) }
}

function firstWhere(length: number, predicate: (index: number) => boolean): number {
  let low = 0
  let high = length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (predicate(middle)) high = middle
    else low = middle + 1
  }
  return low
}

function byEnd(a: Interval, b: Interval) {
  return a.end - b.end || a.start - b.start
}

/** Weighted interval scheduling. At equal weights the earlier solution wins. */
function choose<T extends Interval>(intervals: T[]) {
  const best = new Int32Array(intervals.length + 1)
  const previous = new Int32Array(intervals.length)
  for (let i = 0; i < intervals.length; i++) {
    const current = intervals[i]
    previous[i] = firstWhere(i, (index) => intervals[index].end > current.start)
    best[i + 1] = Math.max(best[i], current.weight + best[previous[i]])
  }
  const chosen: T[] = []
  for (let i = intervals.length; i > 0; ) {
    const current = intervals[i - 1]
    if (current.weight + best[previous[i - 1]] > best[i - 1]) {
      chosen.push(current)
      i = previous[i - 1]
    } else {
      i--
    }
  }
  return { chosen: chosen.reverse(), weight: best[intervals.length] }
}

function explainedByCurves(candidate: Candidate, curves: Interval[]) {
  const first = firstWhere(
    curves.length,
    (i) => curves[i].start > candidate.start - (4 + 4 * MAX_CURVE),
  )
  const across: Interval[] = []
  for (let i = first; i < curves.length && curves[i].start < candidate.end; i++) {
    if (candidate.start < curves[i].end) across.push(curves[i])
  }
  return choose(across.sort(byEnd)).weight > candidate.weight
}

// Tiny tables (e.g. a 2×2) only survive with another chosen table at the
// boundary, optionally separated by a zero word. Removing an isolated hit
// allows a lower-weight candidate that it displaced to enter the next pass.
function keep(view: DataView, candidates: Candidate[]): Candidate[] {
  let remaining = candidates.sort(byEnd)
  while (remaining.length) {
    const { chosen } = choose(remaining)
    const starts = new Set(chosen.map((m) => m.start))
    const ends = new Set(chosen.map((m) => m.end))
    const isolated = new Set<Candidate>()
    for (const candidate of chosen) {
      const { start, end, map } = candidate
      if (Math.min(map.x.count, map.y.count) !== 2 || Math.max(map.x.count, map.y.count) > 4)
        continue
      if (ends.has(start) || starts.has(end)) continue
      if (ends.has(start - 2) && view.getUint16(start - 2, true) === 0) continue
      if (starts.has(end + 2) && view.getUint16(end, true) === 0) continue
      isolated.add(candidate)
    }
    if (!isolated.size) return chosen
    remaining = remaining.filter((candidate) => !isolated.has(candidate))
  }
  return []
}

const tacomaProfile = {
  id: 'toyota-tacoma-2gr-fks',
  name: 'Toyota Tacoma 3.5 L V6 (2GR-FKS)',
}
export function profileFor(calibrationId: string) {
  return /^8966[13]04/.test(calibrationId.trim().toUpperCase().replaceAll('-', ''))
    ? tacomaProfile
    : null
}

const coldAxis = [-48, -32, -16, 0, 8, 16, 32, 48, 64, 96, 128]
const rowKeys = [0, 1180, 2359]

function nameMaps(view: DataView, maps: MapItem[]) {
  function matches(axis: Axis, values: number[]) {
    return values.every((v, i) => view.getInt16(axis.offset + i * axis.stride, true) === v)
  }
  const named = maps.filter(
    (m) =>
      !m.z &&
      m.x.count >= coldAxis.length &&
      m.y.count === rowKeys.length &&
      matches(m.x, coldAxis) &&
      matches(m.y, rowKeys),
  )
  for (const [i, m] of named.entries()) {
    m.name = 'After-start enrichment' + (named.length > 1 ? ' ' + (i + 1) : '')
    m.origin = 'profile'
    m.category = 'Fuel'
    m.note =
      'Fuel added after a start, by coolant temperature. In 04B31 the code (0xC4026) posts the looked-up value ' +
      'to the fuel-enrichment requests, and 0xE6EC6 adds those to 512, a fuel equivalence ratio of 1.0: 512 adds 100 %. ' +
      'The code picks one of the three maps by two RAM values and keys the rows 0, 1180 and 2359 by a third; ' +
      'none is identified yet. The Tacoma XDFs leave it out as emissions-relevant. ' +
      'Traced in the 04B31 code and matched in the other calibrations by its axes; not confirmed on a vehicle. ' +
      'It is not the idle target: that is the warm base byte table and the coolant curves described by a matching XDF.'
    if (m.shift) m.note += ' Output = cell >> ' + m.shift + '.'
    Object.assign(m.x, { scale: 0.625, digits: 1, unit: '°C', name: 'Coolant temperature' })
    m.y.name = 'Row key'
    Object.assign(m.data, { scale: 100 / 512, digits: 1, unit: '%', name: 'Enrichment' })
  }
}

/** Scan the self-describing Denso region. Result offsets are file offsets. */
export function scan(image: Uint8Array, calibrationId = toyotaCalibration(image)): MapItem[] {
  const view = new DataView(image.buffer, image.byteOffset, Math.min(image.byteLength, AREA_END))
  const maps: Candidate[] = []
  const curves: Interval[] = []
  for (let start = AREA_START; start + 8 <= view.byteLength; start += 2) {
    const nx = view.getInt16(start, true)
    if (nx < 2 || nx > MAX_CURVE) continue
    const ny = view.getInt16(start + 2, true)
    const line = curve(view, start, nx, ny)
    if (line) curves.push(line)
    if (nx > 40 || ny < 2 || ny > 40) continue
    const third = view.getInt16(start + 4, true)
    const flat = candidate(view, start, nx, ny, 0, third)
    if (flat) maps.push(flat)
    if (third > 0 && third <= 25) {
      const volume = candidate(view, start, nx, ny, third, view.getInt16(start + 6, true))
      if (volume) maps.push(volume)
    }
  }

  const unshifted = keep(
    view,
    maps.filter((c) => !c.map.shift),
  )
  const plausible = maps.filter((c) => {
    if (!c.map.shift) return true
    const container = unshifted[firstWhere(unshifted.length, (i) => unshifted[i].end > c.start)]
    if (container && container.map.x.offset + 2 * container.map.x.count <= c.start) return false
    return !explainedByCurves(c, curves)
  })
  const result = keep(view, plausible).map((c) => c.map)
  if (profileFor(calibrationId)) nameMaps(view, result)
  return result
}
