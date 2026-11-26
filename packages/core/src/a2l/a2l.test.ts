// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseXdf } from '../xdf'
import type { DefinitionPack } from '../model'
import {
  axisValue,
  cellOffset,
  dataView,
  formatValue,
  rawForCell,
  readCell,
  shown,
} from '../values'
import { exportA2l, matchesA2lEpk, parseA2l } from './index'

const fixtures = fileURLToPath(new URL('../../../../fixtures/a2l/', import.meta.url))
const source = readFileSync(fixtures + 'instrument.a2l', 'utf8')
const paddedTable: DefinitionPack = {
  version: 1,
  name: 'Padded map example',
  items: [
    {
      id: 'grid',
      name: 'Bench grid',
      address: 16,
      kind: 'table',
      origin: 'user',
      x: { bits: 8, offset: 0, stride: 0, count: 3, labels: [100, 200, 300], unit: 'rpm' },
      y: {
        bits: 8,
        offset: 0,
        stride: 0,
        count: 2,
        labels: [0, 80],
        labelText: [null, 'Run'],
        unit: '%',
      },
      data: { bits: 16, big: true, digits: 1, scale: 0.5, offset: 16, colStride: 2, rowStride: 8 },
    },
  ],
}

it('preserves fixed axes, row padding and each data address when exchanging a padded map', () => {
  const { text, diagnostics } = exportA2l(paddedTable, { addressOffset: 0x4000 })
  expect(diagnostics.join(' ')).toContain('2 single-row maps')
  const { items, diagnostics: warnings } = parseA2l(text, { addressOffset: -0x4000 })
  expect(warnings).toEqual([])
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({
    name: 'Bench grid',
    address: 16,
    x: { count: 3, labels: [100, 200, 300], unit: 'rpm' },
    y: { count: 2, labels: [0, 80], labelText: [null, 'Run'], unit: '%' },
    data: { bits: 16, big: true, scale: 0.5, offset: 16, colStride: 2, rowStride: 8 },
  })
  expect([0, 1].flatMap((r) => [0, 1, 2].map((c) => cellOffset(items[0], r, c)))).toEqual([
    16, 18, 20, 24, 26, 28,
  ])
  const standalone = parseA2l(text.replaceAll('"tunerbro.padded-row"', '"independent rows"'))
  expect(standalone.items.map((m) => [m.x.count, m.y.count, m.data.offset])).toEqual([
    [3, 1, 0x4010],
    [3, 1, 0x4018],
  ])
})

it('retains separate padded rows when a member disagrees on axes, spacing or group size', () => {
  const { text } = exportA2l(paddedTable)
  for (const changed of [
    text.replace('FIX_AXIS_PAR_LIST 100 200 300', 'FIX_AXIS_PAR_LIST 100 201 300'),
    text.replace('MAP 0x18', 'MAP 0x16'),
    text.replace('"tunerbro.padded-row"', '"ordinary row"'),
  ]) {
    const result = parseA2l(changed)
    expect(result.items).toHaveLength(2)
    expect(result.diagnostics.join(' ')).toMatch(/retained individual row maps/)
  }
})

