// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import type { Axis, DefinitionPack, MapItem } from '../model'
import { parseXdf, writeXdf } from '../xdf/index'
import {
  builtinFor,
  builtinNamed,
  builtinPacks,
  checkBuiltinLayout,
  itemFits,
  loadBuiltin,
} from './index'
import { families } from '../families'
import { toyotaCalibration } from '../platforms/toyota'
import { axisValue, cellOffset, dataView, formatValue, readCell, readRaw } from '../values'

import { hostCheckout, withHost } from '../../../../fixtures/host'

// These classic-script globals belong to the original host page. Playwright
// evaluates the parity probe on its own loopback origin.
declare const tune: { info: { maps: MapItem[] }; dv: DataView }
declare function tuneOpen(name: string, bytes: ArrayBuffer): Promise<boolean>
declare function tuneAxis(axis: Axis, i: number): number
declare function tuneCell(item: MapItem, plane: number, row: number, col: number): number
declare function tuneFmt(value: number, format: Axis): string
declare function tuneShown(item: MapItem, view: DataView, offset: number): number
declare function tuneText(item: MapItem, value: number): string

const directory = fileURLToPath(new URL('../../packs/', import.meta.url))
const fromPacks = (name: string) => readFile(join(directory, name))
const sizes = [
  [0x200000, 330],
  [0x200000, 330],
  [0x180000, 331],
  [0x200000, 334],
  [0x200000, 334],
  [0x200000, 71],
  [0x200000, 71],
  [0x200000, 71],
  [0x180000, 72],
  [0x140000, 113],
  [0x140000, 113],
  [0x140000, 113],
  [0x140000, 113],
  [0x140000, 117],
  [0x1f0000, 120],
]

it('indexes every shipped XDF and each exact calibration ID once', async () => {
  expect((await readdir(directory)).filter((f) => f.endsWith('.xdf')).sort()).toEqual(
    builtinPacks.map((e) => e.file).sort(),
  )
  expect(new Set(builtinPacks.flatMap((e) => e.calibrations)).size).toBe(19)
  for (const entry of builtinPacks) {
    expect(builtinNamed(entry.file)).toBe(entry)
    for (const id of entry.calibrations) expect(builtinFor(id)).toBe(entry)
  }
  for (const id of ['', '89663-04B31', '89663-04b31-', '89665-04070-'])
    expect(builtinFor(id)).toBeUndefined()
  for (const file of ['../tenere.xdf', 'TENERE.XDF', 'foo'])
    expect(builtinNamed(file)).toBeUndefined()
})

it.each(builtinPacks.map((entry, i) => ({ entry, size: sizes[i][0], count: sizes[i][1] })))(
  'imports every item in $entry.file and round-trips its encodings and geometry',
  async ({ entry, size, count }) => {
    const pack = parseXdf(await fromPacks(entry.file))
    expect(pack.diagnostics).toEqual([])
    expect(pack.regionSize).toBe(size)
    expect(pack.items).toHaveLength(count)
    expect(pack.items.every((item) => itemFits(item, size))).toBe(true)
    expect(parseXdf(writeXdf(pack)).items).toEqual(pack.items)
    expect(checkBuiltinLayout(pack, new Uint8Array(size), entry)).not.toBeNull()
  },
)

function stampHeaders(pack: DefinitionPack, bytes: Uint8Array) {
  const view = dataView(bytes)
  for (const { x, y } of pack.items) {
    if (x.labels || x.bits !== 16) continue
    view.setUint16(x.offset - 4, x.count, !x.big)
    if (!y.labels) view.setUint16(x.offset - 2, y.count, !x.big)
  }
}

function imageWithIdentity(pack: DefinitionPack, calibration: string) {
  const bytes = new Uint8Array(pack.regionSize!)
  bytes.set(new TextEncoder().encode(calibration.padEnd(17)), 0x100c)
  bytes.set(bytes.subarray(0x1000, 0x1024), bytes.length - 36)
  return bytes
}

it.each(builtinPacks.filter((e) => e.platform === 'toyota'))(
  'checks every registered ID against real definition headers in a synthetic $file image',
  async (entry) => {
    const pack = parseXdf(await fromPacks(entry.file))
    for (const calibration of entry.calibrations) {
      const bytes = imageWithIdentity(pack, calibration)
      expect(builtinFor(toyotaCalibration(bytes))).toBe(entry)
      expect(checkBuiltinLayout(pack, bytes)).toMatch(/table headers differ/)
      stampHeaders(pack, bytes)
      expect(checkBuiltinLayout(pack, bytes)).toBeNull()
      expect((await loadBuiltin(entry, fromPacks, bytes)).items).toHaveLength(pack.items.length)
    }
  },
)

