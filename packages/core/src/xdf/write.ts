// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, DefinitionPack, Format, MapItem } from '../model'
import type { XdfPack } from './index'
import { escapeXml } from './xml'

function tag(key: string, value: string | number): string {
  return `<${key}>${escapeXml(String(value))}</${key}>`
}

function hex(n: number): string {
  return `0x${n.toString(16).toUpperCase()}`
}

function storage(
  format: Format,
  offset: number,
  base: number,
  extra: string,
  column = false,
): string {
  const { bits, big, float, signed } = format
  if (![8, 16, 32].includes(bits) || (float && bits !== 32))
    throw new Error(`Cannot export ${bits}-bit storage as XDF`)
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset - base < 0 ||
    offset - base > 0xffffffff
  )
    throw new Error('Invalid XDF storage address')
  const flags = (signed ? 1 : 0) | (big ? 0 : 2) | (column ? 4 : 0) | (float ? 0x10000 : 0)
  return `<EMBEDDEDDATA mmedtypeflags="${hex(flags)}" mmedaddress="${hex(offset - base)}" mmedelementsizebits="${bits}" ${extra}/>`
}

function equation(format: Format, shift = 0): string {
  if (format.math && /\b(?:bitxor|bitand|bitor|shiftleft|shiftright|bitnot|logicaland|logicalor|logicalnot)\s*\(/i.test(format.math))
    throw new Error('XDF cannot preserve this bitwise or logical A2L formula')
  if (format.inverseMath) throw new Error('XDF cannot preserve an explicit inverse formula')
  if (format.statusRanges?.length) throw new Error('XDF cannot represent conditional status labels')
  if (format.conversion)
    throw new Error(`Cannot write a ${format.conversion.kind} conversion as XDF`)
  let raw = format.math ?? 'X'
  if (!format.math) {
    if ((format.scale ?? 1) !== 1) raw += `*${format.scale}`
    if (format.add) raw += (format.add > 0 ? '+' : '') + String(format.add)
  }
  if (shift) raw = raw.replace(/\bX\b/gi, `(X/${2 ** shift})`)
  return `<MATH equation="${escapeXml(raw)}"><VAR id="X"/></MATH>`
}

function units(format: Format): string {
  const { name, unit } = format
  return (
    tag('units', name && unit ? `${name} (${unit})` : name || unit || '') +
    tag('decimalpl', format.digits ?? 0)
  )
}

function strideBits(n: number, size: number): number {
  if (!Number.isSafeInteger(n) || n <= 0)
    throw new Error('Cannot export nonpositive or nonintegral XDF stride')
  return n === size ? 0 : 8 * n
}

function writeAxis(a: Axis, id: string, base: number): string {
  if (a.descending) throw new Error('XDF cannot preserve descending physical storage')
  if (a.deposit) throw new Error('XDF cannot represent difference-encoded axes')
  if (a.derived) throw new Error(`XDF cannot represent a ${a.derived.kind} axis`)
  if (!Number.isSafeInteger(a.count) || a.count < 1 || a.count > 4096)
    throw new Error(`Invalid ${id} axis length`)
  let inner: string
  if (a.labels) {
    if (a.count !== a.labels.length) throw new Error(`Wrong number of ${id} labels`)
    const labels = a.labels
      .map((v, i) => `<LABEL index="${i}" value="${escapeXml(a.labelText?.[i] ?? String(v))}"/>`)
      .join('')
    inner = `<EMBEDDEDDATA mmedelementsizebits="16"/><embedinfo type="2"/>${labels}`
  } else {
    inner =
      storage(
        a,
        a.offset,
        base,
        `mmedcolcount="${a.count}" mmedmajorstridebits="${strideBits(a.stride, a.bits / 8)}" mmedminorstridebits="0"`,
      ) + '<embedinfo type="1"/>'
  }
  return `<XDFAXIS id="${id}" uniqueid="0x0">${inner}${units(a)}${tag('indexcount', a.count)}${equation(a)}</XDFAXIS>`
}

function plane(item: MapItem, index: number, base: number): string {
  const { data: d, x, y } = item
  const minor = d.rowStride - (x.count - 1) * d.colStride
  const columnMinor = d.colStride - (y.count - 1) * d.rowStride
  const column = columnMinor > 0 && (minor <= 0 || (y.count > 1 && d.colStride > d.rowStride))
  const width = d.bits / 8
  const majorBits = strideBits(column ? d.rowStride : d.colStride, width)
  const minorBits = strideBits(column ? columnMinor : minor, width)
  const address = d.offset + index * (d.planeStride ?? 0)
  const payload = storage(
    d,
    address,
    base,
    `mmedrowcount="${y.count}" mmedcolcount="${x.count}" mmedmajorstridebits="${majorBits}" mmedminorstridebits="${minorBits}"`,
    column,
  )
  return (
    writeAxis(x, 'x', base) +
    writeAxis(y, 'y', base) +
    `<XDFAXIS id="z">${payload}${units(d)}<outputtype>1</outputtype>${equation(d, item.shift)}</XDFAXIS>`
  )
}

/** Write a standard byte-order XDF. Addresses retain the imported BASEOFFSET convention. */
export function writeXdf(pack: DefinitionPack): string {
  const metadata = (pack as Partial<XdfPack>).xdf
  const base = metadata?.baseOffset ?? 0
  const categories = new Map<string, number>()
  const records: string[] = []
  for (const item of pack.items) {
    if (
      item.z &&
      [item.z, ...(item.z.components ?? [])].some((a) => a.descending || a.derived || a.deposit)
    ) {
      throw new Error(
        `${item.name}: XDF cannot preserve descending, derived, or difference-encoded plane storage`,
      )
    }
    if (
      !Number.isInteger(item.shift ?? 0) ||
      (item.shift ?? 0) < 0 ||
      (item.shift ?? 0) > 15 ||
      (item.kind !== 'table' && item.shift)
    ) {
      throw new Error(`${item.name} has an invalid table output shift`)
    }
    if (item.mask && item.kind !== 'flag')
      throw new Error(`${item.name}: XDF cannot represent a masked numeric field`)
    const member = item.category ?? (item.origin === 'scan' ? 'Found in the image' : '')
    let category = ''
    if (member) {
      if (!categories.has(member)) categories.set(member, categories.size)
      category = `<CATEGORYMEM index="0" category="${categories.get(member)! + 1}"/>`
    }
    const planes = item.z?.count ?? 1
    if (
      !Number.isInteger(planes) ||
      planes < 1 ||
      planes > 4096 ||
      (planes > 1 && !(item.data.planeStride! > 0))
    )
      throw new Error(`${item.name} has an invalid plane layout`)
    for (let i = 0; i < planes; i++) {
      let kind: string
      let inner: string
      if (item.kind === 'table') {
        kind = 'XDFTABLE'
        inner = plane(item, i, base)
      } else {
        if (item.kind !== 'flag' && item.kind !== 'value')
          throw new Error(`${item.name}: XDF cannot represent ${item.kind}`)
        if (item.x.count !== 1 || item.y.count !== 1 || planes !== 1)
          throw new Error(`${item.name} must contain a single value`)
        inner = storage(
          item.data,
          item.data.offset,
          base,
          'mmedmajorstridebits="0" mmedminorstridebits="0"',
        )
        if (item.kind === 'flag') {
          if (
            !Number.isInteger(item.mask) ||
            !item.mask ||
            item.mask < 0 ||
            item.mask >= 2 ** item.data.bits ||
            item.data.float
          ) {
            throw new Error(`${item.name} has an invalid bit mask`)
          }
          kind = 'XDFFLAG'
          inner += tag('mask', hex(item.mask))
        } else {
          kind = 'XDFCONSTANT'
          inner += units(item.data) + equation(item.data)
        }
      }
      const name = planes === 1 ? item.name : `${item.name} (plane ${i + 1} of ${planes})`
      records.push(
        `<${kind} uniqueid="${hex(records.length + 1)}" flags="0x0">${tag('title', name)}${item.note ? tag('description', item.note) : ''}${category}${inner}</${kind}>`,
      )
    }
  }
  let header =
    '<flags>0x1</flags>' +
    tag('deftitle', pack.name) +
    tag('description', metadata?.description ?? '') +
    '<author>tunerbro</author>'
  header += `<BASEOFFSET offset="${Math.abs(base)}" subtract="${Number(base < 0)}"/>`
  header +=
    '<DEFAULTS datasizeinbits="16" sigdigits="2" outputtype="1" signed="1" lsbfirst="1" float="0"/>'
  if (pack.regionSize)
    header += `<REGION type="0xFFFFFFFF" startaddress="${hex(metadata?.regionStart ?? 0)}" size="${hex(pack.regionSize)}" regionflags="0x0" name="Binary File" desc=""/>`
  for (const [name, index] of categories)
    header += `<CATEGORY index="${hex(index)}" name="${escapeXml(name)}"/>`
  return `<?xml version="1.0" encoding="UTF-8"?>\n<XDFFORMAT version="1.60">\n<XDFHEADER>${header}</XDFHEADER>\n${records.join('\n')}\n</XDFFORMAT>\n`
}
