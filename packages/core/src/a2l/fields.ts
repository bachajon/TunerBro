// SPDX-License-Identifier: AGPL-3.0-or-later
import { compileExpression, type ExpressionDialect } from '../expression'
import type { Format } from '../model'
import { number, positiveInteger } from './reader'
import type { A2lNode } from './reader'

const types: Record<string, Format> = {
  UBYTE: { bits: 8 },
  SBYTE: { bits: 8, signed: true },
  UWORD: { bits: 16 },
  SWORD: { bits: 16, signed: true },
  ULONG: { bits: 32 },
  SLONG: { bits: 32, signed: true },
  FLOAT32_IEEE: { bits: 32, float: true },
  FLOAT64_IEEE: { bits: 64, float: true },
}
export function dataType(name: string) {
  if (!Object.hasOwn(types, name)) throw Error('Unsupported record data type ' + name)
  return { ...types[name] }
}
export function typeName(fmt: Format) {
  const pair = Object.entries(types).find(
    ([, type]) =>
      type.bits === fmt.bits &&
      !!type.float === !!fmt.float &&
      (fmt.float || !!type.signed === !!fmt.signed),
  )
  if (!pair) throw Error('Unsupported data type (' + fmt.bits + ' bits)')
  return pair[0]
}

export function fieldPosition(node: A2lNode, key: string, start: number): number {
  if (!node.optional) return node.args.indexOf(key, start)
  const pos = node.optional.get(key)
  if (pos === -1) throw Error('Duplicate ' + key + ' in ' + node.kind)
  return (Array.isArray(pos) ? pos[0] : pos) ?? -1
}

export function field(
  node: A2lNode | undefined,
  key: string,
  start: number,
  count = 1,
): string[] | undefined {
  if (!node) return
  const at = fieldPosition(node, key, start)
  if (at < 0) return
  const values = node.args.slice(at + 1, at + 1 + count)
  if (values.length !== count) throw Error('Incomplete ' + key + ' in ' + node.kind)
  return values
}

export function endian(value: string | undefined) {
  if (!value || value === 'MSB_LAST' || value === 'BIG_ENDIAN') return false
  if (value === 'MSB_FIRST' || value === 'LITTLE_ENDIAN') return true
  throw Error('Unsupported BYTE_ORDER ' + value)
}

export function precision(pattern: string) {
  const match = /^%\d*\.(\d+)$/.exec(pattern)
  if (!match) throw Error('Unsupported numeric FORMAT ' + JSON.stringify(pattern))
  return Number(match[1])
}

export function conversion(
  name: string,
  methods: Map<string, A2lNode>,
  tables: Map<string, A2lNode>,
  dialect: ExpressionDialect,
): Partial<Format> {
  if (name === 'NO_COMPU_METHOD') return {}
  const m = methods.get(name)
  if (!m) throw Error('Missing COMPU_METHOD ' + name)
  const [, , kind, pattern, unit] = m.args
  const fmt: Partial<Format> = { unit, digits: precision(pattern) }
  const statusRef = field(m, 'STATUS_STRING_REF', 5)?.[0]
  if (statusRef) {
    const status = tables.get(statusRef)
    if (!status) throw Error('Missing status string table ' + statusRef)
    const table = verbalTable(status)
    if (table.defaultValue !== undefined) throw Error('Status string table has a default value')
    fmt.statusRanges = table.ranges
  }
  if (kind === 'IDENTICAL') return fmt
  if (kind === 'LINEAR') {
    const [scale, add] = (field(m, 'COEFFS_LINEAR', 5, 2) ?? []).map(number)
    if (scale === undefined) throw Error('Missing COEFFS_LINEAR in ' + name)
    return { ...fmt, scale, add }
  }
  if (kind === 'RAT_FUNC') {
    const coefficients = field(m, 'COEFFS', 5, 6)?.map(number)
    if (!coefficients) throw Error('Missing COEFFS in ' + name)
    return { ...fmt, conversion: { kind: 'rational', coefficients } }
  }
  if (kind === 'FORM') {
    const formula = m.children.find((n) => n.kind === 'FORMULA')
    if (!formula?.args[0]) throw Error('Missing FORMULA in ' + name)
    const forward = formula.args[0],
      inverse = field(formula, 'FORMULA_INV', 1)?.[0]
    try {
      const math = compileExpression(forward, dialect).native
      if (!inverse) return { ...fmt, math }
      try {
        return { ...fmt, math, inverseMath: compileExpression(inverse, dialect).native }
      } catch (error) {
        return { ...fmt, math, inverseMath: inverse, unsupportedInverse: (error as Error).message }
      }
    } catch (error) {
      return { ...fmt, math: forward, unsupportedEquation: (error as Error).message }
    }
  }
  const ref = field(m, 'COMPU_TAB_REF', 5)?.[0]
  const tab = ref && tables.get(ref)
  if (!tab) throw Error('Unsupported conversion or missing table in ' + name)
  const range = tab.kind === 'COMPU_VTAB_RANGE'
  const n = positiveInteger(tab.args[range ? 2 : 3], 'conversion table length')
  const args = tab.args.slice(range ? 3 : 4)
  if (kind === 'TAB_VERB' && ['COMPU_VTAB', 'COMPU_VTAB_RANGE'].includes(tab.kind)) {
    return { ...fmt, conversion: verbalTable(tab) }
  }
  if ((kind === 'TAB_INTP' || kind === 'TAB_NOINTP') && tab.kind === 'COMPU_TAB') {
    const pairs: [number, number][] = []
    for (let i = 0; i < n; i++) pairs.push([number(args[i * 2]), number(args[i * 2 + 1])])
    if (pairs.some(([v], i) => i > 0 && v <= pairs[i - 1][0]))
      throw Error('Conversion table keys must increase in ' + ref)
    const from = 4 + n * 2
    const numeric = field(tab, 'DEFAULT_VALUE_NUMERIC', from)?.[0]
    const text = field(tab, 'DEFAULT_VALUE', from)?.[0]
    if (numeric !== undefined && text !== undefined) throw Error('Conflicting defaults in ' + ref)
    const defaultValue = numeric === undefined ? text : number(numeric)
    return {
      ...fmt,
      conversion: { kind: 'table', pairs, interpolate: kind === 'TAB_INTP', defaultValue },
    }
  }
  throw Error('Incompatible conversion table ' + ref + ' for ' + kind)
}

function verbalTable(tab: A2lNode) {
  const range = tab.kind === 'COMPU_VTAB_RANGE'
  if (!range && tab.kind !== 'COMPU_VTAB') throw Error('Expected verbal table ' + tab.args[0])
  const count = positiveInteger(tab.args[range ? 2 : 3], 'verbal table length')
  const ranges: [number, number, string][] = []
  let at = range ? 3 : 4
  for (let i = 0; i < count; i++) {
    const from = number(tab.args[at++])
    const to = range ? number(tab.args[at++]) : from
    const label = tab.args[at++]
    if (to < from || label === undefined) throw Error('Invalid verbal table ' + tab.args[0])
    ranges.push([from, to, label])
  }
  return { kind: 'verbal' as const, ranges, defaultValue: field(tab, 'DEFAULT_VALUE', at)?.[0] }
}

export function hex(address: number) {
  if (!Number.isSafeInteger(address) || address < 0 || address > 0xffffffff)
    throw Error('Address outside 32-bit ECU memory: ' + address)
  return '0x' + address.toString(16).toUpperCase()
}

export function quote(value: string) {
  return '"' + value.replaceAll('\\', '\\\\').replaceAll('"', '\\"') + '"'
}
