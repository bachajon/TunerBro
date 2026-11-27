// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, DefinitionPack, Format, MapItem } from '../model'
import { compileExpression } from '../expression'
import { shown } from '../values'
import { hex, quote, typeName } from './fields'
import type { A2lDefinition, A2lItem } from './import'

export interface A2lExportOptions {
  /** Signed delta added to model offsets to obtain ECU memory addresses. */
  addressOffset?: number
}

function limits(fmt: Format): [number, number] {
  if (fmt.conversion?.kind === 'verbal')
    return [
      Math.min(...fmt.conversion.ranges.map((r) => r[0])),
      Math.max(...fmt.conversion.ranges.map((r) => r[1])),
    ]
  if (fmt.conversion?.kind === 'table')
    return [
      Math.min(...fmt.conversion.pairs.map((p) => p[1])),
      Math.max(...fmt.conversion.pairs.map((p) => p[1])),
    ]
  if (fmt.float) return [-3.4e38, 3.4e38]
  const low = fmt.signed ? -(2 ** (fmt.bits - 1)) : 0
  const high = 2 ** (fmt.bits - (fmt.signed ? 1 : 0)) - 1
  const ends = [shown(fmt, low), shown(fmt, high)]
  return ends.every(Number.isFinite) ? [Math.min(...ends), Math.max(...ends)] : [-3.4e38, 3.4e38]
}
function annotation(key: string, ...lines: string[]) {
  return [
    '/begin ANNOTATION',
    'ANNOTATION_LABEL ' + quote(key),
    'ANNOTATION_ORIGIN "tunerbro"',
    '/begin ANNOTATION_TEXT',
    ...lines.map(quote),
    '/end ANNOTATION_TEXT',
    '/end ANNOTATION',
  ].join('\n')
}
function identifier(value: string) {
  const readable = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96)
  return /^[A-Za-z]/.test(readable) ? readable : 'M_' + readable
}