for (const kind of ['toyota', 'yamaha'] as const) {
  it.skipIf(!hostCheckout(kind))(
    'matches every shipped XDF byte for byte with the ' + kind + ' host asset',
    async () => {
      for (const entry of builtinPacks.filter((e) => e.platform === kind)) {
        const source = join(
          hostCheckout(kind)!,
          'internal/tune',
          kind === 'toyota' ? 'xdfs' : '',
          entry.file,
        )
        expect(
          Buffer.compare(await fromPacks(entry.file), await readFile(source)),
          entry.file,
        ).toBe(0)
      }
    },
  )
}

it.skipIf(!hostCheckout('toyota'))(
  'matches every Toyota family member, selector and overlay style against Go',
  async () => {
    type SourceFamily = {
      name: string
      overlay?: number[]
      dims: { name: string; options: string[] }[]
      members: { id: string; values: number[]; group: number; dashed?: boolean }[]
    }
    await withHost('toyota', async (post) => {
      for (const entry of builtinPacks.filter((e) => e.platform === 'toyota')) {
        const pack = parseXdf(await fromPacks(entry.file))
        const bytes = imageWithIdentity(pack, entry.calibrations[0])
        stampHeaders(pack, bytes)
        const { builtin } = (await (await post('/api/tune/open', bytes)).json()) as {
          builtin: {
            applies: boolean
            definition: { maps: { id: string; name: string }[] }
            families?: SourceFamily[]
          }
        }
        expect(builtin.applies, entry.file).toBe(true)
        const titles = new Map(builtin.definition.maps.map((m) => [m.id, m.name]))
        const source = (builtin.families ?? []).map((f) => ({
          name: f.name.split(' (')[0],
          dims: f.dims.map((d) => d.name),
          options: f.dims.map((d) => d.options),
          overlay: f.overlay,
          members: f.members.map((m) => [
            titles.get(m.id),
            m.values.map((v, i) => f.dims[i].options[v]),
            m.group,
            !!m.dashed,
          ]),
        }))
        const native = families(pack.items).map((f) => ({
          name: f.name,
          dims: f.dims,
          options: f.options,
          overlay: f.overlay,
          members: f.members.map((m) => [m.item.name, m.coords, m.group, m.dashed]),
        }))
        expect(native, entry.file).toEqual(source)
      }
    })
  },
  120_000,
)

function fixture() {
  const image = new Uint8Array(0x20000)
  const v = dataView(image)
  const words = (at: number, values: number[]) =>
    values.forEach((w, i) => v.setUint16(at + 2 * i, w, true))
  const fixed = (count: number): Axis => ({
    bits: 16,
    count,
    labels: Array.from({ length: count }, (_, i) => i),
    offset: 0,
    stride: 2,
  })
  const stored = (offset: number, count: number, stride = 2): Axis => ({
    offset,
    count,
    stride,
    bits: 16,
  })
  const table = (id: string, x: Axis, y: Axis, offset: number): MapItem => ({
    id,
    name: id,
    origin: 'xdf',
    kind: 'table',
    x,
    y,
    address: offset,
    data: { bits: 16, offset, colStride: 2, rowStride: 2 * x.count },
  })
  words(0x1000, [5, 0])
  words(0x2000, [4, 3, 7])
  words(0x3000, [4, 3, 2, 0])
  words(0x6000, [3, 2])
  const items = [
    table('curve', stored(0x1004, 5), fixed(1), 0x100e),
    table('surface', stored(0x2006, 4), stored(0x200e, 3, 10), 0x2010),
    table('plane', stored(0x3008, 4), stored(0x3010, 3), 0x301a),
    table('unsigned', stored(0x6004, 3), stored(0x600a, 2, 8), 0x600c),
  ]
  const pack: DefinitionPack = { version: 1, name: 'test.xdf', items, regionSize: image.length }
  return { image, pack }
}

