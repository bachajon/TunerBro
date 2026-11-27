// SPDX-License-Identifier: AGPL-3.0-or-later
import { cellOffset, dataView, rawForCell, readCell, readRaw, writeRaw } from './values'
import type { MapItem } from './model'

export type Position = readonly [row: number, col: number]
export interface Span {
  offset: number
  bytes: Uint8Array
}
interface Change {
  at: number
  old: number
  next: number
}
interface Operation {
  label: string
  changes: Change[]
}
export interface DiffRegion {
  offset: number
  length: number
}
export function diffRegions(left: Uint8Array, right: Uint8Array): DiffRegion[] {
  if (left.length !== right.length) throw new Error('Images have different sizes')
  const out: DiffRegion[] = []
  for (let i = 0; i < left.length; ) {
    if (left[i] === right[i]) {
      i++
      continue
    }
    const start = i++
    while (i < left.length && left[i] !== right[i]) i++
    out.push({ offset: start, length: i - start })
  }
  return out
}
export class EditSession {
  readonly bytes: Uint8Array
  readonly original: Uint8Array
  readonly view: DataView
  readonly opened: DataView
  readonly changed = new Set<number>()
  private past: Operation[] = []
  private future: Operation[] = []
  constructor(input: Uint8Array) {
    this.bytes = new Uint8Array(input)
    this.original = new Uint8Array(input)
    this.view = dataView(this.bytes)
    this.opened = dataView(this.original)
  }
  get canUndo() {
    return this.past.length > 0
  }
  get canRedo() {
    return this.future.length > 0
  }
  get dirty() {
    return this.changed.size !== 0
  }
  commit(label: string, spans: Iterable<Span>) {
    const staged = new Map<number, number>()
    for (const { offset, bytes } of spans) this.stage(staged, offset, bytes)
    return this.applyStaged(label, staged)
  }
  private stage(staged: Map<number, number>, offset: number, bytes: Uint8Array) {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset + bytes.length > this.bytes.length)
      throw Error('Edit exceeds the image')
    for (let i = 0; i < bytes.length; i++) {
      const at = offset + i,
        previous = staged.get(at)
      if (previous !== undefined && previous !== bytes[i]) throw Error('Overlapping edits disagree')
      staged.set(at, bytes[i])
    }
  }
  private applyStaged(label: string, staged: Map<number, number>) {
    const changes: Change[] = []
    for (const [at, next] of staged)
      if (next !== this.bytes[at]) changes.push({ at, next, old: this.bytes[at] })
    if (!changes.length) return false
    const op = { label, changes }
    this.replay(op, true)
    this.past.push(op)
    this.future = []
    return true
  }
  private replay(op: Operation, forward: boolean) {
    for (const c of op.changes) {
      this.bytes[c.at] = forward ? c.next : c.old
      if (this.bytes[c.at] === this.original[c.at]) this.changed.delete(c.at)
      else this.changed.add(c.at)
    }
  }
  undo() {
    const op = this.past.pop()
    if (op) {
      this.replay(op, false)
      this.future.push(op)
    }
    return op?.label
  }
  redo() {
    const op = this.future.pop()
    if (op) {
      this.replay(op, true)
      this.past.push(op)
    }
    return op?.label
  }
  edit(
    label: string,
    m: MapItem,
    positions: Iterable<Position>,
    value: (current: number, original: number, row: number, col: number) => number,
    plane = 0,
    delta = 0,
  ) {
    const staged = new Map<number, number>()
    const bytes = new Uint8Array(m.data.bits / 8),
      encoded = dataView(bytes)
    for (const [row, col] of positions) {
      const at = cellOffset(m, row, col, plane, delta),
        old = readRaw(this.view, m.data, at)
      const want = value(readCell(this.view, m, at), readCell(this.opened, m, at), row, col)
      if (!Number.isFinite(want)) continue
      const raw = rawForCell(m, want, old)
      if (Object.is(raw, old)) continue
      writeRaw(encoded, m.data, 0, raw)
      this.stage(staged, at, bytes)
    }
    return this.applyStaged(label, staged)
  }
  smooth(m: MapItem, positions: Position[], plane = 0, delta = 0) {
    const selection = new Set(positions.map(([r, c]) => r * m.x.count + c))
    return this.edit(
      'Smooth',
      m,
      positions,
      (_, __, row, col) => {
        let sum = 0,
          count = 0
        for (let r = Math.max(0, row - 1); r <= Math.min(row + 1, m.y.count - 1); r++)
          for (let c = Math.max(0, col - 1); c <= Math.min(col + 1, m.x.count - 1); c++)
            if (selection.has(r * m.x.count + c)) {
              sum += readCell(this.view, m, cellOffset(m, r, c, plane, delta))
              count++
            }
        return sum / count
      },
      plane,
      delta,
    )
  }
  paste(m: MapItem, clip: number[][], row: number, col: number, plane = 0, delta = 0) {
    const positions: Position[] = []
    for (let r = 0; r < clip.length && row + r < m.y.count; r++)
      for (let c = 0; c < clip[r].length && col + c < m.x.count; c++)
        if (Number.isFinite(clip[r][c])) positions.push([row + r, col + c])
    return this.edit('Paste', m, positions, (_, __, r, c) => clip[r - row][c - col], plane, delta)
  }
  /** Count displayed cells whose storage intersects the edited interval. Traversal
   * uses physical strides so descending axes and padded columns share the same rule. */
  changedCellCount(m: MapItem, low: number, high: number, delta = 0) {
    const start = m.data.offset + delta,
      width = m.data.bits / 8
    if (start > high || high < low) return 0
    const dims = [
      { count: m.x.count, step: m.data.colStride },
      { count: m.y.count, step: m.data.rowStride },
      { count: m.z?.count ?? 1, step: m.data.planeStride ?? 0 },
    ]
      .filter((d) => d.count > 1)
      .sort((a, b) => b.step - a.step)
    const extents = [width]
    for (let i = dims.length - 1; i >= 0; i--)
      extents.unshift(extents[0] + (dims[i].count - 1) * dims[i].step)
    if (start + extents[0] <= low) return 0
    const count = (offset: number, i: number): number => {
      if (i === dims.length) return Number(this.cellChanged(m, offset))
      const { step, count: size } = dims[i]
      if (!step) return size * count(offset, i + 1)
      const first = Math.max(0, Math.ceil((low - offset - extents[i + 1] + 1) / step))
      const last = Math.min(size - 1, Math.floor((high - offset) / step))
      let total = 0
      for (let n = first; n <= last; n++) total += count(offset + n * step, i + 1)
      return total
    }
    return count(start, 0)
  }
  cellChanged(m: MapItem, at: number) {
    if (m.mask)
      return ((readRaw(this.view, m.data, at) ^ readRaw(this.opened, m.data, at)) & m.mask) !== 0
    for (let i = 0; i < m.data.bits / 8; i++) if (this.changed.has(at + i)) return true
    return false
  }
}
export function parseTsv(s: string) {
  return s
    .replace(/\r/g, '')
    .trimEnd()
    .split('\n')
    .map((row) => row.split('\t').map((v) => (v.trim() ? Number(v.trim()) : NaN)))
}