const includes = {
  'instrument-methods.a2l': readFileSync(fixtures + 'instrument-methods.a2l', 'utf8'),
}
function synthetic() {
  const image = new Uint8Array(0x200)
  image.set(Buffer.from('BENCH1'))
  image.set([4, 7, 10], 0x10)
  image.set([2, 0xff, 0, 3, 0, 7, 0, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6], 0x20)
  image[0x40] = 0b10101001
  const pack = parseA2l(source, { image, addressOffset: -0x4000, includes })
  return { image, pack, byId: (id: string) => pack.items.find((m) => m.id === id)! }
}
describe('A2L import', () => {
  it('resolves aligned, dynamic and common axes and column-major big-endian data', () => {
    const { image, pack, byId } = synthetic()
    expect(pack.diagnostics).toEqual(['Skipped 1 IF_DATA block(s)'])
    expect(pack.items).toHaveLength(10)
    expect(pack.segments[0]).toMatchObject({ address: 0, size: 0x200, name: 'Parameters' })
    expect(matchesA2lEpk(pack, image)).toBe(true)
    expect(matchesA2lEpk(pack, image, 1)).toBe(false)
    const m = byId('Gain')
    expect(m).toMatchObject({
      name: 'Gain_Surface',
      category: 'Control / Output',
      limits: [-10, 30],
      extendedLimits: [-20, 40],
      x: { count: 2, offset: 0x22, stride: 2 },
      y: { count: 3, offset: 0x10, stride: 1 },
      data: { offset: 0x26, colStride: 6, rowStride: 2, big: true, digits: 2 },
    })
    expect(axisValue(dataView(image), m.x, 1)).toBe(7)
    expect(axisValue(dataView(image), m.y, 2)).toBe(10)
    expect(readCell(dataView(image), m, cellOffset(m, 1, 1))).toBe(9)
    expect(rawForCell(m, 300, 0)).toBe(16)
  })
  it('imports named, rational, interpolated, discrete and algebraic conversions', () => {
    const { image, byId } = synthetic()
    const bits = byId('Shift')
    expect(readCell(dataView(image), bits, 0x40)).toBe(2)
    expect(rawForCell(bits, 1, image[0x40])).toBe(0b10011001)
    expect(formatValue(byId('State').data, 4)).toBe('High')
    expect(formatValue(byId('Flags').data, 3)).toBe('Hold')
    expect(shown(byId('Spacing').data, 1)).toBe(10)
    expect(shown(byId('Dist').data, 1)).toBeNaN()
    expect(shown(byId('Listed').data, 4)).toBe(7)
    expect(byId('Spacing').x.labels).toEqual([1, 5, 9])
    expect(byId('Dist').x.labels).toEqual([3, 9, 15])
    expect(byId('Listed').x.labels).toEqual([1, 4.5, 9])
    expect(byId('Serial')).toMatchObject({ kind: 'ascii', x: { count: 8 } })
    expect(byId('Grid')).toMatchObject({ x: { count: 5 }, y: { count: 3 } })
    expect(byId('Temperature')).toMatchObject({ kind: 'measurement', readOnly: 'A2L measurement' })
  })
  it('never substitutes maximum counts or direct addresses for unknown layouts', () => {
    const missing = parseA2l(source, { includes, addressOffset: -0x4000 })
    expect(missing.items.map((m) => m.id)).not.toContain('Gain')
    expect(missing.diagnostics.join(' ')).toMatch(/open the image/i)
    const ptr = parseA2l(source.replace('SWORD COLUMN_DIR DIRECT', 'SWORD COLUMN_DIR PWORD'), {
      ...synthetic(),
      addressOffset: -0x4000,
      includes,
    })
    expect(ptr.diagnostics.join(' ')).toMatch(/indirect/)
    expect(ptr.items.map((m) => m.id)).not.toContain('Gain')
  })
  it('keeps quoted block markers and relative includes separate from A2L structure', () => {
    const nested = '/include "parts/m.a2l"'
    const pack = parseA2l(nested, {
      includes: {
        'parts/m.a2l': source.replace('"Calibration laboratory"', '"/end"'),
        'parts/instrument-methods.a2l': includes['instrument-methods.a2l'],
      },
    })
    expect(pack.name).toBe('/end')
    expect(() => parseA2l(source)).toThrow(/include/)
    expect(() => parseA2l(nested, { includes: { 'parts/m.a2l': '/include "m.a2l"' } })).toThrow(
      /Circular/,
    )
    expect(() => parseA2l('/begin PROJECT broken /end MODULE')).toThrow(/unexpected/)
    expect(() => parseA2l('/* unfinished')).toThrow(/unterminated/)
    expect(() => parseA2l(source, { includes, cancelled: () => true })).toThrow(/cancelled/)
  })
  it('preserves imported data when exchanged with an address offset', () => {
    const { pack, image } = synthetic()
    const converted = exportA2l(pack, { addressOffset: 0x4000 })
    const loaded = parseA2l(converted.text, { addressOffset: -0x4000 })
    expect(loaded.diagnostics).toEqual([])
    expect(loaded.items).toHaveLength(pack.items.length)
    expect(matchesA2lEpk(loaded, image)).toBe(true)
    for (const m of pack.items) {
      const b = loaded.items.find((it) => it.name === m.name)!
      expect(b, m.name).toBeDefined()
      expect([b.data.offset, b.x.count, b.y.count, b.kind]).toEqual([
        m.data.offset,
        m.x.count,
        m.y.count,
        m.kind,
      ])
      for (let y = 0; y < m.y.count; y++)
        for (let x = 0; x < m.x.count; x++) {
          const at = cellOffset(m, y, x)
          expect(cellOffset(b, y, x)).toBe(at)
          expect(readCell(dataView(image), b, at)).toBe(readCell(dataView(image), m, at))
        }
    }
  })
})

