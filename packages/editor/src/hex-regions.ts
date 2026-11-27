// SPDX-License-Identifier: AGPL-3.0-or-later
import type { MapItem } from '../../core/src/model'

export type ByteRole = 'header' | 'axis' | 'data'
type Repeat = { count: number; stride: number }
interface Region {
  item: MapItem
  role: ByteRole
  offset: number
  width: number
  end: number
  repeats: Repeat[]
}

/** Store geometry, not one owner per image byte. Adjacent elements coalesce. */
export function hexRegions(items: MapItem[], delta: number): Region[] {
  const regions: Region[] = []
  function add(
    item: MapItem,
    role: ByteRole,
    start: number,
    width: number,
    repeats: Repeat[] = [],
  ) {
    const runs: Repeat[] = []
    for (const r of repeats.filter((r) => r.count > 1).sort((a, b) => a.stride - b.stride)) {
      if (!r.stride) continue
      if (!runs.length && r.stride <= width) width += (r.count - 1) * r.stride
      else runs.push(r)
    }
    const offset = start + delta
    const end = runs.reduce((n, r) => n + (r.count - 1) * r.stride, offset + width)
    regions.push({ item, role, offset, width, end, repeats: runs.reverse() })
  }
  // Explicit definitions take ownership wherever they overlap a scan.
  const ordered = [...items].sort(
    (a, b) => Number(a.origin !== 'scan') - Number(b.origin !== 'scan'),
  )
  for (const m of ordered) {
    if (m.end && !m.x.labels && m.x.offset > m.address)
      add(m, 'header', m.address, m.x.offset - m.address)
    for (const a of [m.x, m.y, m.z]) {
      if (a && !a.labels)
        add(m, 'axis', a.offset, a.bits / 8, [{ count: a.count, stride: a.stride }])
    }
    add(m, 'data', m.data.offset, m.data.bits / 8, [
      { count: m.x.count, stride: m.data.colStride },
      { count: m.y.count, stride: m.data.rowStride },
      { count: m.z?.count ?? 1, stride: m.data.planeStride ?? 0 },
    ])
  }
  return regions
}

/** Visit only the repeated runs that intersect the visible window. */
export function visibleOwners(regions: Region[], start: number, end: number) {
  const owners = Array<Region | undefined>(Math.max(0, end - start)).fill(undefined)
  for (const region of regions) {
    if (region.offset >= end || region.end <= start) continue
    function fill(offset: number, length: number, depth: number) {
      const step = region.repeats[depth]
      if (!step) {
        owners.fill(
          region,
          Math.max(0, offset - start),
          Math.min(owners.length, offset + length - start),
        )
        return
      }
      const innerLength = length - (step.count - 1) * step.stride
      const first = Math.max(0, Math.floor((start - offset - innerLength) / step.stride) + 1)
      const last = Math.min(step.count, Math.ceil((end - offset) / step.stride))
      for (let i = first; i < last; i++) fill(offset + i * step.stride, innerLength, depth + 1)
    }
    fill(region.offset, region.end - region.offset, 0)
  }
  return owners
}
