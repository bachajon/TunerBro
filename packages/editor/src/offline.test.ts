// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from 'vitest'
import { demo } from '../../../fixtures/demo'
import { EditSession, checkItem, cellOffset, dataView } from '../../core/src'
import { decodeRecords } from './image-formats'
import { analyze, describe } from './analysis'
import { discover, candidateItem } from './discovery'
import { aligned, comparisonValue } from './comparison-plot'
import { saveProject, readProject, type Project } from './project'
import {
  cellAt,
  editPattern,
  findBytes,
  mapCsv,
  nextDifference,
  parsePattern,
  transferCopy,
  transferPlan,
} from './local-tools'
import { envelope } from './waveform'

test('Intel HEX and S-record check record integrity and normalize sparse addresses', () => {
  const rec = ':020000040001F9\n:020010000102EB\n:01001400AA41\n:00000001FF'
  expect(decodeRecords(rec)).toEqual({ base: 0x10010, bytes: Uint8Array.of(1, 2, 255, 255, 170) })
  expect(() => decodeRecords(rec, 4)).toThrow(/span/)
  expect(() => decodeRecords(rec.replace('EB', 'EA'))).toThrow(/Checksum/)
  expect(() => decodeRecords(rec.split('\n').slice(0, -1).join('\n'))).toThrow(/end/)
  expect(() => decodeRecords(rec.replace(':00000001FF', ':01001000AA45\n:00000001FF'))).toThrow(
    /Conflicting/,
  )
  expect(decodeRecords('S10510000102E7\nS9030000FC')).toEqual({
    base: 0x1000,
    bytes: Uint8Array.of(1, 2),
  })
  expect(() => decodeRecords('S10510000102E6\nS9030000FC')).toThrow(/Checksum/)
})
function project(): Project {
  const { name, bytes, pack } = demo()
  const original = bytes.slice()
  bytes[0] ^= 128
  bytes[88] ^= 55
  bytes[89] ^= 1
  return {
    name,
    original,
    bytes,
    pack,
    delta: 0,
    base: 0x10000,
    demo: true,
    marks: [{ at: 123, note: 'Example' }],
    comparison: { name: 'Compare', data: original, delta: 0, items: pack.items },
    view: { selected: pack.items[0].id, plane: 0, section: 'hex', corner: 'top-left', offset: 255 },
  }
}
test('project round trip preserves comparison, mapped definition, bytes, notes and one-step undo', async () => {
  const p = project(),
    data = await saveProject(p)
  const q = await readProject(new Blob([new Uint8Array(data)]))
  expect(q.pack).toEqual(p.pack)
  expect(q.comparison?.items).toEqual(p.pack.items)
  expect(q.comparison?.data.every((v, i) => v === p.original[i])).toBe(true)
  expect(q.marks).toEqual(p.marks)
  expect(q.view).toEqual(p.view)
  expect(q.base).toBe(p.base)
  const s = new EditSession(q.original)
  s.commit('Restore', q.edits)
  expect(s.bytes.every((v, i) => v === p.bytes[i])).toBe(true)
  s.undo()
  expect(s.dirty).toBe(false)
  data[500] ^= 1
  await expect(readProject(new Blob([new Uint8Array(data)]))).rejects.toThrow(/integrity/)
  await expect(readProject(new Blob([new Uint8Array(30)]))).rejects.toThrow(/size/)
})
test('reject invalid project metadata before restoring a session', async () => {
  const p = project()
  p.view.offset = p.bytes.length
  await expect(
    saveProject(p).then((data) => readProject(new Blob([new Uint8Array(data)]))),
  ).rejects.toThrow(/project/)
})
test('exact byte edits support wrapped search, overlapping patterns and undo', () => {
  const s = new EditSession(parsePattern('4141 41 42'))
  expect(findBytes(s.bytes, parsePattern('AA', true), 1)).toBe(1)
  expect(findBytes(s.bytes, parsePattern('AAA', true), 1)).toBe(0)
  expect(() => parsePattern('a ff')).toThrow()
  expect(() => editPattern(s.bytes, 0, 1, parsePattern('01'), parsePattern('4141'))).toThrow()
  expect(() => editPattern(s.bytes, 0, 1, parsePattern('0102'), parsePattern('4142'))).toThrow()
  s.commit('Fill', [editPattern(s.bytes, 0, 3, parsePattern('AA BB'))])
  expect([...s.bytes]).toEqual([170, 187, 170, 187])
  expect(nextDifference(s.bytes, s.original, 1, -1)).toBe(0)
  s.undo()
  expect(s.dirty).toBe(false)
})
test('word envelope preserves peaks and endian signedness', () => {
  const data = Uint8Array.of(255, 0, 0, 1, 0, 30, 1, 0)
  expect([...envelope(data, 0, 8, { step: 2, little: false, signed: true }, 2)]).toEqual([
    -256, 1, 30, 256,
  ])
  expect([...envelope(data, 0, 8, { step: 2, little: true, signed: false }, 2)]).toEqual([
    255, 256, 1, 7680,
  ])
  expect([...envelope(data, 0, 8, { step: 4, little: false, signed: false }, 1)]).toEqual([
    0x001e0100, 0xff000001,
  ])
})
test.each([true, false])('header scan at both byte orders (BE %s) and headerless 17x17', (big) => {
  const size = 17
  const words = [
    size,
    size,
    ...Array.from({ length: 34 }, (_, i) => i * 5),
    ...Array.from({ length: size * size }, (_, i) => (i % size) * 10 + Math.floor(i / size) * 5),
  ]
  const bytes = new Uint8Array(words.length * 2)
  words.forEach((n, i) => dataView(bytes).setUint16(i * 2, n, !big))
  const hit = discover({ kind: 'discover', bytes, start: 0, end: bytes.length }).candidates[0]
  expect(hit).toMatchObject({ header: true, offset: 72, big, cols: size, rows: size })
  const m = candidateItem(hit, 0)
  checkItem(m, bytes.length, 0)
  expect(m.id).toBe('')
  const body = bytes.slice(72)
  const other = discover({
    kind: 'discover',
    bytes: body,
    start: 0,
    end: body.length,
    shape: [size, size],
  }).candidates[0]
  expect(other).toMatchObject({ header: false, offset: 0, cols: size, rows: size })
  checkItem(candidateItem(other, 0), body.length, 0)
})
test('coverage deduplicates aliases, counts unmapped changes and excludes guesses', () => {
  const { bytes, pack } = demo(),
    m = pack.items[0],
    current = bytes.slice()
  current[m.data.offset + 1]++
  current[0]++
  const q = analyze({
    kind: 'overview',
    items: [m, { ...m, id: 'alias' }, { ...pack.items[1], origin: 'scan' }],
    current,
    reference: bytes,
    delta: 0,
    referenceDelta: 0,
  })
  expect(q.covered).toBe(m.x.count * m.y.count * 2)
  expect([q.changed, q.unknown, q.known]).toEqual([2, 1, 2])
  expect(q.stats[0]).toMatchObject({ up: 1, count: 1, peak: 8 })
  expect(q.changes.reduce((a, b) => a + b)).toBe(2)
})
test('map offsets, CSV, axes and zero references', () => {
  const { pack, bytes } = demo(),
    m = pack.items[0],
    view = dataView(bytes)
  m.y.descending = true
  expect(cellAt(m, cellOffset(m, 2, 3, 0, -32) + 1, -32)).toEqual([2, 3, 0])
  expect(cellAt(m, m.data.offset - 1, 0)).toBeUndefined()
  m.name = '=bad, "name"'
  expect(mapCsv(view, m, 0, 0)).toContain('\'=bad, ""name""')
  const left = { view, item: m, delta: 0 },
    right = structuredClone(left)
  expect(aligned(left, right)).toBe(true)
  right.item.x.labels![0] += 0.5
  expect(aligned(left, right)).toBe(false)
  expect(comparisonValue('percent', 1, 0, 50)).toBeNaN()
  expect(comparisonValue('percent', -4, -8, 50)).toBe(50)
  expect(comparisonValue('blend', 4, 2, 25)).toBe(2.5)
})
test('transfer requires matching identities and preserves every conflict', () => {
  const stock = new Uint8Array(0x200000)
  stock.set(new TextEncoder().encode('89663-04B31-'.padEnd(17)), 0x100c)
  expect(describe(stock).references[0].at).toBe(0x100c)
  const tune = stock.slice(),
    target = stock.slice()
  tune[9] = tune[100] = tune[200] = 22
  target[100] = 22
  target[202] = 8
  expect(transferPlan(stock, tune, target).map((z) => z.state)).toEqual([
    'ready',
    'already applied',
    'conflict',
  ])
  const copy = transferCopy(stock, tune, target)
  expect([copy[9], copy[100], copy[200], copy[202], target[9]]).toEqual([22, 22, 0, 8, 0])
  tune[0x1016] = 51
  expect(() => transferPlan(stock, tune, stock)).toThrow(/Different/)
})
test('identifier hints have file offsets and comparisons count raw ranges across different definitions', () => {
  const current = new TextEncoder().encode('...EDC17C64 03L 906 018AB 0281012345 SW: 1037123456')
  const q = analyze({
    kind: 'overview',
    items: [],
    referenceItems: [],
    current,
    reference: new Uint8Array(current.length),
    delta: 0,
    referenceDelta: 0,
    external: true,
  })
  expect(q.identity.platform).toBe('Possible Bosch EDC17C64')
  expect(q.identity.references[0].at).toBe(3)
  expect(q.identity.references.map((h) => h.label)).toContain('03L 906 018AB')
  expect(q.ranges).toEqual([{ start: 0, end: current.length }])
  expect(q.peerHints?.references).toHaveLength(0)
})
test('blank files and invalid scan windows produce no promoted definitions', () => {
  const bytes = new Uint8Array(4096)
  expect(discover({ kind: 'discover', bytes, start: 0, end: 4096 }).candidates).toEqual([])
  expect(() => discover({ kind: 'discover', bytes, start: 1, end: 0 })).toThrow()
  expect(() =>
    discover({ kind: 'discover', bytes, start: 1, end: 4096, shape: [30, 65] }),
  ).toThrow()
})
test('project view, overlay and difference calculations preserve intended limits', async () => {
  const p = project()
  p.view.layout = 'full'
  p.view.paired = true
  const file = new Blob([new Uint8Array(await saveProject(p))])
  const copy = await readProject(file)
  expect(copy.view).toEqual(p.view)
  expect(comparisonValue('magnitude', -3, 5, 10)).toBe(8)
  expect(comparisonValue('delta', -3, 5, 10)).toBe(-8)
  expect(comparisonValue('blend', -3, 5, 100)).toBe(-3)
  expect(comparisonValue('blend', -3, 5, 0)).toBe(5)
})
test('raw comparison navigation only visits starts of changed runs and wraps around', () => {
  const a = Uint8Array.of(1, 1, 0, 1, 1, 1, 0, 1),
    b = new Uint8Array(8)
  expect(nextDifference(a, b, 0, 1)).toBe(3)
  expect(nextDifference(a, b, 3, -1)).toBe(0)
  expect(nextDifference(a, b, 0, -1)).toBe(7)
  expect(nextDifference(a, b, 7, 1)).toBe(0)
  expect(nextDifference(a, b.slice(0, 3), 7, -1)).toBe(0)
  expect(nextDifference(a, a, 4, 1)).toBe(-1)
})
