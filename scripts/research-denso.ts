// SPDX-License-Identifier: AGPL-3.0-or-later
// Read-only reproduction of the two stock-image experiments in docs/rh850-map-discovery.md.
import { readFileSync } from 'node:fs'
import { scan } from '../packages/core/src/scanner'
import { parseXdf } from '../packages/core/src/xdf'
import type { MapItem } from '../packages/core/src/model'

function compareScanner(image: Buffer, items: MapItem[]) {
  const candidates = scan(image, '')
  const tables = items.filter((m) => m.kind === 'table')
  const matches = tables.filter((m) =>
    candidates.some(
      (c) =>
        m.data.offset === c.data.offset &&
        m.x.count === c.x.count &&
        m.y.count === c.y.count &&
        (m.z?.count ?? 1) === (c.z?.count ?? 1),
    ),
  )
  return {
    definedTables: tables.length,
    candidates: candidates.length,
    matchingStartsAndDimensions: matches.length,
  }
}

function compareResponseFamily(image: Buffer, items: MapItem[]) {
  const cols = 30,
    rows = 30
  const stride = cols * 2
  const starts = items
    .filter((m) => m.name.startsWith('ETV /') && m.x.count === cols && m.y.count === rows)
    .map((m) => m.data.offset)
  if (!starts.length)
    throw Error('This benchmark needs the matching Ténéré response-family definition.')
  const risingRows = new Set<number>()
  for (let start = 0; start + stride <= image.length; start += 2) {
    if (image.readUInt16LE(start) !== 0 || image.readUInt16LE(start + stride - 2) === 0) continue
    let previous = 0
    let column = 1
    for (; column < cols; column++) {
      const value = image.readUInt16LE(start + column * 2)
      if (value < previous) break
      previous = value
    }
    if (column === cols) risingRows.add(start)
  }
  const candidates = new Set<number>()
  for (const start of risingRows) {
    let row = 1
    while (row < rows && risingRows.has(start + row * stride)) row++
    if (row === rows) candidates.add(start)
  }
  const known = new Set(starts)
  const matched = starts.filter((start) => candidates.has(start)).length
  const inside = [...candidates].filter(
    (start) =>
      !known.has(start) && starts.some((base) => start > base && start < base + stride * rows),
  ).length
  // Count overlapping hits too. A repeated surface can match at an interior row.
  function exactMatches(seed: number) {
    const surface = image.subarray(seed, seed + stride * rows)
    let definedStarts = 0,
      otherStarts = 0
    let hit = image.indexOf(surface)
    while (hit !== -1) {
      if (known.has(hit)) definedStarts++
      else otherStarts++
      hit = image.indexOf(surface, hit + 1)
    }
    return { definedStarts, otherStarts }
  }
  function seed(name: string) {
    const item = items.find((m) => m.name === name)
    if (!item) throw Error('Missing seed ' + name)
    return exactMatches(item.data.offset)
  }
  return {
    definedStarts: known.size,
    candidates: candidates.size,
    matched,
    otherStartsInsideFamily: inside,
    otherStartsOutsideFamily: candidates.size - matched - inside,
    exactMode1Gear0: seed('ETV / Mode 1 / Gear 0'),
    exactMode3Gear0: seed('ETV / Mode 3 / Gear 0'),
  }
}

const args = process.argv.slice(2)
if (args.length !== 4)
  throw Error('Usage: tsx scripts/research-denso.ts TACOMA.bin TACOMA.xdf TENERE.bin TENERE.xdf')
const [tacoma, toyotaXdf, tenere, yamahaXdf] = args.map((path) => readFileSync(path))
const yamahaItems = parseXdf(yamahaXdf).items
console.log(
  JSON.stringify(
    {
      tacoma: compareScanner(tacoma, parseXdf(toyotaXdf).items),
      tenere: compareScanner(tenere, yamahaItems),
      tenereResponse: compareResponseFamily(tenere, yamahaItems),
    },
    null,
    2,
  ),
)