it('checks all four Toyota header layouts including shifted data and big-endian curves', () => {
  const { image, pack } = fixture()
  expect(checkBuiltinLayout(pack, image)).toBeNull()
  for (const [n, mismatch] of [
    [2, 2],
    [-2, 2],
    [4, 3],
    [-4, 3],
    [8, 4],
    [-8, 4],
  ]) {
    const moved = new Uint8Array(image.length)
    if (n > 0) moved.set(image.subarray(0, -n), n)
    else moved.set(image.subarray(-n))
    expect(checkBuiltinLayout(pack, moved)).toMatch(`${mismatch} of 4 table headers differ`)
  }
  pack.items[0].x.big = true
  expect(checkBuiltinLayout(pack, image)).toMatch('1 of 4')
  dataView(image).setUint16(0x1000, 5, false)
  expect(checkBuiltinLayout(pack, image)).toBeNull()
  expect(checkBuiltinLayout(pack, image.subarray(1))).toMatch('131071 bytes')
  pack.items[0].data.offset = image.length - 1
  expect(checkBuiltinLayout(pack, image)).toMatch('1 of 4 items')
  pack.items = []
  expect(checkBuiltinLayout(pack, image)).toMatch('no table header')
  delete pack.regionSize
  expect(checkBuiltinLayout(pack, image)).toMatch('no image size')
})

it('shares concurrent asset reads, retries failed reads and isolates editable copies', async () => {
  const { image, pack } = fixture()
  const entry = builtinPacks[0]
  const xml = writeXdf(pack)
  let reads = 0
  const read = async () => {
    if (++reads === 1) throw new Error('Temporary read error')
    return xml
  }
  await expect(loadBuiltin(entry, read, image)).rejects.toThrow('Temporary read error')
  const [a, b] = await Promise.all([
    loadBuiltin(entry, read, image),
    loadBuiltin(entry, read, image),
  ])
  expect(reads).toBe(2)
  a.items[0].data.offset++
  expect(a.items[0].data.offset).not.toBe(b.items[0].data.offset)
  await expect(loadBuiltin(entry, read, new Uint8Array(image.length))).rejects.toThrow(
    'headers differ',
  )
})

const local = process.env.TUNERBRO_IMAGES
async function imageByDefinition(file: string) {
  const files = await readdir(local!, { recursive: true })
  const xdf = files.find((p) => basename(p) === file)
  if (!xdf) throw new Error(`Missing local definition ${file}`)
  const folder = join(local!, xdf, '..')
  const bin = (await readdir(folder)).find((n) => n.endsWith('.bin'))
  if (!bin) throw new Error(`Missing image paired with ${file}`)
  return readFile(join(folder, bin))
}

describe.skipIf(!local)('local reference applicability', () => {
  it('accepts only the correct Toyota definition and refuses shifted headers', async () => {
    const file = '89663-04B31-04B33.xdf'
    const image = await imageByDefinition(file)
    for (const entry of builtinPacks) {
      if (entry.file === file) {
        const loaded = await loadBuiltin(entry, fromPacks, image)
        expect(loaded.items).toHaveLength(330)
        expect(loaded.items.every((item) => item.origin === 'builtin')).toBe(true)
        for (const distance of [-8, -6, -4, -2, 2, 4, 6, 8]) {
          const moved = Uint8Array.from(image)
          moved.copyWithin(0x4000 + Math.max(distance, 0), 0x4000 + Math.max(-distance, 0))
          expect(checkBuiltinLayout(loaded, moved)).toMatch(/headers differ/)
        }
      } else await expect(loadBuiltin(entry, fromPacks, image)).rejects.toThrow()
    }
  })
  it('addresses the same Yamaha map and fan thresholds in plain and full flash shapes', async () => {
    const entry = builtinFor('BRL-8591A-10')!
    const plain = await imageByDefinition(entry.file)
    const full = new Uint8Array(0x200000)
    full.set(plain, 0x10000)
    for (const [bytes, delta] of [
      [plain, 0],
      [full, 0x10000],
    ] as const) {
      const pack = await loadBuiltin(entry, fromPacks, bytes)
      const etv = pack.items.find((m) => m.name === 'ETV / Mode 1 / Gear 0')!
      expect(pack.items).toHaveLength(122)
      expect(pack.items.slice(-2).map((m) => m.category)).toEqual(['Cooling', 'Cooling'])
      expect(etv).toMatchObject({
        address: 0x1adc64,
        x: { count: 30 },
        y: { count: 30 },
        category: 'Other Maps',
      })
      const v = dataView(bytes)
      const points = Array.from({ length: 12 }, (_, i) =>
        readRaw(v, etv.data, cellOffset(etv, 0, i, 0, delta)),
      )
      expect(points).toEqual([0, 2, 3, 5, 7, 8, 9, 9, 9, 9, 9, 12])
      for (let r = 0; r < 30; r++) {
        const values = Array.from({ length: 30 }, (_, c) =>
          readCell(v, etv, cellOffset(etv, r, c, 0, delta)),
        )
        expect(values.every((n, i) => i === 0 || n >= values[i - 1])).toBe(true)
      }
      const wrong = Uint8Array.from(bytes)
      wrong[delta + 0x1efd08] ^= 1
      expect(checkBuiltinLayout(pack, wrong, { platform: 'yamaha' })).toMatch(/marker/)
    }
  })
})

