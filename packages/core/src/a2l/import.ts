// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, DefinitionPack, Format, MapItem } from '../model'
import type { ComputedCharacteristic } from './computed'
import { auditFields } from './audit'
import { shown, readOnlyReason } from '../values'
import { compileExpression } from '../expression'
import { conversion, dataType, endian, field, fieldPosition, precision } from './fields'
import { resolveRecord, rescalePairs } from './layout'
import { byName, children, number, positiveInteger, readTree, readTreeStream } from './reader'
import type { A2lNode, ReaderOptions } from './reader'

export interface A2lOptions extends ReaderOptions {
  module?: string
  /** Infer file origin only for a uniquely size-matched image segment. */
  mapSingleSegment?: boolean
  image?: Uint8Array
  /** Signed delta added to ECU memory addresses to obtain native model addresses. */
  addressOffset?: number
  /** Additional signed delta for image-dependent record fields. */
  imageDelta?: number
  /** Explicit convention for third-party DIFFERENCE records lacking a convention annotation. */
  differenceConvention?: Axis['deposit']
}
export interface A2lSegment {
  name: string
  description: string
  type: string
  memory: string
  attribute: string
  address: number
  size: number
  offsets: number[]
}
export interface A2lItem extends MapItem {
  a2l?: { tableType: string; variableCounts: boolean; higherAxes?: Axis[] }
}
export interface A2lDefinition extends DefinitionPack {
  segments: A2lSegment[]
  computed: ComputedCharacteristic[]
  recommendedFileOffset?: number
  diagnostics: string[]
}
export function defaultAxis(count: number): Axis {
  return {
    bits: 8,
    count,
    stride: 0,
    offset: 0,
    labels: Array.from({ length: count }, (_, i) => i),
  }
}
const maxAxis = 65535
function axisCount(token: string) {
  const count = positiveInteger(token, 'axis length')
  if (count > maxAxis) throw Error('Axis length exceeds 65535')
  return count
}

export function annotation(node: A2lNode, label: string) {
  return children(node, 'ANNOTATION')
    .find((n) => field(n, 'ANNOTATION_LABEL', 0)?.[0] === label)
    ?.children.find((n) => n.kind === 'ANNOTATION_TEXT')?.args
}

