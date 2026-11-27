// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, DefinitionPack, Format, MapItem } from '../model'
import { compileExpression } from '../expression'
import { equationDiagnostic } from '../values'
import { child, children, content, decodeXdf, parseXml, type Element } from './xml'
export { writeXdf } from './write'

export const xdfChecksumNotice =
  'Checksum declarations are omitted from definition exports. Your flashing tool handles checksum correction.'

export interface XdfPack extends DefinitionPack {
  diagnostics: string[]
  xdf: {
    /** Item offsets already include this adjustment. */
    baseOffset: number
    description: string
    regionStart: number
    dialect: 'standard' | 'yamaflash'
  }
}

export interface XdfOptions {
  /** Select the legacy YamaFlash ordering for an unsigned or modified derivative. */
  dialect?: 'standard' | 'yamaflash'
}

function integer(text?: string, fallback?: number): number {
  if (!text?.trim()) {
    if (fallback !== undefined) return fallback
    throw new Error('missing integer')
  }
  const value = text.trim()
  if (!/^[+-]?(?:0x[\da-f]+|\d+)$/i.test(value)) throw new Error(`invalid integer "${value}"`)
  const number = (value.startsWith('-') ? -1 : 1) * Number(value.replace(/^[+-]/, ''))
  if (!Number.isSafeInteger(number) || number < -0x80000000 || number > 0xffffffff)
    throw new Error(`integer out of range "${text}"`)
  return number
}

function stride(text: string | undefined, width: number): number {
  const bits = integer(text, 0)
  if (bits < 0 || bits % 8) throw new Error(`unsupported stride of ${bits} bits`)
  return bits === 0 ? width : bits / 8
}

function units(text: string): Pick<Format, 'name' | 'unit'> {
  if (!text) return {}
  const suffix = text.lastIndexOf(' (')
  if (suffix > 0 && text.endsWith(')'))
    return { name: text.slice(0, suffix), unit: text.slice(suffix + 2, -1) }
  return text.includes(' ') || Array.from(text).length > 8 ? { name: text } : { unit: text }
}

function dimension(text: string | undefined, axis: Element | undefined): number {
  const count = integer(text, 0) || integer(content(axis, 'indexcount'), 1)
  if (count < 1 || count > 4096) throw new Error(`unsupported axis length ${count}`)
  return count
}

interface Context {
  dialect: XdfPack['xdf']['dialect']
  base: number
  author: string
  diagnostics: string[]
  categories: Map<number, string>
}

function readFormat(
  node: Element,
  data: Element,
  context: Context,
  equation: string,
  why: (s: string) => void,
): Format {
  const bits =
    data.attrs.mmedelementsizebits !== undefined
      ? integer(data.attrs.mmedelementsizebits)
      : 8 * integer(data.attrs.mmedelementsize, 1)
  const flags = integer(data.attrs.mmedtypeflags, 0)
  if (bits !== 8 && bits !== 16 && bits !== 32) throw new Error(`unsupported ${bits}-bit element`)
  if (flags & 0x10000 && bits !== 32) throw new Error('floating-point storage requires 32 bits')
  const little = context.dialect === 'yamaflash' ? !(flags & 2) : !!(flags & 2)
  const f: Format = {
    bits,
    ...units(content(node, 'units')),
    digits: Math.min(6, Math.max(0, integer(content(node, 'decimalpl'), 0))),
  }
  if (flags & 1) f.signed = true
  if (flags & 0x10000) f.float = true
  if (!little && bits > 8) f.big = true
  if (equation && equation.toUpperCase() !== 'X') {
    try {
      const expression = compileExpression(equation)
      if (expression.affine && expression.affine.scale !== 0) {
        // Both host parsers derive the slope by subtracting the values at 0
        // and 1. Preserve that floating-point rounding after proving linearity:
        // a tiny ULP difference can change a one-decimal display at a tie.
        const add = expression.evaluate(0)
        const scale = expression.evaluate(1) - add
        if (!Number.isFinite(scale) || !Number.isFinite(add) || !scale) {
          f.math = equation
          why(`slope of "${equation}" cannot be represented at this precision`)
        } else {
          if (scale !== 1) f.scale = scale
          if (add !== 0) f.add = add
        }
      } else {
        f.math = equation
        if (!expression.invert) why(`equation "${equation}" has no unique inverse`)
      }
    } catch (error) {
      f.math = equation
      f.unsupportedEquation = error instanceof Error ? error.message : 'Unrecognized conversion'
      why(equationDiagnostic(f)!)
    }
  }
  return f
}

