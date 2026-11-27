// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, Format, MapItem } from './model'
import { compileExpression } from './expression'

export function dataView(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}
/** A blank displacement selects automatic mapping. A signed hex value is common for ECU bases. */
export function parseAddressOffset(input: string) {
  const literal = input.trim().replace(/^−/, '-')
  if (!literal) return undefined
  const signedHex = /^([+-])(0x[\da-f]+)$/i.exec(literal)
  const value = signedHex ? (signedHex[1] === '-' ? -1 : 1) * Number(signedHex[2]) : Number(literal)
  if (!Number.isSafeInteger(value)) throw Error('Enter an integer mapping offset')
  return value
}
export function storageIndex(axis: Axis, index: number): number {
  if (!axis.components) return axis.descending ? axis.count - index - 1 : index
  let physical = 0,
    multiple = 1
  for (const component of axis.components) {
    const point = index % component.count
    physical += (component.descending ? component.count - point - 1 : point) * multiple
    multiple *= component.count
    index = Math.floor(index / component.count)
  }
  return physical
}
export function axisOffset(axis: Axis, index: number, delta = 0) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= axis.count)
    throw new RangeError('Point outside axis')
  return axis.offset + axis.stride * storageIndex(axis, index) + delta
}
export function cellOffset(m: MapItem, row: number, col: number, plane = 0, delta = 0) {
  if (
    !Number.isInteger(row) ||
    !Number.isInteger(col) ||
    !Number.isInteger(plane) ||
    row < 0 ||
    col < 0 ||
    plane < 0 ||
    row >= m.y.count ||
    col >= m.x.count ||
    plane >= (m.z?.count ?? 1)
  )
    throw new RangeError('Cell outside ' + m.name)
  return (
    m.data.offset +
    storageIndex(m.y, row) * m.data.rowStride +
    storageIndex(m.x, col) * m.data.colStride +
    (m.z ? storageIndex(m.z, plane) : 0) * (m.data.planeStride ?? 0) +
    delta
  )
}
export function readRaw(v: DataView, f: Format, off: number): number {
  if (!Number.isSafeInteger(off)) throw new RangeError('Invalid byte offset')
  if (f.float && f.bits === 64) return v.getFloat64(off, !f.big)
  if (f.float && f.bits === 32) return v.getFloat32(off, !f.big)
  if (f.bits === 8) return f.signed ? v.getInt8(off) : v.getUint8(off)
  if (f.bits === 16) return f.signed ? v.getInt16(off, !f.big) : v.getUint16(off, !f.big)
  if (f.bits === 32) return f.signed ? v.getInt32(off, !f.big) : v.getUint32(off, !f.big)
  throw new Error('Unsupported numeric storage')
}
export function writeRaw(v: DataView, f: Format, off: number, raw: number) {
  if (!Number.isFinite(raw) || !Number.isSafeInteger(off)) throw new Error('Invalid numeric write')
  if (f.float && f.bits === 64) v.setFloat64(off, raw, !f.big)
  else if (f.float && f.bits === 32) v.setFloat32(off, raw, !f.big)
  else if (f.bits === 8) v.setUint8(off, raw)
  else if (f.bits === 16) v.setUint16(off, raw, !f.big)
  else if (f.bits === 32) v.setUint32(off, raw, !f.big)
  else throw new Error('Unsupported numeric storage')
}
function tableValue(pairs: [number, number][], x: number, interpolate: boolean): number {
  if (!Number.isFinite(x) || !pairs.length) return NaN
  for (let i = 0; i < pairs.length; i++) {
    const [next, value] = pairs[i]
    if (x === next) return value
    if (x < next) {
      if (!interpolate || i === 0) return NaN
      const [prev, last] = pairs[i - 1]
      return last + ((value - last) * (x - prev)) / (next - prev)
    }
  }
  return NaN
}
function realRoots(a: number, b: number, c: number): number[] {
  if (a === 0) return b === 0 ? [] : [-c / b]
  const disc = b * b - 4 * a * c
  if (disc < 0) return []
  if (disc === 0) return [-b / (2 * a)]
  // Compute the second root from the product to avoid subtracting similar numbers.
  const q = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(disc))
  return [q / a, c / q]
}
export function equationDiagnostic(f: Format): string | undefined {
  return f.unsupportedEquation
    ? `unsupported equation "${f.math ?? ''}" (${f.unsupportedEquation}). Showing raw storage values.`
    : undefined
}
export function shown(f: Format, raw: number, limits?: [number, number]): number {
  if (f.unsupportedEquation) return raw
  const conv = f.conversion
  if (conv?.kind === 'table') {
    const value = tableValue(conv.pairs, raw, conv.interpolate)
    return !Number.isFinite(value) && typeof conv.defaultValue === 'number'
      ? conv.defaultValue
      : value
  }
  if (conv?.kind === 'verbal') return raw
  if (conv?.kind === 'rational') {
    const [a, b, c, d, e, g] = conv.coefficients
    const A = a - raw * d,
      B = b - raw * e,
      C = c - raw * g
    const roots = realRoots(A, B, C)
    const valid = roots.filter(
      (p) =>
        (roots.length === 1 || !limits || (p >= limits[0] && p <= limits[1])) &&
        d * p * p + e * p + g !== 0,
    )
    return valid.length === 1 ? valid[0] : NaN
  }
  if (f.math) return compileExpression(f.math).evaluate(raw)
  return raw * (f.scale ?? 1) + (f.add ?? 0)
}
export function readOnlyReason(m: MapItem): string | undefined {
  if (m.readOnly) return m.readOnly
  if (m.data.unsupportedEquation) return equationDiagnostic(m.data)
  if (m.data.unsupportedInverse) return 'Unsupported inverse formula: ' + m.data.unsupportedInverse
  if (m.kind === 'measurement') return 'Measurements are read-only'
  if (m.kind === 'ascii') return 'Text data uses a dedicated text editor'
  if (m.data.bits === 64 && !m.data.float)
    return '64-bit integer editing requires exact integer storage'
  if (m.data.math) {
    try {
      const forward = compileExpression(m.data.math)
      if (m.data.inverseMath) compileExpression(m.data.inverseMath)
      else if (!forward.invert) return 'Conversion has no unique inverse'
    } catch (e) {
      return String(e)
    }
  }
  const conversion = m.data.conversion
  if (conversion?.kind === 'table') {
    const values = conversion.pairs.map((p) => p[1])
    if (new Set(values).size !== values.length) return 'Table conversion has no unique inverse'
    if (conversion.interpolate) {
      const trend = Math.sign(values[1] - values[0])
      if (values.some((v, i) => i > 0 && Math.sign(v - values[i - 1]) !== trend))
        return 'Table conversion has no unique inverse'
    }
  }
  if (conversion?.kind === 'rational') {
    const [a, b, c, d, e, g] = conversion.coefficients
    const [lo, hi] = m.limits ?? [-Infinity, Infinity]
    if ((!d && !e && !g) || realRoots(d, e, g).some((x) => x >= lo && x <= hi))
      return 'Rational conversion has a pole in the physical range'
    const u = a * e - b * d,
      v = 2 * (a * g - c * d),
      w = b * g - c * e
    if (
      (!u && !v && !w) ||
      ((u === 0 || v * v > 4 * u * w) && realRoots(u, v, w).some((x) => x > lo && x < hi))
    )
      return 'Rational conversion has no unique inverse in the physical range'
  }
  if (m.data.scale === 0 && !m.data.conversion) return 'Constant conversion has no inverse'
  return undefined
}
function stored(f: Format, physical: number) {
  const conv = f.conversion
  if (conv?.kind === 'rational') {
    const [a, b, c, d, e, g] = conv.coefficients
    return (
      (a * physical * physical + b * physical + c) / (d * physical * physical + e * physical + g)
    )
  }
  if (conv?.kind === 'table') {
    const inv = conv.pairs.map(([a, b]): [number, number] => [b, a])
    const trend = Math.sign((inv.at(-1)?.[0] ?? 0) - (inv[0]?.[0] ?? 0))
    if (!conv.interpolate) {
      const match = inv.find(([v]) => physical === v)
      if (!match) throw new Error('Choose a defined table value')
      return match[1]
    }
    return tableValue(trend < 0 ? inv.reverse() : inv, physical, true)
  }
  if (conv?.kind === 'verbal') {
    if (!conv.ranges.some(([lo, hi]) => physical >= lo && physical <= hi))
      throw Error('Choose a defined verbal value')
    return physical
  }
  if (f.math) {
    if (f.inverseMath) {
      const raw = compileExpression(f.inverseMath).evaluate(physical)
      const check = compileExpression(f.math).evaluate(raw)
      if (
        !Number.isFinite(check) ||
        Math.abs(check - physical) > 1e-9 * Math.max(1, Math.abs(physical))
      )
        throw Error('FORMULA_INV does not invert this value')
      return raw
    }
    const inv = compileExpression(f.math).invert
    if (!inv) throw new Error('Conversion has no unique inverse')
    return inv(physical)
  }
  return (physical - (f.add ?? 0)) / (f.scale ?? 1)
}
function shift(mask: number) {
  return 31 - Math.clz32((mask & -mask) >>> 0)
}
export function readCell(v: DataView, m: MapItem, at: number): number {
  let raw = readRaw(v, m.data, at)
  if (m.kind === 'flag') return +((raw & (m.mask ?? 1)) !== 0)
  if (m.mask) raw = ((raw & m.mask) >>> 0) / 2 ** shift(m.mask)
  return shown(m.data, raw / 2 ** (m.shift ?? 0), m.limits)
}
export function formatCellValue(v: DataView, m: MapItem, at: number): string {
  if (m.data.statusRanges) {
    let raw = readRaw(v, m.data, at)
    if (m.mask) raw = ((raw & m.mask) >>> 0) / 2 ** shift(m.mask)
    const status = m.data.statusRanges.find(([lo, hi]) => raw >= lo && raw <= hi)
    if (status) return status[2]
  }
  return formatValue(m.data, readCell(v, m, at))
}
export function rawForCell(m: MapItem, want: number, old: number): number {
  const why = readOnlyReason(m)
  if (why) throw new Error(why)
  if (!Number.isFinite(want)) throw new Error('Enter a finite value')
  if (m.kind === 'flag') return (want ? old | (m.mask ?? 1) : old & ~(m.mask ?? 1)) >>> 0
  if (m.limits) want = Math.max(m.limits[0], Math.min(m.limits[1], want))
  let raw = stored(m.data, want) * 2 ** (m.shift ?? 0)
  if (!Number.isFinite(raw)) throw Error('Value lies outside the conversion domain')
  const encoded = m.data.float ? raw : Math.round(raw)
  if (m.data.statusRanges?.some(([lo, hi]) => encoded >= lo && encoded <= hi))
    throw Error('That number encodes a named status')
  if (m.data.float) {
    if (m.data.bits === 32) raw = Math.fround(raw)
    if (!Number.isFinite(raw)) return old
    return raw
  }
  const lo = m.data.signed ? -(2 ** (m.data.bits - 1)) : 0
  const hi = m.data.signed ? 2 ** (m.data.bits - 1) - 1 : 2 ** m.data.bits - 1
  if (m.mask) {
    const step = 2 ** shift(m.mask)
    const field = Math.max(0, Math.min((m.mask >>> 0) / step, Math.round(raw)))
    return ((old & ~m.mask) | ((field * step) & m.mask)) >>> 0
  }
  return Math.max(lo, Math.min(hi, Math.round(raw)))
}
export function axisValue(v: DataView, a: Axis, i: number, delta = 0): number {
  if (a.derived?.kind === 'rescale') {
    const points = a.derived.pairs
    const raw = (j: number, virtual: boolean) =>
      readRaw(v, points, axisOffset(points, j, delta) + (virtual ? points.bits / 8 : 0))
    const start = raw(0, true),
      end = raw(points.count - 1, true)
    if (points.count < 2 || end <= start) return NaN
    if (i === 0) return shown(points, raw(0, false))
    if (i === a.count - 1) return shown(points, raw(points.count - 1, false))
    const target = start + ((end - start + 1) * i) / (a.count - 1)
    for (let j = 1; j < points.count; j++) {
      const before = raw(j - 1, true),
        after = raw(j, true)
      if (after <= before) return NaN
      if (target <= after)
        return shown(
          points,
          raw(j - 1, false) +
            ((raw(j, false) - raw(j - 1, false)) * (target - before)) / (after - before),
        )
    }
    return NaN
  }
  if (a.derived?.kind === 'normalization') {
    const curve = a.derived.source
    let match: number | undefined
    for (let j = 1; j < curve.x.count; j++) {
      const first = readCell(v, curve, cellOffset(curve, 0, j - 1, 0, delta))
      const last = readCell(v, curve, cellOffset(curve, 0, j, 0, delta))
      if (i < Math.min(first, last) || i > Math.max(first, last)) continue
      const start = axisValue(v, curve.x, j - 1, delta),
        end = axisValue(v, curve.x, j, delta)
      if (first === last) return NaN
      const at = start + ((end - start) * (i - first)) / (last - first)
      if (match !== undefined && match !== at) return NaN
      match = at
    }
    return match ?? NaN
  }
  if (a.labels) return a.labels[i]
  if (a.deposit) return shown(a, differencePoint(v, a, i, delta), a.limits)
  return shown(a, readRaw(v, a, axisOffset(a, i, delta)), a.limits)
}
/** Resolve a logical breakpoint under the selected difference-deposit convention. */
function differencePoint(view: DataView, axis: Axis, index: number, delta: number): number {
  if (axis.signed || axis.float || axis.bits > 32)
    throw Error('Unsupported difference-axis encoding')
  if (!Number.isInteger(index) || index < 0 || index >= axis.count)
    throw RangeError('Point outside axis')
  if (axis.deposit === 'first-plus-deltas') {
    let point = 0
    for (let i = 0; i <= index; i++) point += readRaw(view, axis, axisOffset(axis, i, delta))
    return point
  }
  let point = 2 ** axis.bits
  for (let i = axis.count - 1; i >= index; i--)
    point -= readRaw(view, axis, axisOffset(axis, i, delta))
  return point
}
/** Return an atomic edit. A change to a difference-encoded point compensates its adjacent delta. */
export function axisValueEdits(
  view: DataView,
  axis: Axis,
  index: number,
  physical: number,
  delta = 0,
) {
  if (axis.readOnly || axis.derived || axis.labels)
    throw Error(axis.readOnly ?? 'Select a directly stored axis')
  if (!Number.isFinite(physical)) throw Error('Enter a finite breakpoint')
  const offset = axisOffset(axis, index, delta)
  if (axis.limits) physical = Math.max(axis.limits[0], Math.min(axis.limits[1], physical))
  const cell: MapItem = {
    id: 'axis',
    name: axis.name ?? 'Axis',
    kind: 'value',
    origin: 'user',
    address: axis.offset,
    x: axis,
    y: axis,
    limits: axis.limits,
    data: { ...axis, colStride: axis.stride, rowStride: axis.stride },
  }
  const why = readOnlyReason(cell)
  if (why) throw Error(why)
  const encoded = (at: number, raw: number) => {
    const bytes = new Uint8Array(axis.bits / 8)
    writeRaw(dataView(bytes), axis, 0, raw)
    return { offset: at, bytes }
  }
  if (!axis.deposit)
    return [encoded(offset, rawForCell(cell, physical, readRaw(view, axis, offset)))]
  const desired = Math.round(stored(axis, physical))
  const original = differencePoint(view, axis, index, delta)
  const forward = axis.deposit === 'first-plus-deltas'
  const change = (desired - original) * (forward ? 1 : -1)
  const values = [{ offset, raw: readRaw(view, axis, offset) + change }]
  const neighbor = forward ? index + 1 : index - 1
  if (neighbor >= 0 && neighbor < axis.count) {
    const adjacent = axisOffset(axis, neighbor, delta)
    values.push({ offset: adjacent, raw: readRaw(view, axis, adjacent) - change })
  }
  if (values.some((v) => !Number.isSafeInteger(v.raw) || v.raw < 0 || v.raw >= 2 ** axis.bits))
    throw Error('Breakpoint would cross a neighbor or exceed the stored difference range')
  return values.map((v) => encoded(v.offset, v.raw))
}
export function formatValue(f: Format, value: number) {
  if (f.unsupportedEquation) return String(value) + ' raw'
  if (f.conversion?.kind === 'verbal') {
    const entry = f.conversion.ranges.find(([lo, hi]) => value >= lo && value <= hi)
    if (entry) return entry[2]
    return f.conversion.defaultValue ?? '—'
  }
  if (
    !Number.isFinite(value) &&
    f.conversion?.kind === 'table' &&
    typeof f.conversion.defaultValue === 'string'
  )
    return f.conversion.defaultValue
  return Number.isFinite(value)
    ? String(Number(value.toFixed(Math.min(15, Math.max(0, f.digits ?? 0)))))
    : '—'
}
/** Resolve a displayed enumeration by label or accept a finite numeric entry. */
export function parseDisplayInput(f: Format, text: string): number {
  if (f.conversion?.kind === 'verbal') {
    const matches = f.conversion.ranges.filter((r) => r[2] === text)
    if (matches.length > 1) throw Error('This label has several meanings; enter its numeric value')
    if (matches.length === 1) return matches[0][0]
  }
  const value = Number(text)
  if (!text.trim() || !Number.isFinite(value)) throw Error('Enter a number or a defined label')
  return value
}
export function checkItem(m: MapItem, size: number, delta = 0) {
  if (!Number.isSafeInteger(delta)) throw new Error('Invalid address mapping')
  const check = (off: number, length: number) => {
    if (!Number.isSafeInteger(off) || off < 0 || off + length > size)
      throw new Error(m.name + ' exceeds image bounds')
  }
  for (const a of [m.x, m.y, ...(m.z ? [m.z] : [])]) {
    if (
      !Number.isSafeInteger(a.count) ||
      a.count < 1 ||
      !Number.isSafeInteger(a.stride) ||
      a.stride < 0
    )
      throw new Error(m.name + ' has invalid axis dimensions')
    if (a.derived?.kind === 'rescale') {
      const pairs = a.derived.pairs
      if (
        !Number.isInteger(pairs.count) ||
        pairs.count < 2 ||
        pairs.stride !== (2 * pairs.bits) / 8
      )
        throw Error('Invalid rescale pairs')
      check(pairs.offset + delta, pairs.stride * pairs.count)
    }
    if (a.derived?.kind === 'normalization') {
      const src = a.derived.source
      if (src.x.derived || src.y.derived || src.z || src.y.count !== 1)
        throw Error('Unsupported chained normalization curve')
      checkItem(src, size, delta)
    }
    if (!a.labels) {
      check(a.offset + delta, a.bits / 8)
      check(a.offset + delta + (a.count - 1) * a.stride, a.bits / 8)
    } else if (a.labels.length !== a.count) throw new Error(m.name + ' has incomplete axis labels')
  }
  for (const step of [m.data.rowStride, m.data.colStride, m.data.planeStride ?? 0]) {
    if (!Number.isSafeInteger(step) || step < 0) throw new Error(m.name + ' has an invalid stride')
  }
  check(m.data.offset + delta, m.data.bits / 8)
  check(
    m.data.offset +
      delta +
      (m.y.count - 1) * m.data.rowStride +
      (m.x.count - 1) * m.data.colStride +
      ((m.z?.count ?? 1) - 1) * (m.data.planeStride ?? 0),
    m.data.bits / 8,
  )
}
