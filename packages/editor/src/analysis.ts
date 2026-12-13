// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  dataView,
  detectPlatform,
  platforms,
  cellOffset,
  readCell,
  type MapItem,
} from '../../core/src'
import { buildChanges, changeSlots, coordinate, type ChangeRequest } from './changes-engine'
import { hexRegions } from './hex-regions'
export interface AnalysisRequest extends Omit<ChangeRequest, 'kind'> {
  kind: 'overview'
  external?: boolean
}
export type Summary = ReturnType<typeof analyze>
export function describe(bytes: Uint8Array) {
  const d = detectPlatform(bytes)?.detection
  const platform = platforms.find((p) => p.id === d?.platformId)
  const references: { label: string; at: number }[] = []
  if (d?.calibrationId)
    references.push({
      label: d.calibrationId,
      at: d.platformId === 'yamaha-rh850' ? 0x1ffd08 - d.flashBase : 0x100c,
    })
  const text = new TextDecoder('latin1').decode(bytes)
  const ids =
    /\b(?:[0-9A-Z]{3}-8591[A-Z]-[A-Z0-9]{2}|8966[35]-[A-Z0-9]{5}|(?:EDC17|MED17|MD1|MG1)[A-Z0-9]{1,9}|0(?:261|281)\d{6}|1037\d{6}|[0-9A-Z]{3}[ -]?90[67][ -]?[0-9]{3}[A-Z]{0,2}|(?:96|98)\d{8}|(?:8200|2371)\d{6}|H[Ww][0-9]{2,6}|(?:HW|SW|CALID)[: =-]+[0-9A-Z._-]{4,24})\b/gi
  for (const match of text.matchAll(ids)) {
    if (!references.some((x) => x.label === match[0]))
      references.push({ label: match[0], at: match.index! })
    if (references.length >= 16) break
  }
  const family = references.find((x) => /^(?:EDC17|MED17|MD1|MG1)/i.test(x.label))
  return {
    platform: platform?.name ?? (family ? 'Possible Bosch ' + family.label : undefined),
    references,
  }
}
export function extent(m: MapItem, delta: number) {
  return (
    m.data.offset +
    delta +
    (m.x.count - 1) * m.data.colStride +
    (m.y.count - 1) * m.data.rowStride +
    ((m.z?.count ?? 1) - 1) * (m.data.planeStride ?? 0) +
    m.data.bits / 8
  )
}
export function analyze(req: AnalysisRequest) {
  const { current, reference, items, delta, referenceDelta } = req
  const report = buildChanges({ ...req, kind: 'changes' })
  const left = dataView(current),
    right = dataView(reference)
  const stats = report.maps.map((m) => {
    const a = items[m.itemIndex],
      b = req.referenceItems?.[m.peerIndex] ?? a
    let up = 0,
      down = 0,
      peak = 0,
      axes = 0,
      sum = 0
    for (let page = 0; page < m.differences.pages.length; page++)
      for (const slot of changeSlots(m.differences, page)) {
        const p = coordinate(m.dimensions, slot)
        if (p.axis) {
          axes++
          continue
        }
        const v =
          readCell(left, a, cellOffset(a, p.row, p.col, p.plane, delta)) -
          readCell(right, b, cellOffset(b, p.row, p.col, p.plane, referenceDelta))
        if (!Number.isFinite(v)) continue
        if (v > 0) up++
        else if (v < 0) down++
        sum += Math.abs(v)
        peak = Math.max(peak, Math.abs(v))
      }
    return {
      index: m.itemIndex,
      up,
      down,
      peak,
      axes,
      mean: sum / Math.max(1, up + down),
      count: m.differences.count,
    }
  })
  const n = current.length,
    bins = Math.min(n, 1024)
  const defined = new Uint8Array(n),
    coverage = new Uint32Array(bins),
    changes = new Uint32Array(bins)
  // Strided and overlapping storage is counted once. Heuristic scans are not definitions.
  const known = items.filter((m) => m.origin !== 'scan')
  for (const run of hexRegions(known, delta)) {
    const visit = (at: number, depth: number) => {
      const repeat = run.repeats[depth]
      if (!repeat) {
        defined.fill(1, Math.max(at, 0), Math.min(n, at + run.width))
        return
      }
      for (let i = 0; i < repeat.count; i++) visit(at + i * repeat.stride, depth + 1)
    }
    visit(run.offset, 0)
  }
  let covered = 0,
    changed = 0,
    unknown = 0,
    regions = 0
  const ranges: { start: number; end: number }[] = []
  const comparable = current.length === reference.length
  for (let i = 0; i < n; i++) {
    const k = Math.floor((i * bins) / n)
    if (defined[i]) {
      covered++
      coverage[k]++
    }
    if (comparable && current[i] !== reference[i]) {
      if (!i || current[i - 1] === reference[i - 1]) {
        regions++
        if (regions <= 40) ranges.push({ start: i, end: i + 1 })
      } else if (regions <= 40) ranges[regions - 1].end = i + 1
      changes[k]++
      changed++
      if (!defined[i]) unknown++
    }
  }
  const sum = stats.reduce((a, v) => a + v.mean * (v.up + v.down), 0),
    count = stats.reduce((a, v) => a + v.up + v.down, 0)
  const units = new Set(
    stats.filter((v) => v.up + v.down).map((v) => items[v.index].data.unit ?? ''),
  )
  const mean = units.size === 1 && count ? { value: sum / count, unit: [...units][0] } : undefined
  return {
    mean,
    ranges,
    regions,
    covered,
    coverage,
    changes,
    changed,
    unknown,
    comparable,
    stats,
    issues: report.issues,
    identity: describe(current),
    peerHints: req.external ? describe(reference) : undefined,
    known: known.length,
  }
}