function axis(
  node: Element | undefined,
  count: number,
  context: Context,
  why: (s: string) => void,
): Axis {
  const data = child(node, 'EMBEDDEDDATA')
  if (node && data && data.attrs.mmedaddress !== undefined) {
    let reason: string | undefined
    const f = readFormat(
      node,
      data,
      context,
      child(node, 'MATH')?.attrs.equation ?? 'X',
      (message) => {
        reason = message
        why(message)
      },
    )
    const offset = integer(data.attrs.mmedaddress) + context.base
    if (offset < 0) throw new Error('axis before start of definition space')
    return {
      ...f,
      ...(reason && { readOnly: reason }),
      count,
      offset,
      stride: stride(data.attrs.mmedmajorstridebits, f.bits / 8),
    }
  }
  const labels = Array.from({ length: count }, (_, i) => i)
  const a: Axis = {
    bits: 16,
    count,
    offset: 0,
    stride: 2,
    signed: true,
    labels,
    ...units(content(node, 'units')),
    digits: Math.min(6, Math.max(0, integer(content(node, 'decimalpl'), 0))),
  }
  for (const label of children(node, 'LABEL')) {
    const index = integer(label.attrs.index)
    if (index < 0 || index >= count) continue
    const text = label.attrs.value ?? ''
    if (text.trim() && Number.isFinite(Number(text))) labels[index] = Number(text)
    else {
      a.labelText ??= Array<string | null>(count).fill(null)
      a.labelText[index] = text
    }
  }
  return a
}

function importItem(node: Element, id: string, context: Context): MapItem {
  const kind = node.tag === 'XDFTABLE' ? 'table' : node.tag === 'XDFCONSTANT' ? 'value' : 'flag'
  const axes = new Map(children(node, 'XDFAXIS').map((a) => [a.attrs.id?.toLowerCase(), a]))
  // The Ténéré generator puts a scalar inside XDFAXIS z, just like table values.
  const values = kind === 'table' || !child(node, 'EMBEDDEDDATA') ? axes.get('z') : node
  const embedded = child(values, 'EMBEDDEDDATA')
  if (!values || !embedded || !embedded.attrs.mmedaddress)
    throw new Error('no values stored in the image')
  const issues: string[] = []
  const readOnly = (s: string) => {
    issues.push(s)
  }
  const address = integer(embedded.attrs.mmedaddress) + context.base
  if (address < 0) throw new Error('value before start of definition space')
  const name = content(node, 'title') || `Unnamed 0x${address.toString(16).toUpperCase()}`
  let equation = child(values, 'MATH')?.attrs.equation ?? 'X'
  let shift = 0
  if (kind === 'table' && (context.author === 'YotaFlash' || context.author === 'tunerbro')) {
    const groups = Array.from(equation.matchAll(/\(X\/(\d+)\)/g))
    if (groups.length === 1) {
      const divisor = Number(groups[0]![1])
      const log = Math.log2(divisor)
      const unshifted = equation.replace(groups[0]![0], 'X')
      try {
        if (
          Number.isInteger(log) &&
          log >= 1 &&
          log <= 15 &&
          compileExpression(unshifted).affine?.scale
        ) {
          equation = unshifted
          shift = log
        }
      } catch {
        /* Keep the original expression for the diagnostic. */
      }
    }
  }
  const format = readFormat(values, embedded, context, equation, readOnly)
  const xCount = kind === 'table' ? dimension(embedded.attrs.mmedcolcount, axes.get('x')) : 1
  const yCount = kind === 'table' ? dimension(embedded.attrs.mmedrowcount, axes.get('y')) : 1
  const major = stride(embedded.attrs.mmedmajorstridebits, format.bits / 8)
  const minor = stride(embedded.attrs.mmedminorstridebits, format.bits / 8)
  const column = !!(integer(embedded.attrs.mmedtypeflags, 0) & 4)
  const x = axis(axes.get('x'), xCount, context, (s) =>
    context.diagnostics.push(`${name}, X axis: ${s}`),
  )
  const y = axis(axes.get('y'), yCount, context, (s) =>
    context.diagnostics.push(`${name}, Y axis: ${s}`),
  )
  const item: MapItem = {
    id,
    name,
    kind,
    address,
    origin: 'xdf',
    x,
    y,
    data: {
      ...format,
      offset: address,
      colStride: column ? (yCount - 1) * major + minor : major,
      rowStride: column ? major : (xCount - 1) * major + minor,
    },
  }
  const membership = children(node, 'CATEGORYMEM')
    .map((c) => context.categories.get(integer(c.attrs.category) - 1))
    .find(Boolean)
  const category =
    membership ??
    (node.attrs.categoryindex !== undefined
      ? context.categories.get(integer(node.attrs.categoryindex))
      : undefined)
  if (category) item.category = category
  const note = content(node, 'description')
  if (note) item.note = note
  if (shift) item.shift = shift
  if (kind === 'flag') {
    const mask = integer(content(node, 'mask'), 0)
    if (!mask || mask < 0 || mask >= 2 ** item.data.bits || item.data.float)
      throw new Error('invalid bit mask or flag format')
    item.mask = mask
    delete item.data.signed
  }
  if (issues.length) {
    item.readOnly = issues.join('. ')
    context.diagnostics.push(`${name}: ${item.readOnly}`)
  }
  return item
}