// Only digests of the displayed numbers leave the browser. Private inputs stay in
// memory on loopback and failure output contains item names, never image bytes.
for (const kind of ['toyota', 'yamaha'] as const) {
  it.skipIf(!local || !hostCheckout(kind))(
    `matches every displayed axis and cell on the original ${kind} Tune page`,
    async () => {
      const entry = builtinFor(kind === 'toyota' ? '89663-04B31-' : 'BRL-8591A-10')!
      const bytes = await imageByDefinition(entry.file)
      const pack = await loadBuiltin(entry, fromPacks, bytes)
      const view = dataView(bytes)
      const expected = new Map<string, string>()
      for (const m of pack.items) {
        // YamaFlash omits the scalar nested inside XDFAXIS z. Verify its raw
        // value directly from its documented 16-bit little-endian location.
        if (kind === 'yamaha' && m.name === 'Top-speed limiter (raw)') {
          expect(readCell(view, m, cellOffset(m, 0, 0)) === view.getUint16(0x11e8c2, true)).toBe(
            true,
          )
          continue
        }
        const strings: string[] = []
        for (const a of [m.x, m.y]) {
          for (let i = 0; i < a.count; i++) strings.push(formatValue(a, axisValue(view, a, i)))
        }
        for (let r = 0; r < m.y.count; r++) {
          for (let c = 0; c < m.x.count; c++) {
            const address = cellOffset(m, r, c)
            const val = readCell(view, m, address)
            strings.push(
              String(address),
              m.kind === 'flag' ? (val ? 'On' : 'Off') : formatValue(m.data, val),
            )
          }
        }
        expected.set(m.name, createHash('sha256').update(strings.join('|')).digest('hex'))
      }
      await withHost(kind, async (post) => {
        const response = await post('/api/tune/open', bytes)
        const base = new URL('/', response.url).href
        const opened = await response.json()
        expect(
          kind === 'toyota'
            ? opened.builtin?.items === pack.items.length
            : opened.maps?.length >= expected.size,
        ).toBe(true)
        const { chromium } = await import('playwright')
        const browser = await chromium.launch()
        try {
          const page = await browser.newPage()
          const origin = new URL(base).origin
          await page.route('**/*', (route) =>
            new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
          )
          await page.goto(base)
          const results = await page.evaluate(
            async ({ data, names }) => {
              const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0))
              if (!(await tuneOpen('local-reference.bin', bytes.buffer)))
                throw new Error('Host Tune page refused the image')
              const out: [string, string][] = []
              for (const name of names) {
                const m = tune.info.maps.find((item) => item.name === name)
                if (!m) {
                  out.push([name, 'missing'])
                  continue
                }
                const strings: string[] = []
                for (const a of [m.x, m.y]) {
                  for (let i = 0; i < a.count; i++) strings.push(tuneFmt(tuneAxis(a, i), a))
                }
                for (let r = 0; r < m.y.count; r++) {
                  for (let c = 0; c < m.x.count; c++) {
                    const at = tuneCell(m, 0, r, c)
                    strings.push(String(at), tuneText(m, tuneShown(m, tune.dv, at)))
                  }
                }
                const digest = await crypto.subtle.digest(
                  'SHA-256',
                  new TextEncoder().encode(strings.join('|')),
                )
                out.push([
                  name,
                  Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join(
                    '',
                  ),
                ])
              }
              return out
            },
            { data: bytes.toString('base64'), names: [...expected.keys()] },
          )
          const mismatches = results
            .filter(([name, digest]) => expected.get(name) !== digest)
            .map(([name]) => name)
          expect(mismatches).toEqual([])
        } finally {
          await browser.close()
        }
      })
    },
    120_000,
  )
}