const packs = fileURLToPath(new URL('../../packs/', import.meta.url))
const syntheticImage = new Uint8Array(0x200000)
for (let i = 0; i < syntheticImage.length; i++) syntheticImage[i] = (i * 37 + (i >>> 8) * 13) & 255
const view = dataView(syntheticImage)
describe('portable A2L from shipped definitions', () => {
  for (const file of readdirSync(packs)
    .filter((f) => f.endsWith('.xdf'))
    .sort()) {
    it(file, () => {
      const source = parseXdf(readFileSync(packs + file))
      const addressOffset = file === 'tenere.xdf' ? 0x10000 : 0
      const { text } = exportA2l(source, { addressOffset })
      const result = parseA2l(text, { addressOffset: -addressOffset })
      expect(result.diagnostics).toEqual([])
      expect(result.items).toHaveLength(source.items.length)
      if (file === 'tenere.xdf') expect(text).toMatch(/0x1BDC64\b/)
      for (let i = 0; i < source.items.length; i++) {
        const a = source.items[i],
          b = result.items[i]
        expect([b.name, b.address, b.data.offset, b.kind, b.x.count, b.y.count]).toEqual([
          a.name,
          a.address,
          a.data.offset,
          a.kind,
          a.x.count,
          a.y.count,
        ])
        for (const key of ['x', 'y'] as const) {
          for (let j = 0; j < a[key].count; j++) {
            if (!Object.is(axisValue(view, a[key], j), axisValue(view, b[key], j)))
              throw Error(a.name + ' ' + key + ' axis point ' + j)
          }
        }
        for (let y = 0; y < a.y.count; y++)
          for (let x = 0; x < a.x.count; x++) {
            const off = cellOffset(a, y, x)
            if (
              off !== cellOffset(b, y, x) ||
              !Object.is(readCell(view, a, off), readCell(view, b, off))
            )
              throw Error(a.name + ' cell ' + x + ',' + y)
          }
      }
    })
  }
})