export function parseXdf(input: string | Uint8Array, options: XdfOptions = {}): XdfPack {
  const text = decodeXdf(input)
  const root = parseXml(text)
  if (root.tag !== 'XDFFORMAT') throw new Error('Expected an XDFFORMAT document')
  const header = child(root, 'XDFHEADER')
  const author = content(header, 'author')
  const yamahaGenerator =
    /^\s*<!--\s*Tenere 700 BRL-8591A-10 open XDF[^>]+Generated by tools\/gen_xdf\.py\s*-->/i.test(
      text,
    )
  const dialect =
    options.dialect ?? (yamahaGenerator || author === 'YamaFlash' ? 'yamaflash' : 'standard')
  const baseNode = child(header, 'BASEOFFSET')
  const base = baseNode
    ? integer(baseNode.attrs.offset, 0) * (integer(baseNode.attrs.subtract, 0) ? -1 : 1)
    : integer(content(header, 'baseoffset'), 0)
  const categories = new Map(
    children(header, 'CATEGORY').map((c) => [integer(c.attrs.index), c.attrs.name ?? '']),
  )
  const region = child(header, 'REGION')
  const diagnostics: string[] = []
  const context: Context = { author, dialect, base, categories, diagnostics }
  const items: MapItem[] = []
  const tags = ['XDFTABLE', 'XDFCONSTANT', 'XDFFLAG']
  for (const tag of tags) {
    for (const node of children(root, tag)) {
      try {
        items.push(importItem(node, `x${items.length}`, context))
      } catch (error) {
        diagnostics.push(
          `${content(node, 'title') || tag} left out: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
  }
  for (const node of root.children) {
    if (node.tag === 'XDFCHECKSUM') {
      if (!diagnostics.includes(xdfChecksumNotice)) diagnostics.push(xdfChecksumNotice)
    } else if (node.tag !== 'XDFHEADER' && !tags.includes(node.tag))
      diagnostics.push(`Unsupported XDF element ${node.tag} left out`)
  }
  const description = content(header, 'description')
  return {
    version: 1,
    name: content(header, 'deftitle') || description || 'Untitled XDF',
    items,
    diagnostics,
    regionSize: integer(region?.attrs.size ?? content(header, 'FILESIZE'), 0),
    xdf: {
      baseOffset: base,
      description,
      dialect,
      regionStart: integer(region?.attrs.startaddress, 0),
    },
  }
}
