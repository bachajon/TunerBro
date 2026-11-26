// SPDX-License-Identifier: GPL-3.0-or-later
import type { Axis, DefinitionPack, MapItem } from '../model'
import { parseXdf } from '../xdf/index'
import { yamaha as yamahaPlatform } from '../platforms/yamaha'

export interface BuiltinPack {
  file: string
  calibrations: readonly string[]
  platform: 'toyota' | 'yamaha'
}

function toyota(stem: string, calibrations: string[]): BuiltinPack {
  return { file: `${stem}.xdf`, calibrations, platform: 'toyota' }
}

export const builtinPacks: readonly BuiltinPack[] = [
  toyota('89663-04B31-04B33', ['89663-04B31-', '89663-04B33-']),
  toyota('89663-04A61', ['89663-04A61-']),
  toyota('89663-04B04', ['89663-04B04-']),
  toyota('89663-04B81-04B82-04B83', ['89663-04B81-', '89663-04B82-', '89663-04B83-']),
  toyota('89663-04C21', ['89663-04C21-']),
  toyota('89663-04A71-04A72', ['89663-04A71-', '89663-04A72-']),
  toyota('89663-04B42', ['89663-04B42-']),
  toyota('89663-04B91', ['89663-04B91-']),
  toyota('89663-04B14', ['89663-04B14-']),
  toyota('89665-04070', ['89665-04070-A']),
  toyota('89665-04072', ['89665-04072-']),
  toyota('89665-04014', ['89665-04014-']),
  toyota('89665-04041', ['89665-04041-']),
  toyota('89665-04101', ['89665-04101-']),
  { file: 'tenere.xdf', calibrations: ['BRL-8591A-10'], platform: 'yamaha' },
]

export const builtinFor = (calibrationId: string) =>
  builtinPacks.find((entry) => entry.calibrations.includes(calibrationId))
export const builtinNamed = (filename: string) =>
  builtinPacks.find((entry) => entry.file === filename)

function within(offset: number, width: number, runs: [number, number][], size: number): boolean {
  let low = offset
  let high = offset + width
  for (const [count, stride] of runs) {
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(stride)) return false
    const step = (count - 1) * stride
    low += Math.min(0, step)
    high += Math.max(0, step)
  }
  return Number.isSafeInteger(low) && Number.isSafeInteger(high) && low >= 0 && high <= size
}

export function itemFits(item: MapItem, imageSize: number, delta = 0): boolean {
  const axisFits = (a: Axis | undefined) =>
    !a ||
    (a.labels
      ? a.count === a.labels.length
      : within(a.offset + delta, a.bits / 8, [[a.count, a.stride]], imageSize))
  const d = item.data
  return (
    axisFits(item.x) &&
    axisFits(item.y) &&
    axisFits(item.z) &&
    within(
      d.offset + delta,
      d.bits / 8,
      [
        [item.z?.count ?? 1, d.planeStride ?? 0],
        [item.y.count, d.rowStride],
        [item.x.count, d.colStride],
      ],
      imageSize,
    )
  )
}

export interface LayoutOptions {
  platform?: BuiltinPack['platform']
  definitionOffset?: number
  name?: string
}

function sizeText(bytes: number) {
  return bytes > 0 && bytes % 0x10000 === 0 ? `${bytes / 0x100000} MiB` : `${bytes} bytes`
}