it('reads alternating Y keys and rows in the order given by the layout positions', () => {
  const image = Uint8Array.of(100, 0, 7, 0, 8, 0, 200, 0, 10, 0, 12, 0, 232, 3, 11, 0, 13, 0)
  const block = `/begin PROJECT Bench "" /begin MODULE ECU ""
    /begin RECORD_LAYOUT Interleaved AXIS_PTS_Y 1 UWORD INDEX_INCR DIRECT FNC_VALUES 2 UWORD ALTERNATE_WITH_Y DIRECT /end RECORD_LAYOUT
    /begin CHARACTERISTIC Load "" MAP 0 Interleaved 0 NO_COMPU_METHOD 0 100
      /begin AXIS_DESCR FIX_AXIS NO_INPUT_QUANTITY NO_COMPU_METHOD 2 0 10 FIX_AXIS_PAR_DIST 0 10 2 /end AXIS_DESCR
      /begin AXIS_DESCR STD_AXIS NO_INPUT_QUANTITY NO_COMPU_METHOD 3 0 1200 /end AXIS_DESCR
    /end CHARACTERISTIC /end MODULE /end PROJECT`
  const m = parseA2l(block).items[0]
  const v = dataView(image)
  expect([0, 1, 2].map((i) => axisValue(v, m.y, i))).toEqual([100, 200, 1000])
  const offsets = [2, 4, 8, 10, 14, 16]
  expect(offsets.map((_, i) => cellOffset(m, Math.floor(i / 2), i % 2))).toEqual(offsets)
  expect(offsets.map((at) => readCell(v, m, at))).toEqual([7, 8, 10, 12, 11, 13])
  const reversed = block
    .replace('AXIS_PTS_Y 1', 'AXIS_PTS_Y 2')
    .replace('FNC_VALUES 2', 'FNC_VALUES 1')
  const after = parseA2l(reversed).items[0]
  expect([0, 1, 2].map((n) => after.y.offset + n * after.y.stride)).toEqual([4, 10, 16])
  expect(offsets.map((_, i) => cellOffset(after, Math.floor(i / 2), i % 2))).toEqual([
    0, 2, 6, 8, 12, 14,
  ])
  for (const definition of [block, reversed]) {
    for (const swap of [false, true]) {
      const fixture = swap
        ? definition
            .replaceAll('WITH_Y', 'WITH_X')
            .replaceAll('PTS_Y', 'PTS_X')
            .replace(
              /(\/begin AXIS_DESCR FIX_AXIS[^]*?\/end AXIS_DESCR)(\s*)(\/begin AXIS_DESCR STD_AXIS[^]*?\/end AXIS_DESCR)/,
              '$3$2$1',
            )
        : definition
      const original = parseA2l(fixture)
      const exchanged = exportA2l(original)
      expect(exchanged.diagnostics).toEqual([])
      const again = parseA2l(exchanged.text).items[0]
      const points = swap ? again.x : again.y
      const keyFirst = definition === block
      expect([0, 1, 2].map((i) => points.offset + points.stride * i)).toEqual(
        keyFirst ? [0, 6, 12] : [4, 10, 16],
      )
      const data = [0, 1, 2, 3, 4, 5].map((i) =>
        cellOffset(again, swap ? i % 2 : Math.floor(i / 2), swap ? Math.floor(i / 2) : i % 2),
      )
      expect(data).toEqual(keyFirst ? offsets : [0, 2, 6, 8, 12, 14])
    }
  }
})

it('selects an image-sized segment only when explicitly enabled', () => {
  const { image } = synthetic()
  const auto = parseA2l(source, { includes, image, mapSingleSegment: true })
  expect(auto.recommendedFileOffset).toBe(-0x4000)
  expect(auto.items.find((m) => m.id === 'Gain')?.data.offset).toBe(0x4026)
  const manual = parseA2l(source, { includes, image, imageDelta: -0x4000 })
  expect(manual.recommendedFileOffset).toBeUndefined()
  expect(manual.items.find((m) => m.id === 'Gain')?.data.offset).toBe(0x4026)
  const extra = source.replace(
    '/end MOD_PAR',
    '/begin MEMORY_SEGMENT Other "" DATA FLASH INTERN 0x5000 0x200 -1 -1 -1 -1 -1 /end MEMORY_SEGMENT /end MOD_PAR',
  )
  expect(
    parseA2l(extra, { includes, image, mapSingleSegment: true }).recommendedFileOffset,
  ).toBeUndefined()
})

