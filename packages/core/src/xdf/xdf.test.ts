// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { parseXdf, writeXdf, xdfChecksumNotice } from './index'
import { axisValue, formatCellValue, formatValue, rawForCell } from '../values'
import type { MapItem } from '../model'

const foreign = `<XDFFORMAT version="1.50"><XDFHEADER>
  <deftitle>Foreign &amp; portable</deftitle><baseoffset>4096</baseoffset>
  <REGION startaddress="0" size="0x10000"/><CATEGORY index="3" name="Spark"/>
</XDFHEADER><XDFTABLE><title>Spark advance</title><CATEGORYMEM category="4"/>
  <XDFAXIS id="x"><indexcount>3</indexcount>
    <EMBEDDEDDATA mmedaddress="0x100" mmedelementsizebits="8"/><units>RPM</units><MATH equation="X * 25"/>
  </XDFAXIS><XDFAXIS id="y"><indexcount>2</indexcount><units>Load (kPa)</units>
    <LABEL index="0" value="40.00"/><LABEL index="1" value="idle"/>
  </XDFAXIS><XDFAXIS id="z">
    <EMBEDDEDDATA mmedaddress="0x110" mmedtypeflags="0x04" mmedelementsizebits="16"
      mmedrowcount="2" mmedcolcount="3"/><decimalpl>1</decimalpl><units>°BTDC</units><MATH equation="(X-128)/2"/>
  </XDFAXIS></XDFTABLE><XDFCONSTANT><title>Pressure</title>
  <EMBEDDEDDATA mmedaddress="0x202" mmedelementsizebits="32" mmedtypeflags="0x10002"/>
  <MATH equation="14.7/X"/></XDFCONSTANT><XDFFLAG><title>Enable</title>
  <EMBEDDEDDATA mmedaddress="0x402" mmedelementsizebits="8"/><mask>0x08</mask></XDFFLAG>
</XDFFORMAT>`