/** Returns a refusal reason if any region, extent, or checkable header fails. */
export function checkBuiltinLayout(
  pack: DefinitionPack,
  image: Uint8Array,
  options: LayoutOptions = {},
): string | null {
  const name = options.name ?? pack.name
  const yamaha = options.platform === 'yamaha'
  const delta = options.definitionOffset ?? (yamaha && image.length === 0x200000 ? 0x10000 : 0)
  if (!pack.regionSize) return `${name} gives no image size`
  if (image.length !== pack.regionSize + delta)
    return `${name} is for ${sizeText(pack.regionSize)} images; this one is ${sizeText(image.length)}`
  const outside = pack.items.filter((item) => !itemFits(item, image.length, delta)).length
  if (outside) return `${outside} of ${pack.items.length} items of ${name} lie outside the image`
  if (yamaha) {
    const identified = yamahaPlatform.detect(image)
    if (identified?.calibrationId !== 'BRL-8591A-10' || identified.definitionOffset !== delta) {
      return `${name} requires the BRL-8591A-10 calibration marker and matching RH850 application footer`
    }
    return null
  }
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength)
  let headers = 0
  let different = 0
  for (const { x, y } of pack.items) {
    if (x.labels || x.bits !== 16) continue
    headers++
    const first = x.offset + delta
    let valid = false
    if (first >= 8 && first <= image.length) {
      const before = (words: number) => view.getUint16(first - 2 * words, !x.big)
      valid = y.labels
        ? before(2) === x.count
        : [2, 3, 4].some((words) => before(words) === x.count && before(words - 1) === y.count)
    }
    if (!valid) different++
  }
  if (!headers) return `${name} has no table header to check the image against`
  return different ? `${different} of ${headers} table headers differ from ${name}` : null
}

function fanThreshold(id: string, state: string, offset: number): MapItem {
  const axis = (): Axis => ({ count: 1, labels: [0], offset: 0, stride: 2, bits: 16 })
  return {
    id,
    name: `Cooling fan — ${state} threshold`,
    kind: 'value',
    origin: 'builtin',
    category: 'Cooling',
    note: 'Thermistor sensor counts. The relationship to coolant temperature is nonlinear.',
    address: offset,
    x: axis(),
    y: axis(),
    data: { offset, bits: 8, colStride: 1, rowStride: 1, unit: 'raw' },
  }
}

function yamahaCategory(name: string) {
  if (/^(IAP Fuel|TPS Fuel) \//.test(name)) return 'Fuel Maps'
  if (name.startsWith('Ignition /')) return 'Ignition Maps'
  if (/^(ETV( \/| Decel \/| Limit)|Ign Trim \/|Ignition Dwell)/.test(name)) return 'Other Maps'
  return undefined
}

export type ReadPack = (filename: string) => string | Uint8Array | Promise<string | Uint8Array>

async function readBuiltin(entry: BuiltinPack, readFile: ReadPack) {
  const source = await readFile(entry.file)
  const pack = parseXdf(source, { dialect: entry.platform === 'yamaha' ? 'yamaflash' : 'standard' })
  if (pack.diagnostics?.length)
    throw new Error(`${entry.file} could not load completely: ${pack.diagnostics.join('. ')}`)
  for (const item of pack.items) {
    item.origin = 'builtin'
    if (entry.platform === 'yamaha') item.category = yamahaCategory(item.name) ?? item.category
  }
  if (entry.platform === 'yamaha')
    pack.items.push(
      fanThreshold('fan-on-threshold', 'on', 0x11eaa9),
      fanThreshold('fan-off-threshold', 'off', 0x11eaaa),
    )
  return pack
}

const cache = new WeakMap<ReadPack, Map<BuiltinPack, Promise<DefinitionPack>>>()

/** Read just the chosen XDF. Concurrent callers share the parse and each receives
 * a private copy for editing. Applicability is checked against every image. */
export async function loadBuiltin(
  entry: BuiltinPack,
  readFile: ReadPack,
  image: Uint8Array,
  options: LayoutOptions = {},
): Promise<DefinitionPack> {
  let entries = cache.get(readFile)
  if (!entries) {
    entries = new Map()
    cache.set(readFile, entries)
  }
  let pending = entries.get(entry)
  if (!pending) {
    const source = entries
    pending = readBuiltin(entry, readFile).catch((error) => {
      source.delete(entry)
      throw error
    })
    entries.set(entry, pending)
  }
  const pack = await pending
  const refusal = checkBuiltinLayout(pack, image, {
    ...options,
    platform: entry.platform,
    name: entry.file,
  })
  if (refusal) throw new Error(refusal)
  // DefinitionPack contains only native JSON scalar, array and object values.
  return JSON.parse(JSON.stringify(pack)) as DefinitionPack
}