it('preserves declared axis shapes and data for CUBOID, CUBE_4 and CUBE_5', () => {
  for (const count of [3, 4, 5]) {
    const shape = ['CUBOID', 'CUBE_4', 'CUBE_5'][count - 3]
    const axes = Array.from(
      { length: count },
      (_, i) =>
        `/begin AXIS_DESCR FIX_AXIS NO_INPUT_QUANTITY NO_COMPU_METHOD 2 0 9 FIX_AXIS_PAR_DIST ${i} 1 2 /end AXIS_DESCR`,
    ).join('\n')
    const text = `/begin PROJECT P "" /begin MODULE M "" /begin RECORD_LAYOUT R FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT
      /begin CHARACTERISTIC Dimensions "" ${shape} 32 R 0 NO_COMPU_METHOD 0 255 ${axes} /end CHARACTERISTIC /end MODULE /end PROJECT`
    const p = parseA2l(text),
      m = p.items[0]
    expect(m.z?.count).toBe(2 ** (count - 2))
    expect(cellOffset(m, 1, 1, m.z!.count - 1)).toBe(32 + 2 ** count - 1)
    const external = exportA2l(p).text
    expect(external).toContain(' ' + shape + ' ')
    expect(parseA2l(external).items[0].z?.count).toBe(m.z?.count)
  }
})

it('rejects duplicated byte order and treats quoted optional values as data', () => {
  const doc = (fields: string) => `/begin PROJECT P "" /begin MODULE M ""
    /begin RECORD_LAYOUT R FNC_VALUES 1 UWORD ROW_DIR DIRECT /end RECORD_LAYOUT
    /begin CHARACTERISTIC V "" VALUE 0 R 0 NO_COMPU_METHOD 0 100 ${fields} /end CHARACTERISTIC
    /end MODULE /end PROJECT`
  const duplicate = parseA2l(doc('BYTE_ORDER MSB_FIRST BYTE_ORDER MSB_LAST'))
  expect(duplicate.items).toHaveLength(0)
  expect(duplicate.diagnostics.join(' ')).toMatch(/duplicate.*BYTE_ORDER/i)
  const literal = parseA2l(doc('PHYS_UNIT "READ_ONLY" BYTE_ORDER MSB_FIRST'))
  expect(literal.diagnostics).toEqual([])
  expect(literal.items[0].data.unit).toBe('READ_ONLY')
  expect(literal.items[0].readOnly).toBeUndefined()
})

it('keeps repeated EPK addresses and requires all declared identifiers to match on auto-detection', () => {
  const text =
    '/begin PROJECT P "" /begin MODULE M "" /begin MOD_PAR "" EPK "ID" ADDR_EPK 4 ADDR_EPK 12 /end MOD_PAR /end MODULE /end PROJECT'
  const pack = parseA2l(text)
  expect(pack.diagnostics).toEqual([])
  expect(pack.epk).toEqual({ value: 'ID', address: 4, additionalAddresses: [12] })
  const image = new Uint8Array(16)
  image.set([73, 68], 4)
  expect(matchesA2lEpk(pack, image)).toBe(false)
  image.set([73, 68], 12)
  expect(matchesA2lEpk(pack, image)).toBe(true)
  expect(parseA2l(exportA2l(pack).text).epk).toEqual(pack.epk)
})

it('reports explicitly encoded strings and conflicting array counts before exposing writable storage', () => {
  const file = (fields: string, kind: string) => `/begin PROJECT P "" /begin MODULE M ""
    /begin RECORD_LAYOUT R FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT
    /begin CHARACTERISTIC C "" ${kind} 0 R 0 NO_COMPU_METHOD 0 255 ${fields} /end CHARACTERISTIC
    /end MODULE /end PROJECT`
  const unicode = parseA2l(file('NUMBER 16 ENCODING UTF16', 'ASCII'))
  expect(unicode.items).toHaveLength(0)
  expect(unicode.diagnostics.join(' ')).toMatch(/ENCODING UTF16/)
  const array = parseA2l(file('NUMBER 12 MATRIX_DIM 2 4', 'VAL_BLK'))
  expect(array.items).toHaveLength(0)
  expect(array.diagnostics.join(' ')).toMatch(/MATRIX_DIM product/)
})