describe('XDF import and export', () => {
  it('reports omitted checksum descriptors once and keeps other unsupported elements visible', () => {
    const pack = parseXdf(
      foreign.replace('</XDFFORMAT>', '<XDFCHECKSUM/><XDFCHECKSUM/><XDFPATCH/></XDFFORMAT>'),
    )
    expect(pack.items).toEqual(parseXdf(foreign).items)
    expect(pack.diagnostics).toEqual([
      xdfChecksumNotice,
      'Unsupported XDF element XDFPATCH left out',
    ])
  })

  it('reads byte-sized storage for axes and values and resolves direct category indexes', () => {
    const xml = `<XDFFORMAT><XDFHEADER><FILESIZE>64</FILESIZE><CATEGORY index="0" name="Bench"/></XDFHEADER>
      <XDFTABLE categoryindex="0"><title>Bench curve</title>
        <XDFAXIS id="x"><indexcount>2</indexcount><EMBEDDEDDATA mmedelementsize="2" mmedaddress="4"/></XDFAXIS>
        <XDFAXIS id="z"><EMBEDDEDDATA mmedelementsize="2" mmedaddress="16"/><MATH equation="X*0.5"/></XDFAXIS>
      </XDFTABLE>
      <XDFCONSTANT><title>Counter</title><EMBEDDEDDATA mmedelementsize="4" mmedaddress="32"/></XDFCONSTANT></XDFFORMAT>`
    const pack = parseXdf(xml)
    expect(pack.diagnostics).toEqual([])
    expect(pack.regionSize).toBe(64)
    const [curve, counter] = pack.items
    expect(curve).toMatchObject({
      category: 'Bench',
      x: { bits: 16, stride: 2 },
      data: { bits: 16, colStride: 2, rowStride: 4 },
    })
    expect(counter.data.bits).toBe(32)
    const view = new DataView(new ArrayBuffer(64))
    view.setUint16(6, 1600)
    view.setUint16(18, 600)
    expect(axisValue(view, curve.x, 1)).toBe(1600)
    expect(formatCellValue(view, curve, 18)).toBe('300')
    expect(parseXdf(writeXdf(pack)).items).toEqual(pack.items)
  })

  it('resolves old-style bases, sparse category indexes, stored and fixed axes, nonlinear math and legacy text encodings', () => {
    const pack = parseXdf(Buffer.from(foreign, 'latin1'))
    expect(pack.name).toBe('Foreign & portable')
    expect(pack.regionSize).toBe(0x10000)
    expect(pack.diagnostics).toEqual([])
    const [spark, pressure, flag] = pack.items
    expect(spark).toMatchObject({
      name: 'Spark advance',
      category: 'Spark',
      address: 0x1110,
      x: { offset: 0x1100, count: 3, bits: 8, stride: 1, scale: 25, unit: 'RPM' },
      y: { labels: [40, 1], labelText: [null, 'idle'], name: 'Load', unit: 'kPa' },
      data: {
        bits: 16,
        big: true,
        colStride: 4,
        rowStride: 2,
        scale: 0.5,
        add: -64,
        digits: 1,
        unit: '°BTDC',
      },
    })
    expect(pressure.data).toMatchObject({ float: true, bits: 32, math: '14.7/X', offset: 0x1202 })
    expect(pressure.readOnly).toBeUndefined()
    expect(flag).toMatchObject({ kind: 'flag', mask: 8, address: 0x1402 })
    const back = parseXdf(writeXdf(pack))
    expect(back).toEqual(pack)
  })
  it('keeps a skipped-item diagnostic and identifies read-only equations', () => {
    const doc = foreign
      .replace('14.7/X', 'ROUND(X)')
      .replace('mmedaddress="0x110"', '')
      .replace('<mask>0x08</mask>', '')
    const pack = parseXdf(doc)
    expect(pack.items).toHaveLength(1)
    expect(pack.items[0].data.math).toBe('ROUND(X)')
    expect(pack.items[0].readOnly).toContain('inverse')
    expect(pack.diagnostics).toHaveLength(3)
    const unsupported = parseXdf(foreign.replace('14.7/X', 'CELL(1;X)'))
    expect(unsupported.items[1].readOnly).toMatch(/unsupported equation/)
    expect(writeXdf(unsupported)).toContain('CELL(1;X)')
  })
  it('preserves unsupported formulas on axes and cells, displays raw storage, and refuses writes', () => {
    const xml = foreign.replace('X * 25', 'LOOKUP(X)').replace('(X-128)/2', 'CELL(1;X)')
    const pack = parseXdf(xml)
    const m = pack.items[0]
    const view = new DataView(new ArrayBuffer(0x2000))
    view.setUint16(m.data.offset, 823, false)
    view.setUint8(m.x.offset, 41)
    expect(formatCellValue(view, m, m.data.offset)).toBe('823 raw')
    expect(formatValue(m.x, axisValue(view, m.x, 0))).toBe('41 raw')
    expect(m.x.readOnly).toMatch(/LOOKUP.*raw storage values/)
    expect(m.readOnly).toMatch(/CELL.*raw storage values/)
    expect(() => rawForCell(m, 4, 823)).toThrow(/CELL/)
    const rewrote = parseXdf(writeXdf(pack))
    expect(rewrote.items[0].x.math).toBe('LOOKUP(X)')
    expect(rewrote.items[0].data.math).toBe('CELL(1;X)')
  })
  it('handles each legacy endian dialect and writes standard endian flags', () => {
    const yamaha = foreign.replace('<deftitle>', '<author>YamaFlash</author><deftitle>')
    const pack = parseXdf(yamaha)
    expect(pack.items[0].data.big).toBeUndefined()
    expect(pack.items[1].data.big).toBe(true)
    const back = parseXdf(writeXdf(pack))
    expect(back.items).toEqual(pack.items)
    expect(back.xdf.dialect).toBe('standard')
    expect(parseXdf(yamaha, { dialect: 'standard' }).items[0].data.big).toBe(true)
  })
  it('preserves modern subtracting bases and split planes with output shifts', () => {
    const pack = parseXdf(
      foreign.replace('<baseoffset>4096</baseoffset>', '<BASEOFFSET offset="0x100" subtract="1"/>'),
    )
    const m = pack.items[0]
    m.shift = 3
    m.z = { labels: [0, 1], bits: 16, count: 2, offset: 0, stride: 2 }
    m.data.planeStride = 24
    const back = parseXdf(writeXdf(pack))
    expect(back.xdf.baseOffset).toBe(-256)
    expect(
      back.items.slice(0, 2).map((m) => [m.name, m.shift, m.address, m.data.scale, m.data.add]),
    ).toEqual([
      ['Spark advance (plane 1 of 2)', 3, 16, 0.5, -64],
      ['Spark advance (plane 2 of 2)', 3, 40, 0.5, -64],
    ])
  })
  it('recognizes bounded, uniquely linear output shifts only in known authors’ tables', () => {
    const cases: [string, number][] = [
      ['(X/8)', 3],
      ['(X/2)*0.5+10', 1],
      ['(X/32768)', 15],
      ...[
        '(X/65536)',
        '(X/6)',
        '(X/1)',
        'X/8',
        '(X/8)+(X/8)',
        '14.7/(X/8)',
        '(X/8)*(X/8)',
        '(x/8)',
        'X*0.625',
        '(X/99999999999)',
        '(X/8)*0',
      ].map((s) => [s, 0] as [string, number]),
    ]
    for (const [expression, shift] of cases) {
      const xml = foreign.replace('(X-128)/2', expression)
      expect(parseXdf(xml).items[0].shift).toBeUndefined()
      for (const author of ['YotaFlash', 'tunerbro']) {
        const own = xml.replace('<deftitle>', '<author>' + author + '</author><deftitle>')
        expect(parseXdf(own).items[0].shift ?? 0, expression).toBe(shift)
      }
    }
    const pack = parseXdf(foreign)
    pack.items[0].shift = 4
    pack.items[0].data.math = '14.7/x+EXP(X)'
    expect(writeXdf(pack)).toContain('14.7/(X/16)+EXP((X/16))')
    for (const [i, shift] of [
      [0, -1],
      [0, 16],
      [0, 1.5],
      [1, 1],
      [2, 1],
    ]) {
      const invalid = parseXdf(foreign)
      invalid.items[i].shift = shift
      expect(() => writeXdf(invalid)).toThrow(/output shift/)
    }
  })
  it('preserves the Go linear-equation corpus and retains every non-affine equation', () => {
    const linear: [string, number, number][] = [
      ['', 1, 0],
      ['X', 1, 0],
      ['x*0.625', 0.625, 0],
      ['X * 0.75 - 48', 0.75, -48],
      ['(X-128)/1.28', 1 / 1.28, -100],
      ['-X+255', -1, 255],
      ['X/4+X/4', 0.5, 0],
      ['0.1e1*X', 1, 0],
      ['(X*9)/5+32', 1.8, 32],
      ['X*.05', 0.05, 0],
      ['(  X  ) * 100/255', 100 / 255, 0],
    ]
    for (const [expression, scale, add] of linear) {
      const format = parseXdf(foreign.replace('(X-128)/2', expression)).items[0].data
      expect(format.scale ?? 1).toBeCloseTo(scale, 12)
      expect(format.add ?? 0).toBeCloseTo(add, 9)
      expect(format.math).toBeUndefined()
    }
    for (const expression of [
      '14.7/X',
      'X*X',
      'X*Y',
      'ROUND(X)',
      '5',
      'X*0',
      'X^2',
      'IF(X>3,1,0)',
      'X*(',
      'CELL(0;0)',
    ]) {
      expect(parseXdf(foreign.replace('(X-128)/2', expression)).items[0].data.math).toBe(expression)
    }
  })
  it('refuses A2L layouts and conversions whose semantics cannot be written as XDF', () => {
    const changes: ((m: MapItem) => void)[] = [
      (m) => {
        m.x.descending = true
      },
      (m) => {
        m.y.deposit = 'first-plus-deltas'
      },
      (m) => {
        m.x.derived = { kind: 'rescale', pairs: m.y }
      },
      (m) => {
        m.z = { ...m.y, descending: true }
        m.data.planeStride = 16
      },
      (m) => {
        m.z = { ...m.y, components: [{ ...m.y, descending: true }] }
        m.data.planeStride = 16
      },
      (m) => {
        m.data.inverseMath = 'SQRT(X)'
      },
      (m) => {
        m.x.statusRanges = [[0, 1, 'STOP']]
      },
      (m) => {
        m.data.conversion = { kind: 'table', pairs: [[2, 3]], interpolate: true }
      },
    ]
    for (const change of changes) {
      const pack = parseXdf(foreign)
      change(pack.items[0])
      expect(() => writeXdf(pack)).toThrow(/XDF/)
    }
  })
  it('supports padded column-major layouts', () => {
    const pack = parseXdf(foreign)
    pack.items[0].data.rowStride = 4
    pack.items[0].data.colStride = 10
    const xml = writeXdf(pack)
    expect(xml).toContain('mmedmajorstridebits="32" mmedminorstridebits="48"')
    expect(parseXdf(xml).items).toEqual(pack.items)
    const bad = parseXdf(xml.replace('mmedmajorstridebits="32"', 'mmedmajorstridebits="-32"'))
    expect(bad.items).toHaveLength(2)
    expect(bad.diagnostics?.[0]).toMatch(/stride/)
  })
  it.each(['', 'not XML', '<html/>', '<XDFFORMAT><', '<!DOCTYPE x [<!ENTITY b "x">]><XDFFORMAT/>'])(
    'refuses non-XDF input',
    (input) => {
      expect(() => parseXdf(input)).toThrow()
    },
  )
  it.each([
    (m: MapItem) => {
      m.x.count = 0
    },
    (m: MapItem) => {
      m.y.labels = [0]
    },
    (m: MapItem) => {
      m.x.stride = 0
    },
    (m: MapItem) => {
      m.kind = 'flag'
      m.mask = 2
    },
    (m: MapItem) => {
      m.data.rowStride = -3
    },
    (m: MapItem) => {
      m.data.bits = 64
    },
  ])('refuses unrepresentable exports', (change) => {
    const pack = parseXdf(foreign)
    change(pack.items[0])
    expect(() => writeXdf(pack)).toThrow()
  })
})