function categories(module: A2lNode, diagnostics: string[]) {
  const functions = byName(module, 'FUNCTION')
  const nested = new Set<string>()
  for (const fn of functions.values()) {
    for (const list of children(fn, 'SUB_FUNCTION')) for (const id of list.args) nested.add(id)
  }
  const result = new Map<string, string>()
  const seen = new Set<string>()
  function walk(id: string, path: string[], ancestors: string[]) {
    if (ancestors.includes(id)) {
      diagnostics.push('Circular SUB_FUNCTION at ' + id)
      return
    }
    if (seen.has(id)) return
    seen.add(id)
    const fn = functions.get(id)
    if (!fn) {
      diagnostics.push('Missing SUB_FUNCTION ' + id)
      return
    }
    const here = [...path, fn.args[1] || id]
    for (const list of fn.children) {
      if (list.kind === 'SUB_FUNCTION')
        for (const sub of list.args) walk(sub, here, [...ancestors, id])
      if (list.kind === 'DEF_CHARACTERISTIC' || list.kind === 'REF_CHARACTERISTIC') {
        for (const name of list.args) {
          if (result.has(name) && result.get(name) !== here.join(' / '))
            diagnostics.push(name + ': multiple FUNCTION paths, using first')
          else result.set(name, here.join(' / '))
        }
      }
    }
  }
  for (const id of functions.keys()) if (!nested.has(id)) walk(id, [], [])
  for (const id of functions.keys()) if (!seen.has(id)) walk(id, [], [])
  return result
}
export function parseA2l(source: string, options: A2lOptions = {}): A2lDefinition {
  return resolveTree(readTree(source, options), options)
}
export async function parseA2lStream(
  source: AsyncIterable<string>,
  options: A2lOptions & { totalChars?: number } = {},
): Promise<A2lDefinition> {
  return resolveTree(await readTreeStream(source, options), options)
}
function resolveTree(
  { root, skipped }: ReturnType<typeof readTree>,
  options: A2lOptions,
): A2lDefinition {
  const diagnostics = [...skipped].map(([name, n]) => 'Skipped ' + n + ' ' + name + ' block(s)')
  auditFields(root, diagnostics)
  const version = field(root, 'ASAP2_VERSION', 0, 2)?.map(number)
  const dialect =
    version && (version[0] > 1 || (version[0] === 1 && version[1] >= 60)) ? 'asam' : 'asam-legacy'
  const project = children(root, 'PROJECT')[0]
  if (!project) throw Error('A2L is missing PROJECT')
  const modules = children(project, 'MODULE')
  const mod = options.module ? modules.find((m) => m.args[0] === options.module) : modules[0]
  if (!mod) throw Error('A2L module not found')
  for (const other of modules)
    if (other !== mod) diagnostics.push('Skipped module ' + other.args[0])
  const common = children(mod, 'MOD_COMMON')[0]
  const par = children(mod, 'MOD_PAR')[0]
  const delta = options.addressOffset ?? 0
  const segments = par
    ? children(par, 'MEMORY_SEGMENT').map((n) => ({
        name: n.args[0],
        description: n.args[1],
        type: n.args[2],
        memory: n.args[3],
        attribute: n.args[4],
        address: number(n.args[5]) + delta,
        size: positiveInteger(n.args[6], 'segment size'),
        offsets: n.args.slice(7, 12).map(number),
      }))
    : []
  const pack: A2lDefinition = {
    version: 1,
    name: mod.args[1] || mod.args[0],
    items: [],
    diagnostics,
    segments,
    computed: [],
  }
  const matchingSegments =
    options.mapSingleSegment && options.image
      ? segments.filter((segment) => segment.size === options.image!.length)
      : []
  if (matchingSegments.length === 1) pack.recommendedFileOffset = -matchingSegments[0].address
  const imageDelta = pack.recommendedFileOffset ?? options.imageDelta ?? 0
  if (segments.length === 1) pack.regionSize = segments[0].size
  const epk = field(par, 'EPK', 1)?.[0]
  const epkAddress = field(par, 'ADDR_EPK', 1)?.[0]
  if (epk && epkAddress) {
    pack.epk = { value: epk, address: number(epkAddress) + delta }
    const positions = par?.optional?.get('ADDR_EPK')
    if (Array.isArray(positions))
      pack.epk.additionalAddresses = positions.slice(1).map((i) => number(par!.args[i + 1]) + delta)
  }
  const layouts = byName(mod, 'RECORD_LAYOUT')
  const methods = byName(mod, 'COMPU_METHOD')
  const commons = byName(mod, 'AXIS_PTS')
  const tabs = new Map([
    ...byName(mod, 'COMPU_TAB'),
    ...byName(mod, 'COMPU_VTAB'),
    ...byName(mod, 'COMPU_VTAB_RANGE'),
  ])
  const paths = categories(mod, diagnostics)
  const commonOrder = field(common, 'BYTE_ORDER', 1)?.[0]
  const commonDeposit = field(common, 'DEPOSIT', 1)?.[0]
  const normalizationRefs = new Map<Axis, string>()
  const scalarGroups = new Map<string, { item: MapItem; meta: string[] }[]>()
  const paddedRows = new Map<string, { item: MapItem; meta: string[] }[]>()
  const conversionCache = new Map<string, Partial<Format>>()
  const format = (
    name: string,
    node: A2lNode,
    start: number,
    inherited?: string,
  ): Partial<Format> => {
    if (!conversionCache.has(name))
      conversionCache.set(name, conversion(name, methods, tabs, dialect))
    const fmt = { ...conversionCache.get(name) }
    fmt.big = endian(field(node, 'BYTE_ORDER', start)?.[0] ?? inherited ?? commonOrder)
    if (fmt.math) {
      try {
        compileExpression(fmt.math)
      } catch (error) {
        fmt.unsupportedEquation = (error as Error).message
      }
    }
    const pattern = field(node, 'FORMAT', start)?.[0]
    if (pattern) fmt.digits = precision(pattern)
    return fmt
  }
  const layout = (name: string) => {
    const record = layouts.get(name)
    if (!record) throw Error('Missing RECORD_LAYOUT ' + name)
    return record
  }
  function differenceConvention(axis: A2lNode, descriptor?: A2lNode): NonNullable<Axis['deposit']> {
    const convention =
      annotation(axis, 'tunerbro.difference')?.[0] ??
      (descriptor && annotation(descriptor, 'tunerbro.difference')?.[0]) ??
      options.differenceConvention
    if (convention !== 'first-plus-deltas' && convention !== 'maximum-minus-deltas')
      throw Error('DEPOSIT DIFFERENCE requires a verified differenceConvention for this image')
    return convention
  }
  function itemFrom(n: A2lNode): A2lItem {
    const [id, description] = n.args
    const isMeasurement = n.kind === 'MEASUREMENT'
    const [lo, hi] = (
      field(n, 'LIMITS', isMeasurement ? 8 : 9, 2) ??
      n.args.slice(isMeasurement ? 6 : 7, isMeasurement ? 8 : 9)
    ).map(number)
    if (!(lo <= hi)) throw Error('Invalid physical limits')
    const recordType = isMeasurement ? 'MEASUREMENT' : n.args[2]
    const supported = [
      'MEASUREMENT',
      'VALUE',
      'VAL_BLK',
      'ASCII',
      'CURVE',
      'MAP',
      'CUBOID',
      'CUBE_4',
      'CUBE_5',
    ]
    if (!supported.includes(recordType))
      throw Error('Unsupported characteristic type ' + recordType)
    const extraStart = isMeasurement ? 8 : 9
    const encoding = field(n, 'ENCODING', extraStart)?.[0]
    if (recordType === 'ASCII' && encoding)
      throw Error('The byte-string editor cannot decode ENCODING ' + encoding)
    if (field(n, 'ECU_ADDRESS_EXTENSION', extraStart)?.some((v) => number(v) !== 0))
      throw Error('Extended ECU address space')
    if (
      field(n, 'ADDRESS_TYPE', extraStart)?.[0] &&
      field(n, 'ADDRESS_TYPE', extraStart)?.[0] !== 'DIRECT'
    )
      throw Error('Indirect ECU address')
    if (n.children.some((c) => c.kind === 'VIRTUAL_CHARACTERISTIC' || c.kind === 'VIRTUAL'))
      throw Error('Virtual object has no stored value')
    const order = field(n, 'BYTE_ORDER', isMeasurement ? 8 : 9)?.[0] ?? commonOrder
    const conv = format(n.args[isMeasurement ? 3 : 6], n, isMeasurement ? 8 : 9)
    const unit = field(n, 'PHYS_UNIT', isMeasurement ? 8 : 9)?.[0]
    if (unit) conv.unit = unit
    const address = number(isMeasurement ? field(n, 'ECU_ADDRESS', 8)?.[0] : n.args[3]) + delta
    if (!Number.isSafeInteger(address) || address < 0)
      throw Error('Address falls outside the mapped image')
    const meta = annotation(n, 'tunerbro.item')
    const name = meta?.[0] ?? field(n, 'DISPLAY_IDENTIFIER', isMeasurement ? 8 : 9)?.[0] ?? id
    const axes: Axis[] = []
    let variableCounts = false
    const descs = children(n, 'AXIS_DESCR')
    for (const ad of descs) {
      const [kind, input, method, max] = ad.args
      let axis: Axis = {
        bits: 8,
        count: axisCount(max),
        limits: [number(ad.args[4]), number(ad.args[5])],
        offset: 0,
        stride: 0,
        ...format(method, ad, 6, order),
        name:
          annotation(ad, 'tunerbro.axis')?.[0] ??
          (input === 'NO_INPUT_QUANTITY' ? undefined : input),
      }
      if (axis.limits![0] > axis.limits![1]) throw Error('Invalid axis physical limits')
      if (kind === 'STD_AXIS' && (field(ad, 'DEPOSIT', 6)?.[0] ?? commonDeposit) === 'DIFFERENCE')
        axis.deposit = differenceConvention(ad)
      if (field(ad, 'READ_ONLY', 6, 0)) axis.readOnly = 'A2L prohibits axis changes'
      if (axis.unsupportedEquation) axis.readOnly = axis.unsupportedEquation
      const namedAxis = field(ad, 'PHYS_UNIT', 6)?.[0]
      if (namedAxis) axis.unit = namedAxis
      if (kind === 'FIX_AXIS') {
        const list = children(ad, 'FIX_AXIS_PAR_LIST')[0]?.args.map(number)
        const dist = field(ad, 'FIX_AXIS_PAR_DIST', 6, 3)
        const params = dist ?? field(ad, 'FIX_AXIS_PAR', 6, 3)
        if (list) axis.labels = list
        else if (params) {
          const count = axisCount(params[2])
          const step = dist ? number(params[1]) : 2 ** number(params[1])
          axis.labels = Array.from({ length: count }, (_, i) => number(params[0]) + i * step)
        } else throw Error('Missing fixed axis parameters')
        if (!axis.labels.length || axis.labels.length > axis.count)
          throw Error('Fixed axis length exceeds declared count')
        axis.count = axis.labels.length
        if (axis.conversion?.kind === 'verbal') {
          const ranges = axis.conversion.ranges
          axis.labelText = axis.labels.map(
            (v) => ranges.find(([a, b]) => v >= a && v <= b)?.[2] ?? null,
          )
        } else if (
          axis.scale !== undefined ||
          axis.add !== undefined ||
          axis.math ||
          axis.conversion
        ) {
          const bounds: [number, number] = [number(ad.args[4]), number(ad.args[5])]
          axis.labels = axis.labels.map((v) => shown(axis, v, bounds))
          if (!axis.labels.every(Number.isFinite))
            throw Error('Fixed axis conversion has no unique physical value')
          delete axis.math
          delete axis.conversion
          delete axis.scale
          delete axis.add
        }
      } else if (kind === 'CURVE_AXIS') {
        const ref = field(ad, 'CURVE_AXIS_REF', 6)?.[0]
        if (!ref) throw Error('Missing CURVE_AXIS_REF')
        axis.labels = defaultAxis(axis.count).labels
        normalizationRefs.set(axis, ref)
      } else if (kind === 'COM_AXIS' || kind === 'RES_AXIS') {
        const key = field(ad, 'AXIS_PTS_REF', 6)?.[0] ?? ''
        const ac = commons.get(key)
        if (!ac) throw Error('Missing AXIS_PTS_REF ' + key)
        if ((field(ac, 'DEPOSIT', 10)?.[0] ?? commonDeposit) === 'DIFFERENCE') {
          if (kind === 'RES_AXIS')
            throw Error('Difference-deposited rescaling pairs are unsupported')
          axis.deposit = differenceConvention(ac, ad)
        }
        const commonBig = endian(field(ac, 'BYTE_ORDER', 10)?.[0] ?? commonOrder)
        variableCounts ||= layout(ac.args[4]).args.some((term) =>
          /^NO_(?:RESCALE|AXIS_PTS)_/.test(term),
        )
        if (kind === 'RES_AXIS') {
          const pairs = rescalePairs({
            layout: layout(ac.args[4]),
            address: number(ac.args[2]) + delta,
            axes: [],
            common,
            big: commonBig,
            image: options.image,
            addressOffset: delta,
            imageDelta,
          })
          axis.derived = {
            kind: 'rescale',
            pairs: { ...format(method, ad, 6), ...pairs, big: commonBig, limits: axis.limits },
          }
          axis.descending = pairs.descending
          axis.labels = defaultAxis(axis.count).labels
          axes.push(axis)
          continue
        }
        axis.count = axisCount(ac.args[7])
        const rec = resolveRecord({
          layout: layout(ac.args[4]),
          address: number(ac.args[2]) + delta,
          axes: [axis],
          common,
          big: commonBig,
          image: options.image,
          addressOffset: delta,
          imageDelta,
        })
        const stored = rec.axes.get(0)
        if (!stored) throw Error('Common axis layout has no AXIS_PTS_X')
        // The common record owns storage. The referencing descriptor owns display conversion and units.
        axis = { ...axis, ...stored, big: commonBig }
        if (
          field(ac, 'READ_ONLY', 10, 0) ||
          field(ac, 'CALIBRATION_ACCESS', 10)?.[0] === 'NO_CALIBRATION'
        )
          axis.readOnly = 'A2L prohibits common axis changes'
      } else if (kind !== 'STD_AXIS') throw Error('Unsupported axis type ' + kind)
      axes.push(axis)
    }
    const expected =
      ({ CURVE: 1, MAP: 2, CUBOID: 3, CUBE_4: 4, CUBE_5: 5 } as Record<string, number>)[
        recordType
      ] ?? 0
    if (axes.length !== expected) throw Error('Expected ' + expected + ' AXIS_DESCR blocks')
    if (!axes.length && ['VAL_BLK', 'ASCII', 'MEASUREMENT'].includes(recordType)) {
      const pos = fieldPosition(n, 'MATRIX_DIM', isMeasurement ? 8 : 9)
      const sizes: number[] = []
      if (pos >= 0) {
        for (const v of n.args.slice(pos + 1)) {
          if (!/^\d+$/.test(v)) break
          sizes.push(axisCount(v))
        }
        while (sizes.length > 1 && sizes.at(-1) === 1) sizes.pop()
        if (!sizes.length || sizes.length > 3) throw Error('Unsupported MATRIX_DIM length')
        const count = field(n, isMeasurement ? 'ARRAY_SIZE' : 'NUMBER', extraStart)?.[0]
        if (count && number(count) !== sizes.reduce((total, size) => total * size, 1))
          throw Error('MATRIX_DIM product disagrees with the declared element count')
      } else
        sizes.push(
          axisCount(
            field(n, isMeasurement ? 'ARRAY_SIZE' : 'NUMBER', isMeasurement ? 8 : 9)?.[0] ?? '1',
          ),
        )
      for (const size of sizes) axes.push(defaultAxis(size))
    }
    if (!isMeasurement)
      variableCounts ||= layout(n.args[4]).args.some((term) => /^NO_AXIS_PTS_/.test(term))
    const rec = isMeasurement
      ? undefined
      : resolveRecord({
          layout: layout(n.args[4]),
          address,
          common,
          axes,
          big: !!conv.big,
          image: options.image,
          addressOffset: delta,
          imageDelta,
        })
    const type = isMeasurement ? dataType(n.args[2]) : undefined
    const width = (type?.bits ?? 8) / 8
    const measurementOrder = isMeasurement ? (field(n, 'LAYOUT', 8)?.[0] ?? 'ROW_DIR') : 'ROW_DIR'
    if (!['ROW_DIR', 'COLUMN_DIR'].includes(measurementOrder))
      throw Error('Unsupported measurement layout ' + measurementOrder)
    const column = measurementOrder === 'COLUMN_DIR'
    const data =
      rec?.data ??
      (type && {
        ...type,
        offset: address,
        colStride: column ? width * (axes[1]?.count ?? 1) : width,
        rowStride: column ? width : width * (axes[0]?.count ?? 1),
        planeStride: width * (axes[0]?.count ?? 1) * (axes[1]?.count ?? 1),
      })
    if (!data) throw Error('Missing FNC_VALUES')
    descs.forEach((ad, i) => {
      const stored = rec?.axes.get(i)
      if (ad.args[0] === 'STD_AXIS' && !stored)
        throw Error('No stored axis field for STD_AXIS ' + i)
      if (ad.args[0] !== 'STD_AXIS' && stored) throw Error('Conflicting stored and external axes')
      if (stored) Object.assign(axes[i], stored)
      if (axes[i].unsupportedInverse)
        axes[i].readOnly = 'Unsupported inverse formula: ' + axes[i].unsupportedInverse
      if (axes[i].math && !axes[i].inverseMath && !axes[i].labels && !axes[i].readOnly) {
        axes[i].readOnly = 'A2L FORM method has no FORMULA_INV'
        diagnostics.push(name + ': axis is read-only: ' + axes[i].readOnly)
      }
      if (axes[i].deposit && (axes[i].signed || axes[i].float || axes[i].bits > 32))
        throw Error('Signed or floating-point difference axes are unsupported')
      if (
        (axes[i].derived || normalizationRefs.has(axes[i])) &&
        axes[i].labels?.length !== axes[i].count
      )
        axes[i].labels = defaultAxis(axes[i].count).labels
    })
    const mask = field(n, 'BIT_MASK', isMeasurement ? 8 : 9)
    const ext = field(n, 'EXTENDED_LIMITS', isMeasurement ? 8 : 9, 2)?.map(number)
    let readOnly: string | undefined
    if (isMeasurement) readOnly = 'A2L measurement'
    else if (
      field(n, 'READ_ONLY', 9, 0) ||
      field(n, 'CALIBRATION_ACCESS', 9)?.[0] === 'NO_CALIBRATION'
    )
      readOnly = 'A2L prohibits calibration'
    else if (
      n.children.some(
        (c) => c.kind === 'DEPENDENT_CHARACTERISTIC' || c.kind === 'VIRTUAL_CHARACTERISTIC',
      )
    )
      readOnly = 'Computed characteristic'
    const item: A2lItem = {
      a2l: { tableType: recordType, variableCounts },
      id,
      name,
      kind: isMeasurement
        ? 'measurement'
        : recordType === 'ASCII'
          ? 'ascii'
          : recordType === 'VALUE'
            ? 'value'
            : 'table',
      origin: 'a2l',
      address,
      category: paths.get(id),
      note: description,
      readOnly,
      x: axes[0] ?? defaultAxis(1),
      y: axes[1] ?? defaultAxis(1),
      data: { ...data, ...conv },
      limits: [lo, hi],
    }
    if (meta?.[3]) item.data.name = meta[3]
    if (!item.readOnly && item.kind !== 'ascii') {
      const why =
        item.data.math && !item.data.inverseMath && !item.data.unsupportedEquation
          ? 'A2L FORM method has no FORMULA_INV'
          : readOnlyReason(item)
      if (why) {
        item.readOnly = why
        diagnostics.push(item.name + ' is read-only: ' + why)
      }
    }
    if (meta?.[1]) item.address = number(meta[1]) + delta
    if (meta?.[2] === 'flag') item.kind = 'flag'
    if (axes.length > 3) {
      const higher = axes.slice(2)
      const planes = higher.reduce((count, axis) => count * axis.count, 1)
      if (planes > 65535) throw Error('More than 65535 selectable planes')
      item.a2l!.higherAxes = higher
      item.z = defaultAxis(planes)
      item.z.components = higher
      if (planes <= 4096 && higher.every((axis) => !!axis.labels)) {
        item.z.labelText = Array.from({ length: planes }, (_, index) => {
          let at = index
          return higher
            .map((axis, dim) => {
              const point = at % axis.count
              at = Math.floor(at / axis.count)
              return (
                (axis.name || ['Z', '4', '5'][dim]) +
                ' ' +
                (axis.labelText?.[point] ?? axis.labels![point])
              )
            })
            .join(' / ')
        })
      }
      diagnostics.push(
        name +
          ': ' +
          higher.map((axis) => axis.count).join(' × ') +
          ' higher-axis combinations shown as ' +
          planes +
          ' planes',
      )
    } else if (axes[2]) item.z = axes[2]
    if (mask) {
      item.mask = number(mask[0])
      if (
        !Number.isSafeInteger(item.mask) ||
        item.mask <= 0 ||
        item.mask >= 2 ** item.data.bits ||
        item.data.float
      )
        throw Error('Invalid BIT_MASK')
    }
    if (ext) item.extendedLimits = [ext[0], ext[1]]
    if (rec) item.end = rec.end
    for (const a of axes) {
      if (a.unsupportedEquation)
        diagnostics.push(item.name + ': axis shows stored values: ' + a.unsupportedEquation)
    }
    const scalar = annotation(n, 'tunerbro.strided-curve')
    if (scalar) {
      const group = scalarGroups.get(scalar[0]) ?? []
      group.push({ item, meta: scalar })
      scalarGroups.set(scalar[0], group)
    }
    const row = annotation(n, 'tunerbro.padded-row')
    if (row) {
      const group = paddedRows.get(row[0]) ?? []
      group.push({ item, meta: row })
      paddedRows.set(row[0], group)
    }
    return item
  }
  for (const n of [
    ...byName(mod, 'CHARACTERISTIC').values(),
    ...byName(mod, 'MEASUREMENT').values(),
  ]) {
    try {
      const virtual = n.children.find((c) => c.kind === 'VIRTUAL_CHARACTERISTIC')
      const dependent = n.children.find((c) => c.kind === 'DEPENDENT_CHARACTERISTIC')
      if (virtual || dependent) {
        const formula = (virtual ?? dependent)!
        if (!formula.args[0]) throw Error('Missing computed characteristic formula')
        let expression = formula.args[0],
          unsupportedEquation: string | undefined
        try {
          expression = compileExpression(expression, dialect, true).native!
        } catch (error) {
          unsupportedEquation = (error as Error).message
          diagnostics.push(n.args[0] + ': unsupported computed formula: ' + unsupportedEquation)
        }
        pack.computed.push({
          id: n.args[0],
          name: field(n, 'DISPLAY_IDENTIFIER', 9)?.[0] ?? n.args[0],
          description: n.args[1],
          kind: virtual ? 'virtual' : 'dependent',
          shape: n.args[2],
          formula: expression,
          unsupportedEquation,
          refs: formula.args.slice(1),
          limits: [number(n.args[7]), number(n.args[8])],
          category: paths.get(n.args[0]),
          format: format(n.args[6], n, 9),
        })
        if (virtual) {
          diagnostics.push(
            n.args[0] +
              ': virtual characteristic available through evaluateComputed; no addressable cells',
          )
          continue
        }
        diagnostics.push(n.args[0] + ': dependent characteristic is read-only')
      }
      pack.items.push(itemFrom(n))
    } catch (error) {
      diagnostics.push(n.kind + ' ' + n.args[0] + ' skipped: ' + (error as Error).message)
    }
  }
  if (paddedRows.size) {
    const reserved = new Set(pack.items.map((m) => m.id))
    const referenced = new Set(pack.computed.flatMap((c) => [c.id, ...c.refs]))
    const replacements = new Map<MapItem, MapItem | null>()
    for (const [id, rows] of paddedRows) {
      try {
        if (
          !id ||
          reserved.has(id) ||
          referenced.has(id) ||
          rows.some((r) => referenced.has(r.item.id))
        )
          throw Error('conflicting characteristic reference')
        const table = joinPaddedRows(id, rows)
        for (const row of rows) replacements.set(row.item, null)
        replacements.set(rows[0].item, table)
      } catch (error) {
        diagnostics.push(id + ': retained individual row maps: ' + (error as Error).message)
      }
    }
    pack.items = pack.items.flatMap((m) => (replacements.has(m) ? (replacements.get(m) ?? []) : m))
  }
  const byId = new Map(pack.items.map((m) => [m.id, m]))
  const formulas = new Map(pack.computed.map((item) => [item.id, item]))
  const pending: { id: string; target: string }[] = []
  for (const computed of pack.computed) {
    for (const id of computed.refs) {
      if (!byId.has(id) && !formulas.has(id))
        diagnostics.push(computed.name + ': missing computed input ' + id)
      if (computed.kind === 'dependent') pending.push({ id, target: computed.name })
    }
  }
  // A virtual input can hide other stored parameters that would invalidate a dependent value.
  const protectedInputs = new Set<string>()
  while (pending.length) {
    const { id, target } = pending.pop()!
    if (protectedInputs.has(id)) continue
    protectedInputs.add(id)
    const stored = byId.get(id)
    if (stored && !stored.readOnly) {
      stored.readOnly = 'Editing this input requires atomic recalculation of ' + target
      diagnostics.push(stored.name + ': ' + stored.readOnly)
    }
    const nested = formulas.get(id)
    if (nested) for (const id of nested.refs) pending.push({ id, target })
  }
  pack.items = pack.items.filter((m) => {
    const model = m as A2lItem
    for (const axis of [m.x, m.y, ...(model.a2l?.higherAxes ?? (m.z ? [m.z] : []))]) {
      const id = normalizationRefs.get(axis)
      if (!id) continue
      const curve = byId.get(id)
      if (
        !curve ||
        curve === m ||
        (curve as A2lItem).a2l?.tableType !== 'CURVE' ||
        curve.x.derived ||
        normalizationRefs.has(curve.x)
      ) {
        diagnostics.push(m.name + ': skipped; missing or chained normalization curve ' + id)
        return false
      }
      axis.derived = { kind: 'normalization', source: curve }
      axis.unit = curve.x.unit
      axis.digits = curve.x.digits
    }
    return true
  })
  for (const [id, group] of scalarGroups) {
    // Only reassemble when the scalar records themselves prove the claimed spacing.
    try {
      group.sort((a, b) => number(a.meta[1]) - number(b.meta[1]))
      const first = group[0]
      const size = axisCount(first.meta[2])
      if (group.length !== size || size < 2) throw Error('incomplete group')
      const stride = group[1].item.data.offset - first.item.data.offset
      if (
        stride <= 0 ||
        !group.every(
          (g, i) =>
            g.item.kind === 'value' &&
            number(g.meta[1]) === i &&
            number(g.meta[2]) === size &&
            g.item.data.offset === first.item.data.offset + i * stride &&
            typeKey(g.item) === typeKey(first.item),
        )
      )
        throw Error('inconsistent scalar members')
      const x = defaultAxis(size)
      x.labels = group.map((g) => number(g.meta[3]))
      x.labelText = group.map((g) => g.meta[4] || null)
      const y = defaultAxis(1)
      y.labels = [number(first.meta[6] ?? '0')]
      if (first.meta[7]) y.labelText = [first.meta[7]]
      const item: MapItem = {
        ...first.item,
        id,
        name: first.meta[5],
        kind: 'table',
        x,
        y,
        data: {
          ...first.item.data,
          colStride: stride,
          rowStride: stride * (size - 1) + first.item.data.bits / 8,
        },
        end: group[size - 1].item.end,
      }
      const members = new Set(group.map((g) => g.item))
      const index = pack.items.indexOf(first.item)
      pack.items = pack.items.filter((it) => !members.has(it))
      pack.items.splice(index, 0, item)
    } catch (error) {
      diagnostics.push(id + ': retained individual scalar members: ' + (error as Error).message)
    }
  }
  return pack
}
function typeKey(item: MapItem) {
  const { offset, ...format } = item.data
  void offset
  return JSON.stringify([format, item.mask, item.limits, item.readOnly])
}
function joinPaddedRows(id: string, rows: { item: MapItem; meta: string[] }[]): MapItem {
  rows.sort((a, b) => number(a.meta[1]) - number(b.meta[1]))
  const { item: first, meta } = rows[0]
  const count = axisCount(meta[2])
  if (rows.length !== count || count < 2 || !meta[3]) throw Error('incomplete group')
  const width = first.data.bits / 8
  const stride = rows[1].item.data.offset - first.data.offset
  if (stride <= first.x.count * width) throw Error('invalid row spacing')
  function rowFormat(m: MapItem) {
    const { labels, labelText, conversion, ...y } = m.y
    return JSON.stringify([typeKey(m), m.x, y, m.category, m.note, m.extendedLimits])
  }
  const format = rowFormat(first)
  const labels: number[] = [],
    labelText: (string | null)[] = []
  for (const [i, { item: m, meta: row }] of rows.entries()) {
    if (
      m.kind !== 'table' ||
      m.z ||
      !m.x.labels ||
      m.x.derived ||
      m.y.derived ||
      m.y.labels?.length !== 1 ||
      m.y.count !== 1 ||
      (m.y.conversion && m.y.conversion.kind !== 'verbal') ||
      number(row[1]) !== i ||
      number(row[2]) !== count ||
      row[3] !== meta[3] ||
      m.data.colStride !== width ||
      m.data.offset !== first.data.offset + i * stride ||
      rowFormat(m) !== format
    )
      throw Error('inconsistent row maps')
    labels.push(m.y.labels[0])
    labelText.push(m.y.labelText?.[0] ?? null)
  }
  const y = { ...first.y, count, labels }
  delete y.conversion
  if (labelText.some(Boolean)) y.labelText = labelText
  else delete y.labelText
  return {
    ...first,
    id,
    name: meta[3],
    y,
    data: { ...first.data, rowStride: stride },
    end: rows[count - 1].item.end,
  }
}
export function matchesA2lEpk(pack: DefinitionPack, image: Uint8Array, delta = 0) {
  if (!pack.epk?.value) return false
  const { value, address, additionalAddresses = [] } = pack.epk
  for (const location of [address, ...additionalAddresses]) {
    const start = location + delta
    if (!Number.isInteger(start) || start < 0 || start + value.length > image.length) return false
    for (let i = 0; i < value.length; i++)
      if (image[start + i] !== value.charCodeAt(i)) return false
  }
  return true
}
