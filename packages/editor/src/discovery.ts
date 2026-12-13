// SPDX-License-Identifier: AGPL-3.0-or-later
import type { MapItem } from '../../core/src'
export type Candidate = {
  offset: number
  cols: number
  rows: number
  big: boolean
  signed: boolean
  score: number
  header: boolean
}
export interface ScanRequest {
  kind: 'discover'
  bytes: Uint8Array
  start: number
  end: number
  shape?: [number, number]
}
const shapes = [
  [17, 17],
  [30, 30],
  [16, 16],
  [16, 12],
  [12, 16],
  [12, 12],
  [10, 10],
  [8, 8],
]
export function candidateItem(hit: Candidate, delta: number): MapItem {
  const { cols, rows, offset, big, signed, header } = hit
  const at = offset - delta
  const axis = (count: number, offset: number) => ({
    count,
    offset: header ? offset : 0,
    stride: 2,
    bits: 16 as const,
    big,
    labels: header ? undefined : Array.from({ length: count }, (_, i) => i),
  })
  return {
    id: '',
    name: 'Table at 0x' + offset.toString(16).toUpperCase(),
    category: 'Reviewed tables',
    origin: 'user',
    kind: 'table',
    address: header ? at - 4 - (cols + rows) * 2 : at,
    end: header ? at + cols * rows * 2 : undefined,
    x: axis(cols, at - (cols + rows) * 2),
    y: axis(rows, at - rows * 2),
    data: { offset: at, bits: 16, big, signed, colStride: 2, rowStride: cols * 2 },
  }
}
// Rank geometry only. This score is not a probability or a unit/identity prediction.
export function discover({ bytes, start, end, shape }: ScanRequest) {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start >= end ||
    end > bytes.length
  )
    throw Error('Invalid search window')
  if (shape && shape.some((n) => !Number.isInteger(n) || n < 3 || n > 64))
    throw Error('Use dimensions between 3 and 64')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  const hits: Candidate[] = []
  let evaluated = 0,
    limited = false
  for (const big of [false, true]) {
    const word = (at: number) => view.getUint16(at, !big)
    const rising = (at: number, n: number) => {
      for (let i = 1; i < n; i++) if (word(at + 2 * i) <= word(at + 2 * i - 2)) return false
      return true
    }
    const grade = (offset: number, cols: number, rows: number, header: boolean) => {
      const n = cols * rows
      if (offset + 2 * n > end) return
      let best = 0,
        signed = false
      for (const sign of [false, true]) {
        const sample = (i: number) =>
          sign ? view.getInt16(offset + i * 2, !big) : word(offset + i * 2)
        let low = Infinity,
          high = -Infinity,
          dx = 0,
          dy = 0,
          moving = 0,
          largest = 0
        for (let j = 0; j < n; j++) {
          const v = sample(j)
          if (v < low) low = v
          if (v > high) high = v
          if (j % cols) {
            const d = Math.abs(v - sample(j - 1))
            dx += d
            if (d) moving++
            largest = Math.max(largest, d)
          }
          if (j >= cols) {
            const d = Math.abs(v - sample(j - cols))
            dy += d
            largest = Math.max(largest, d)
          }
        }
        if (high === low || (!header && (moving < n * 0.24 || !dy))) continue
        const cost = (dx / (n - rows) + dy / (n - cols) + largest * 0.32) / (high - low)
        const score = header
          ? Math.max(60, Math.round(100 - 35 * cost))
          : Math.round(100 - 85 * cost)
        if (score > best) {
          best = score
          signed = sign
        }
      }
      if (best >= (header ? 60 : 67))
        hits.push({ offset, cols, rows, big, signed, score: best, header })
    }
    for (let at = start; at + 4 < end; at += 2) {
      const cols = word(at)
      if (cols < 3 || cols > 64) continue
      const rows = word(at + 2)
      if (rows < 3 || rows > 64 || (shape && (shape[0] !== cols || shape[1] !== rows))) continue
      const data = at + 4 + (cols + rows) * 2
      if (data + cols * rows * 2 <= end && rising(at + 4, cols) && rising(at + 4 + cols * 2, rows))
        grade(data, cols, rows, true)
      if (hits.length >= 2000) {
        limited = true
        break
      }
    }
    // Preselect smooth horizontal runs in a single pass, then evaluate a bounded number
    // of full grids. Distribute the budget across the search window and both byte orders.
    const cells = shape ? [shape] : shapes
    let batch = 0,
      quota = 0
    for (let at = start; at + 18 <= end; at += 2) {
      if (at >= batch) {
        batch = at + 65536
        quota = 0
      }
      if (quota >= Math.max(4, Math.ceil((2400 * 65536) / (end - start)))) {
        at = batch - 2
        limited = true
        continue
      }
      const a = word(at),
        b = word(at + 6),
        d = word(at + 12)
      if (a === b && b === d) continue
      let turns = 0,
        prev = a,
        up = 0
      for (let i = 1; i <= 7; i++) {
        const v = word(at + 2 * i)
        if (v !== prev) {
          const dir = v > prev ? 1 : -1
          if (up && dir !== up) turns++
          up = dir
        }
        prev = v
        if (turns > 1) break
      }
      if (turns > 1) continue
      for (const [cols, rows] of cells) grade(at, cols, rows, false)
      quota++
      evaluated++
      if (evaluated >= 8000 || hits.length >= 16000) {
        limited = true
        break
      }
    }
  }
  hits.sort(
    (a, b) =>
      Number(b.header) - Number(a.header) ||
      b.score - a.score ||
      b.cols * b.rows - a.cols * a.rows ||
      a.offset - b.offset,
  )
  const candidates: Candidate[] = []
  for (const hit of hits) {
    const end = hit.offset + hit.cols * hit.rows * 2
    if (candidates.some((c) => c.offset < end && c.offset + c.cols * c.rows * 2 > hit.offset))
      continue
    candidates.push(hit)
    if (candidates.length === 100) {
      limited = true
      break
    }
  }
  return { candidates, limited, evaluated }
}
