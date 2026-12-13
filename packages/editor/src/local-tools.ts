// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  storageIndex,
  axisValue,
  cellOffset,
  formatCellValue,
  formatValue,
  detectPlatform,
  type MapItem,
  type Detection,
} from '../../core/src'
import type { ComparisonImage } from './changes-engine'

export type Reference = ComparisonImage & { d?: Detection; base?: number }
export type Mark = { at: number; note: string }
export const hex = (n: number) => '0x' + n.toString(16).toUpperCase().padStart(6, '0')
export function download(data: Blob | Uint8Array | string, name: string) {
  const blob =
    data instanceof Blob
      ? data
      : new Blob([typeof data === 'string' ? data : new Uint8Array(data)], {
          type: typeof data === 'string' ? 'text/plain;charset=utf-8' : 'application/octet-stream',
        })
  const url = URL.createObjectURL(blob),
    a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
export function parsePattern(input: string, ascii = false) {
  if (!input || input.length > 16384)
    throw Error('Enter a non-empty pattern up to 16,384 characters.')
  if (ascii) {
    if (/[^\x20-\x7e]/.test(input)) throw Error('Enter printable ASCII characters.')
    return new TextEncoder().encode(input)
  }
  const raw = input.replace(/\s/g, '')
  if (!/^(?:[0-9a-f]{2})+$/i.test(raw)) throw Error('Use whole hex bytes, for example 0A FF.')
  return Uint8Array.from(raw.match(/../g)!, (s) => parseInt(s, 16))
}
export function findBytes(bytes: Uint8Array, pattern: Uint8Array, from: number) {
  if (!pattern.length || pattern.length > bytes.length) return -1
  // Linear-time search even for long runs of padding.
  const prefix = new Uint32Array(pattern.length)
  for (let i = 1, j = 0; i < pattern.length; i++) {
    while (j && pattern[i] !== pattern[j]) j = prefix[j - 1]
    if (pattern[i] === pattern[j]) j++
    prefix[i] = j
  }
  let first = -1
  for (let i = 0, j = 0; i < bytes.length; i++) {
    while (j && bytes[i] !== pattern[j]) j = prefix[j - 1]
    if (bytes[i] === pattern[j]) j++
    if (j === pattern.length) {
      const at = i - j + 1
      if (at >= from) return at
      if (first < 0) first = at
      j = prefix[j - 1]
    }
  }
  return first
}
export function nextDifference(a: Uint8Array, b: Uint8Array, from: number, dir: 1 | -1) {
  const n = Math.min(a.length, b.length)
  if (from >= n) from = dir === 1 ? -1 : n
  for (let k = 1; k <= n; k++) {
    const i = (from + dir * k + n) % n
    if (a[i] !== b[i] && (i === 0 || a[i - 1] === b[i - 1])) return i
  }
  return -1
}
export function csvCell(value: string | number) {
  let text = String(value)
  if (/^\s*[=+@-]/.test(text) && !Number.isFinite(Number(text))) text = "'" + text
  return '"' + text.replaceAll('"', '""') + '"'
}
export function mapCsv(view: DataView, m: MapItem, plane: number, delta: number) {
  if (m.x.count * m.y.count > 2_000_000) throw Error('Plane too large to export')
  const label = (axis: MapItem['x'], i: number) =>
    axis.labelText?.[i] ?? formatValue(axis, axisValue(view, axis, i, delta))
  const lines = [
    [
      m.name + (m.data.unit ? ' (' + m.data.unit + ')' : ''),
      ...Array.from({ length: m.x.count }, (_, i) => label(m.x, i)),
    ]
      .map(csvCell)
      .join(','),
  ]
  for (let r = 0; r < m.y.count; r++) {
    const row = [label(m.y, r)]
    for (let k = 0; k < m.x.count; k++)
      row.push(formatCellValue(view, m, cellOffset(m, r, k, plane, delta)))
    lines.push(row.map(csvCell).join(','))
  }
  return lines.join('\r\n')
}
export function identityNote(a?: Detection, b?: Detection) {
  if (
    a &&
    b &&
    (a.platformId !== b.platformId ||
      (a.calibrationId && b.calibrationId && a.calibrationId !== b.calibrationId))
  )
    return 'Different ECU or software identifiers'
  if (
    !a ||
    !b ||
    !a.calibrationId ||
    !b.calibrationId ||
    a.confidence !== 'identified' ||
    b.confidence !== 'identified'
  )
    return 'Unverified ECU match'
  if (a.flashBase !== b.flashBase || a.imageSize !== b.imageSize || a.shape !== b.shape)
    return 'Different image layouts'
  return 'Matching ECU and software identifiers'
}
export type TransferZone = {
  start: number
  end: number
  state: 'ready' | 'already applied' | 'conflict'
}
export function transferPlan(stock: Uint8Array, tune: Uint8Array, target: Uint8Array) {
  if (stock.length !== tune.length || stock.length !== target.length)
    throw Error('Transfer requires equal image sizes')
  const original = detectPlatform(stock)?.detection
  for (const data of [tune, target]) {
    const other = detectPlatform(data)?.detection
    const match = identityNote(original, other)
    if (
      match !== 'Matching ECU and software identifiers' &&
      !(
        match === 'Unverified ECU match' &&
        original?.platformId === other?.platformId &&
        original?.calibrationId === other?.calibrationId &&
        stock.every((b, i) => b === target[i])
      )
    )
      throw Error(
        match + '. Use an identified matching calibration or an exact copy of the reference.',
      )
  }
  const zones: TransferZone[] = []
  // Include the neighboring bytes of each 32-bit word so a partial value cannot silently merge.
  for (let i = 0; i < stock.length; ) {
    if (stock[i] === tune[i]) {
      i++
      continue
    }
    const start = i - (i % 4)
    let end = Math.min(start + 4, stock.length)
    for (i++; i < stock.length && i < end + 12; i++)
      if (stock[i] !== tune[i]) end = Math.min(stock.length, i - (i % 4) + 4)
    const equals = (data: Uint8Array) =>
      data.subarray(start, end).every((b, j) => b === target[start + j])
    zones.push({
      start,
      end,
      state: equals(stock) ? 'ready' : equals(tune) ? 'already applied' : 'conflict',
    })
    if (zones.length > 10000) throw Error('Too many regions for a reviewed transfer.')
  }
  return zones
}
export function transferCopy(stock: Uint8Array, tune: Uint8Array, target: Uint8Array) {
  const zones = transferPlan(stock, tune, target)
  const copy = target.slice()
  for (const z of zones) if (z.state === 'ready') copy.set(tune.subarray(z.start, z.end), z.start)
  return copy
}

export function cellAt(m: MapItem, at: number, delta: number) {
  let rest = at - m.data.offset - delta
  if (rest < 0) return
  const parts = [
    { axis: m.x, stride: m.data.colStride, key: 1 },
    { axis: m.y, stride: m.data.rowStride, key: 0 },
    { axis: m.z, stride: m.data.planeStride ?? 0, key: 2 },
  ]
  const pos: [number, number, number] = [0, 0, 0]
  for (const { axis, stride, key } of parts.sort((a, b) => b.stride - a.stride)) {
    if (!axis || axis.count <= 1 || !stride) continue
    const raw = Math.min(axis.count - 1, Math.floor(rest / stride))
    rest -= raw * stride
    pos[key] = storageIndex(axis, raw)
  }
  const offset = cellOffset(m, ...pos, delta)
  if (offset <= at && at < offset + m.data.bits / 8) return pos
}

export function editPattern(
  bytes: Uint8Array,
  lo: number,
  hi: number,
  write: Uint8Array,
  match?: Uint8Array,
) {
  const n = hi - lo + 1
  if (lo < 0 || hi >= bytes.length || n <= 0 || n > 262144)
    throw Error('Select 1 to 262,144 bytes.')
  if (!write.length || n % write.length) throw Error('The pattern must fit the selection exactly.')
  if (
    match &&
    (match.length !== n || write.length !== n || !match.every((b, i) => b === bytes[lo + i]))
  )
    throw Error('Find a matching selection and enter an equal-length replacement.')
  const out = new Uint8Array(n)
  for (let i = 0; i < n; i += write.length) out.set(write, i)
  return { offset: lo, bytes: out }
}