export function exportA2l(pack: DefinitionPack, options: A2lExportOptions = {}) {
  const delta = options.addressOffset ?? 0
  const diagnostics: string[] = []
  const contents: string[] = []
  const layouts = new Map<string, string>()
  const conversions = new Map<string, string>()
  const axes = new Map<string, string>()
  const cats = new Map<string, string[]>()
  const ids = new Set<string>()
  const address = (n: number) => hex(n + delta)
  function unique(base: string) {
    let id = base
    for (let i = 2; ids.has(id); i++) id = base + '_' + i
    ids.add(id)
    return id
  }
  const sourceId = (id: string, name: string) =>
    /^[A-Za-z_][A-Za-z0-9_]*(?:(?:\.[A-Za-z_][A-Za-z0-9_]*)|(?:\[\d+\]))*$/.test(id)
      ? id
      : identifier(name)
  const itemIds = pack.items.map((item) =>
    unique(item.origin === 'a2l' ? sourceId(item.id, item.name) : identifier(item.name)),
  )
  const symbols = new Map(pack.items.map((item, i) => [item.id, itemIds[i]]))
  const computations = (pack as Partial<A2lDefinition>).computed ?? []
  const computed = new Map(computations.map((item) => [item.id, item]))
  for (const item of computations)
    if (item.kind === 'virtual') symbols.set(item.id, unique(sourceId(item.id, item.name)))
  function relation(item: (typeof computations)[number]) {
    const refs = item.refs.map((id) => {
      const reference = symbols.get(id)
      if (!reference) throw Error(item.name + ': missing computed input ' + id)
      return reference
    })
    const kind = item.kind === 'virtual' ? 'VIRTUAL_CHARACTERISTIC' : 'DEPENDENT_CHARACTERISTIC'
    const formula =
      !item.unsupportedEquation && compileExpression(item.formula, 'native', true).asap2
    if (!formula) throw Error(item.name + ': computed formula cannot be expressed in ASAP2 1.71')
    return ['/begin', kind, quote(formula), ...refs, '/end', kind].join(' ')
  }
  function layout(fields: string) {
    const old = layouts.get(fields)
    if (old) return old
    const name = unique('RL_' + (layouts.size + 1))
    layouts.set(fields, name)
    contents.push('/begin RECORD_LAYOUT ' + name + '\n' + fields + '\n/end RECORD_LAYOUT')
    return name
  }
  function method(f: Format) {
    if (f.unsupportedInverse)
      throw Error('Cannot exchange unsupported inverse formula: ' + f.unsupportedInverse)
    if (f.unsupportedEquation)
      throw Error('Cannot exchange unsupported conversion: ' + f.unsupportedEquation)
    const fmt = quote('%12.' + (f.digits ?? 0))
    const unit = quote(f.unit ?? '')
    let kind = 'IDENTICAL',
      body = ''
    let tabBody = ''
    if (f.conversion?.kind === 'rational') {
      kind = 'RAT_FUNC'
      body = 'COEFFS ' + f.conversion.coefficients.join(' ')
    } else if (f.conversion?.kind === 'table') {
      kind = f.conversion.interpolate ? 'TAB_INTP' : 'TAB_NOINTP'
      tabBody =
        '/begin COMPU_TAB @TAB@ "" ' +
        kind +
        ' ' +
        f.conversion.pairs.length +
        '\n' +
        f.conversion.pairs.map((pair) => pair.join(' ')).join('\n') +
        '\n/end COMPU_TAB'
    } else if (f.conversion?.kind === 'verbal') {
      kind = 'TAB_VERB'
      tabBody =
        '/begin COMPU_VTAB_RANGE @TAB@ "" ' +
        f.conversion.ranges.length +
        '\n' +
        f.conversion.ranges.map(([lo, hi, text]) => lo + ' ' + hi + ' ' + quote(text)).join('\n') +
        '\n/end COMPU_VTAB_RANGE'
    } else if (f.math && f.math !== 'X') {
      const program = compileExpression(f.math)
      if (program.affine && !f.inverseMath) {
        kind = 'LINEAR'
        body = 'COEFFS_LINEAR ' + program.affine.scale + ' ' + program.affine.add
      } else {
        kind = 'FORM'
        if (!program.asap2) throw Error('Equation cannot be expressed in ASAP2 1.71: ' + f.math)
        const inverse = f.inverseMath ?? program.inverseFormula?.('X')
        const formula = inverse && compileExpression(inverse).asap2
        if (inverse && !formula) throw Error('Inverse equation cannot be expressed in ASAP2 1.71')
        body =
          '/begin FORMULA ' +
          quote(program.asap2) +
          (formula ? ' FORMULA_INV ' + quote(formula) : '') +
          ' /end FORMULA'
      }
    } else if ((f.scale ?? 1) !== 1 || (f.add ?? 0) !== 0) {
      kind = 'LINEAR'
      body = 'COEFFS_LINEAR ' + (f.scale ?? 1) + ' ' + (f.add ?? 0)
    }
    if (
      tabBody &&
      f.conversion &&
      'defaultValue' in f.conversion &&
      f.conversion.defaultValue !== undefined
    ) {
      const value = f.conversion.defaultValue
      const param =
        typeof value === 'number'
          ? 'DEFAULT_VALUE_NUMERIC ' + value
          : 'DEFAULT_VALUE ' + quote(value)
      tabBody = tabBody.replace('\n/end ', '\n' + param + '\n/end ')
    }
    const key = JSON.stringify([kind, fmt, unit, body, tabBody, f.statusRanges])
    const old = conversions.get(key)
    if (old) return old
    const id = unique('CM_' + (conversions.size + 1))
    conversions.set(key, id)
    if (tabBody) {
      const tab = unique(id + '_TAB')
      contents.push(tabBody.replace('@TAB@', tab))
      body = 'COMPU_TAB_REF ' + tab
    }
    if (f.statusRanges?.length) {
      const status = unique(id + '_STATUS')
      contents.push(
        '/begin COMPU_VTAB_RANGE ' +
          status +
          ' "" ' +
          f.statusRanges.length +
          '\n' +
          f.statusRanges.map(([lo, hi, text]) => lo + ' ' + hi + ' ' + quote(text)).join('\n') +
          '\n/end COMPU_VTAB_RANGE',
      )
      body += '\nSTATUS_STRING_REF ' + status
    }
    contents.push(
      '/begin COMPU_METHOD ' +
        id +
        ' "" ' +
        kind +
        ' ' +
        fmt +
        ' ' +
        unit +
        '\n' +
        body +
        '\n/end COMPU_METHOD',
    )
    return id
  }
  function axis(a: Axis, stored: boolean) {
    let mode = 'STD_AXIS'
    let fmt: Format = a
    const extra: string[] = []
    if (a.name) extra.push(annotation('tunerbro.axis', a.name))
    if (a.readOnly) extra.push('READ_ONLY')
    if (a.deposit) extra.push('DEPOSIT DIFFERENCE', annotation('tunerbro.difference', a.deposit))
    if (a.derived?.kind === 'normalization') {
      mode = 'CURVE_AXIS'
      const ref = symbols.get(a.derived.source.id)
      if (!ref) throw Error('Missing normalization curve ' + a.derived.source.name)
      extra.push('CURVE_AXIS_REF ' + ref)
    } else if (a.derived?.kind === 'rescale') {
      mode = 'RES_AXIS'
      const points = a.derived.pairs
      const record = layout(
        'AXIS_RESCALE_X 1 ' +
          typeName(points) +
          ' ' +
          points.count +
          (points.descending ? ' INDEX_DECR DIRECT' : ' INDEX_INCR DIRECT'),
      )
      const key = JSON.stringify([mode, points.offset, record, method(points), !!points.big])
      let ref = axes.get(key)
      if (!ref) {
        ref = unique('AP_' + (axes.size + 1))
        axes.set(key, ref)
        contents.push(
          '/begin AXIS_PTS ' +
            ref +
            ' "" ' +
            address(points.offset) +
            ' NO_INPUT_QUANTITY ' +
            record +
            ' 0 ' +
            method(points) +
            ' ' +
            points.count +
            ' ' +
            limits(points).join(' ') +
            '\nBYTE_ORDER ' +
            (points.big ? 'MSB_FIRST' : 'MSB_LAST') +
            '\n/end AXIS_PTS',
        )
      }
      extra.push('AXIS_PTS_REF ' + ref)
    } else if (a.labels) {
      if (a.labels.length !== a.count || !a.labels.every(Number.isFinite))
        throw Error('Invalid fixed axis')
      mode = 'FIX_AXIS'
      // Native fixed-axis labels are physical values. Fixed verbal labels use the raw indices.
      fmt = { bits: a.bits, unit: a.unit, digits: a.digits }
      if (a.labelText?.some(Boolean)) {
        const ranges: [number, number, string][] = a.labels.map((v, i) => [
          v,
          v,
          a.labelText?.[i] ?? String(v),
        ])
        fmt.conversion = { kind: 'verbal', ranges }
      }
      extra.push('/begin FIX_AXIS_PAR_LIST ' + a.labels.join(' ') + ' /end FIX_AXIS_PAR_LIST')
    } else if (!stored) {
      mode = 'COM_AXIS'
      if (a.count > 1 && a.stride !== a.bits / 8) throw Error('Noncontiguous external axis')
      const type = typeName(a)
      const record = layout(
        'AXIS_PTS_X 1 ' + type + (a.descending ? ' INDEX_DECR DIRECT' : ' INDEX_INCR DIRECT'),
      )
      const key = JSON.stringify([
        a.offset,
        a.count,
        record,
        method(a),
        !!a.big,
        a.deposit,
        a.readOnly,
      ])
      let id = axes.get(key)
      if (!id) {
        id = unique('AP_' + (axes.size + 1))
        axes.set(key, id)
        contents.push(
          '/begin AXIS_PTS ' +
            id +
            ' "" ' +
            address(a.offset) +
            ' NO_INPUT_QUANTITY ' +
            record +
            ' 0 ' +
            method(a) +
            ' ' +
            a.count +
            ' ' +
            (a.limits ?? limits(a)).join(' ') +
            '\nBYTE_ORDER ' +
            (a.big ? 'MSB_FIRST' : 'MSB_LAST') +
            (a.deposit ? '\nDEPOSIT DIFFERENCE' : '') +
            (a.readOnly ? '\nREAD_ONLY' : '') +
            '\n/end AXIS_PTS',
        )
      }
      extra.push('AXIS_PTS_REF ' + id)
    }
    const ranges =
      a.limits ?? (a.labels ? [Math.min(...a.labels), Math.max(...a.labels)] : limits(a))
    return (
      '/begin AXIS_DESCR ' +
      mode +
      ' NO_INPUT_QUANTITY ' +
      (mode === 'CURVE_AXIS' ? 'NO_COMPU_METHOD' : method(fmt)) +
      ' ' +
      a.count +
      ' ' +
      ranges.join(' ') +
      '\nBYTE_ORDER ' +
      (a.big ? 'MSB_FIRST' : 'MSB_LAST') +
      '\n' +
      extra.join('\n') +
      '\n/end AXIS_DESCR'
    )
  }
  function registerCategory(category: string | undefined, id: string) {
    if (!category) return
    if (!cats.has(category)) cats.set(category, [])
    cats.get(category)!.push(id)
  }
  function writeItem(m: MapItem, id: string, group?: { label: string; fields: string[] }) {
    const source = (m as A2lItem).a2l
    if (source?.variableCounts)
      diagnostics.push(m.name + ': exported with the axis counts of the opened image.')
    const d = m.data
    const width = d.bits / 8
    if (m.shift && d.conversion) throw Error('Combined output shift and non-linear conversion')
    let fmt: Format = d
    if (m.shift)
      fmt = {
        ...d,
        ...(d.math
          ? { math: d.math.replace(/\bX\b/gi, '(X/' + 2 ** m.shift + ')') }
          : { scale: (d.scale ?? 1) / 2 ** m.shift }),
      }
    const type = typeName(d)
    let at = d.offset
    let record: string
    let axisDescriptions: string[] = []
    const nx = m.x.count,
      ny = m.y.count,
      nz = m.z?.count ?? 1
    const scalar = m.kind === 'value' || m.kind === 'flag'
    const order = 'BYTE_ORDER ' + (d.big ? 'MSB_FIRST' : 'MSB_LAST')
    const bounds = m.limits ?? limits(fmt)
    const notes = annotation('tunerbro.item', m.name, address(m.address), m.kind, d.name ?? '')
    const symbol = identifier(m.name)
    const tag = m.kind === 'measurement' ? 'MEASUREMENT' : 'CHARACTERISTIC'
    if (m.kind === 'measurement') {
      const row = (nx === 1 || d.colStride === width) && (ny === 1 || d.rowStride === width * nx)
      const col = (ny === 1 || d.rowStride === width) && (nx === 1 || d.colStride === width * ny)
      if ((!row && !col) || (nz > 1 && d.planeStride !== width * nx * ny))
        throw Error('Strided measurement')
      const matrix = nx * ny * nz > 1 ? '\nMATRIX_DIM ' + [nx, ny, nz].join(' ') : ''
      contents.push(
        '/begin MEASUREMENT ' +
          id +
          ' ' +
          quote(m.note ?? '') +
          ' ' +
          type +
          ' ' +
          method(fmt) +
          ' 0 0 ' +
          bounds.join(' ') +
          '\nECU_ADDRESS ' +
          address(at) +
          '\n' +
          order +
          matrix +
          (row ? '' : '\nLAYOUT COLUMN_DIR') +
          (m.mask ? '\nBIT_MASK ' + hex(m.mask) : '') +
          '\n' +
          notes +
          '\n/end MEASUREMENT',
      )
      return
    }
    let shape = scalar
      ? 'VALUE'
      : m.kind === 'ascii'
        ? 'ASCII'
        : m.z
          ? 'CUBOID'
          : group?.label === 'tunerbro.padded-row' ||
              ny > 1 ||
              !m.y.labels ||
              m.y.labelText?.some(Boolean) ||
              m.y.labels[0] !== 0
            ? 'MAP'
            : 'CURVE'
    if (source?.tableType === 'VAL_BLK' && m.kind === 'table' && !group) shape = 'VAL_BLK'
    if (source?.higherAxes && source.higherAxes.length > 1) {
      if (nz !== source.higherAxes.reduce((count, axis) => count * axis.count, 1))
        throw Error('Plane count no longer matches the higher axes')
      shape = source.higherAxes.length === 2 ? 'CUBE_4' : 'CUBE_5'
    }
    const userAxes = source?.higherAxes
      ? [m.x, m.y, ...source.higherAxes]
      : shape === 'CUBOID'
        ? [m.x, m.y, m.z!]
        : shape === 'MAP'
          ? [m.x, m.y]
          : shape === 'CURVE'
            ? [m.x]
            : []
    let direction = 'ROW_DIR'
    let fields = ''
    let stored = -1
    let fnPosition = 1
    if (!scalar && ((nx > 1 && d.colStride !== width) || (ny > 1 && d.rowStride !== nx * width))) {
      const alternating = [m.x, m.y].findIndex((candidate, dim) => {
        if (candidate.labels || candidate.derived || candidate.count < 2 || m.z) return false
        const cells = dim === 1 ? nx : ny
        const across = dim === 1 ? d.colStride : d.rowStride
        const between = dim === 1 ? d.rowStride : d.colStride
        const keyBytes = candidate.bits / 8
        return (
          (cells === 1 || across === width) &&
          between === candidate.stride &&
          between === keyBytes + cells * width &&
          (candidate.offset + keyBytes === d.offset ||
            d.offset + cells * width === candidate.offset)
        )
      })
      if (alternating >= 0) {
        stored = alternating
        const dim = stored === 0 ? 'X' : 'Y'
        const key = stored === 0 ? m.x : m.y
        const keyFirst = key.offset < at
        direction = 'ALTERNATE_WITH_' + dim
        fnPosition = keyFirst ? 2 : 1
        at = Math.min(at, key.offset)
        fields =
          'AXIS_PTS_' +
          dim +
          ' ' +
          (keyFirst ? 1 : 2) +
          ' ' +
          typeName(key) +
          (key.descending ? ' INDEX_DECR DIRECT\n' : ' INDEX_INCR DIRECT\n')
      } else if ((ny === 1 || d.rowStride === width) && (nx === 1 || d.colStride === ny * width)) {
        direction = 'COLUMN_DIR'
      } else if (
        m.kind === 'table' &&
        !m.z &&
        ny > 1 &&
        m.x.labels &&
        m.y.labels &&
        !m.x.descending &&
        !m.y.descending &&
        !m.x.derived &&
        !m.y.derived &&
        d.colStride === width &&
        d.rowStride > nx * width
      ) {
        // Each row is an ordinary MAP at its actual address. Padding belongs to no characteristic.
        const limits: [number, number] = m.y.limits ?? [
          Math.min(...m.y.labels),
          Math.max(...m.y.labels),
        ]
        diagnostics.push(
          m.name + ': exported as ' + ny + ' single-row maps to preserve row padding.',
        )
        for (let r = 0; r < ny; r++) {
          const offset = d.offset + r * d.rowStride
          const label = m.y.labels[r]
          const row: MapItem = {
            ...m,
            name: m.name + ' [' + (m.y.labelText?.[r] ?? label) + ']',
            address: r === 0 ? m.address : offset,
            y: {
              ...m.y,
              count: 1,
              limits,
              labels: [label],
              labelText: m.y.labelText?.slice(r, r + 1),
            },
            data: { ...d, offset, rowStride: nx * width },
          }
          writeItem(row, unique(id + '_Row_' + r), {
            label: 'tunerbro.padded-row',
            fields: [id, String(r), String(ny), m.name],
          })
        }
        return
      } else if (
        ny === 1 &&
        nx > 1 &&
        !m.z &&
        m.x.labels &&
        d.colStride > width &&
        m.kind === 'table'
      ) {
        diagnostics.push(
          m.name +
            ': exported as ' +
            nx +
            ' named VALUE records for the ' +
            d.colStride +
            '-byte stride; the annotation preserves curve grouping.',
        )
        for (let i = 0; i < nx; i++) {
          const title = m.name + ' [' + (m.x.labelText?.[i] ?? m.x.labels[i]) + ']'
          const off = d.offset + i * d.colStride
          const cell = {
            ...m,
            name: title,
            kind: 'value' as const,
            x: { ...m.x, count: 1, labels: [0] },
            data: { ...d, offset: off, colStride: width, rowStride: width },
          }
          writeItem(cell, unique(id + '_Cell_' + i), {
            label: 'tunerbro.strided-curve',
            fields: [
              id,
              String(i),
              String(nx),
              String(m.x.labels[i]),
              m.x.labelText?.[i] ?? '',
              m.name,
              String(m.y.labels?.[0] ?? 0),
              m.y.labelText?.[0] ?? '',
            ],
          })
        }
        return
      } else throw Error('Unsupported cell strides (' + d.colStride + ', ' + d.rowStride + ')')
    }
    if (nz > 1 && d.planeStride !== width * nx * ny) throw Error('Noncontiguous plane stride')
    if (shape === 'ASCII' && (type !== 'UBYTE' || ny !== 1 || nz !== 1))
      throw Error('Unsupported ASCII record')
    axisDescriptions = userAxes.map((a, i) => axis(a, stored === i))
    record = layout(fields + 'FNC_VALUES ' + fnPosition + ' ' + type + ' ' + direction + ' DIRECT')
    const extra = [order, 'DISPLAY_IDENTIFIER ' + symbol]
    if (shape === 'ASCII') extra.push('NUMBER ' + nx)
    if (shape === 'VAL_BLK') extra.push('MATRIX_DIM ' + [nx, ny, nz].join(' '))
    if (m.readOnly) extra.push('READ_ONLY')
    else if (fmt.math && !fmt.inverseMath && !compileExpression(fmt.math).inverseFormula) {
      extra.push('READ_ONLY')
      diagnostics.push(m.name + ': noninvertible equation exported for read-only display')
    }
    if (m.mask !== undefined || m.kind === 'flag') extra.push('BIT_MASK ' + hex(m.mask ?? 1))
    if (m.extendedLimits) extra.push('EXTENDED_LIMITS ' + m.extendedLimits.join(' '))
    const dependent = computed.get(m.id)
    if (dependent?.kind === 'dependent') extra.push(relation(dependent))
    if (group) extra.push(annotation(group.label, ...group.fields))
    extra.push(notes, ...axisDescriptions)
    contents.push(
      '/begin ' +
        tag +
        ' ' +
        id +
        ' ' +
        quote(m.note ?? '') +
        ' ' +
        shape +
        ' ' +
        address(at) +
        ' ' +
        record +
        ' 0 ' +
        method(fmt) +
        ' ' +
        bounds.join(' ') +
        '\n' +
        extra.join('\n') +
        '\n/end ' +
        tag,
    )
    registerCategory(m.category, id)
  }
  for (const [i, m] of pack.items.entries()) {
    try {
      writeItem(m, itemIds[i])
    } catch (error) {
      throw Error(m.name + ': ' + (error as Error).message)
    }
  }
  for (const virtual of computations.filter((item) => item.kind === 'virtual')) {
    if (virtual.shape !== 'VALUE')
      throw Error(virtual.name + ': export of this virtual array shape is unsupported')
    const id = symbols.get(virtual.id)!
    const record = layout('FNC_VALUES 1 FLOAT64_IEEE ROW_DIR DIRECT')
    contents.push(
      '/begin CHARACTERISTIC ' +
        id +
        ' ' +
        quote(virtual.description) +
        ' VALUE 0 ' +
        record +
        ' 0 ' +
        method({ bits: 8, ...virtual.format }) +
        ' ' +
        virtual.limits.join(' ') +
        '\n' +
        relation(virtual) +
        '\n/end CHARACTERISTIC',
    )
    registerCategory(virtual.category, id)
  }
  const functions = new Map<
    string,
    { id: string; name: string; members: string[]; children: string[] }
  >()
  for (const [path, members] of cats) {
    let parent = ''
    for (const name of path.split(' / ').filter(Boolean)) {
      const key = parent ? parent + ' / ' + name : name
      if (!functions.has(key)) {
        const id = unique('F_' + identifier(key))
        functions.set(key, { id, name, members: [], children: [] })
        if (parent) functions.get(parent)!.children.push(id)
      }
      parent = key
    }
    functions.get(parent)?.members.push(...members)
  }
  for (const f of functions.values()) {
    const parts = ['/begin FUNCTION ' + f.id + ' ' + quote(f.name)]
    if (f.members.length)
      parts.push('/begin DEF_CHARACTERISTIC ' + f.members.join(' ') + ' /end DEF_CHARACTERISTIC')
    if (f.children.length)
      parts.push('/begin SUB_FUNCTION ' + f.children.join(' ') + ' /end SUB_FUNCTION')
    contents.push([...parts, '/end FUNCTION'].join('\n'))
  }
  const segments = (pack as Partial<A2lDefinition>).segments ?? []
  const parameters: string[] = []
  if (pack.epk) {
    parameters.push('EPK ' + quote(pack.epk.value))
    for (const at of [pack.epk.address, ...(pack.epk.additionalAddresses ?? [])])
      parameters.push('ADDR_EPK ' + address(at))
  }
  if (segments.length) {
    for (const s of segments)
      parameters.push(
        '/begin MEMORY_SEGMENT ' +
          identifier(s.name) +
          ' ' +
          quote(s.description) +
          ' ' +
          s.type +
          ' ' +
          s.memory +
          ' ' +
          s.attribute +
          ' ' +
          address(s.address) +
          ' ' +
          hex(s.size) +
          ' ' +
          s.offsets.join(' ') +
          '\n/end MEMORY_SEGMENT',
      )
  } else if (pack.regionSize)
    parameters.push(
      '/begin MEMORY_SEGMENT Calibration "Image region" DATA FLASH INTERN ' +
        address(0) +
        ' ' +
        hex(pack.regionSize) +
        ' -1 -1 -1 -1 -1\n/end MEMORY_SEGMENT',
    )
  const common = [
    '/begin MOD_COMMON ""',
    'BYTE_ORDER MSB_LAST',
    'DEPOSIT ABSOLUTE',
    ...['BYTE', 'WORD', 'LONG', 'FLOAT32_IEEE', 'FLOAT64_IEEE'].map((t) => 'ALIGNMENT_' + t + ' 1'),
    '/end MOD_COMMON',
  ]
  const text = [
    '\uFEFFASAP2_VERSION 1 71',
    '/begin PROJECT Calibration ' + quote(pack.name),
    '/begin MODULE ECU ' + quote(pack.name),
    ...common,
    ...(parameters.length ? ['/begin MOD_PAR ""', ...parameters, '/end MOD_PAR'] : []),
    ...contents,
    '/end MODULE',
    '/end PROJECT',
    '',
  ].join('\n')
  return { text, diagnostics }
}
export function writeA2l(pack: DefinitionPack, options?: A2lExportOptions) {
  return exportA2l(pack, options).text
}
