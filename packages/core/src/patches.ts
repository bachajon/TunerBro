// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from YamaFlash internal/tune/patches.go and YotaFlash internal/tune/toggles.go. See NOTICE.
import type { DefinitionPack, MapItem } from './model'
import { EditSession, type Span } from './session'
import { toyotaCalibration } from './platforms/toyota'
import { yamaha } from './platforms/yamaha'
import { checkBuiltinLayout } from './registry'

export interface PatchRegion {
  offset: number
  stock: string
  applied: string
  /** Disjoint spans of one named table must all agree on the same side. */
  table?: string
  /** An already-applied table can lack the preimage of its verified stock digest. */
  stockUnknown?: boolean
}
export interface PatchSpec {
  id: string
  name: string
  note: string
  regions: PatchRegion[]
  target?:
    | { platform: 'yamaha'; calibration: string }
    | { platform: 'toyota'; calibration: string; pack: DefinitionPack }
  restoreOpened?: boolean
}
const tenere = { platform: 'yamaha', calibration: 'BRL-8591A-10' } as const
export const yamahaPatches: PatchSpec[] = [
  {
    id: 'decel-fuel-cut',
    name: 'Disable deceleration fuel cut',
    target: tenere,
    note: 'Changes the switch and parameter block. Behaviour requires bench verification.',
    regions: [
      { offset: 0x113325, stock: 'd1', applied: '00' },
      { offset: 0x11334c, stock: '80008020d28808', applied: '00000000000000' },
    ],
  },
  {
    id: 'top-speed-limiter',
    name: 'Raise speed limiter',
    target: tenere,
    note: 'Competition use on the owner’s vehicle.',
    regions: [{ offset: 0x11e8c2, stock: '6400', applied: '00a0' }],
  },
]
export type PatchSource =
  | { kind: 'bytes'; patch: PatchSpec }
  | { kind: 'package'; name: string; resolve: (original: Uint8Array) => Promise<PatchSpec> }

type State = 'stock' | 'applied' | 'partial' | 'incompatible'

function hex(s: string) {
  if (!/^(?:[\da-f]{2})+$/i.test(s)) throw new Error('Invalid patch byte string')
  return Uint8Array.from(s.match(/../g)!, (v) => Number.parseInt(v, 16))
}
function toHex(bytes: Uint8Array) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
function validateTarget(image: Uint8Array, target: PatchSpec['target'], delta: number) {
  if (!target) return
  if (target.platform === 'yamaha') {
    const match = yamaha.detect(image)
    if (match?.calibrationId !== target.calibration || match.definitionOffset !== delta) {
      throw new Error(
        'The patch requires ' + target.calibration + ' and its detected address mapping.',
      )
    }
  } else {
    if (toyotaCalibration(image) !== target.calibration)
      throw new Error('The patch requires ' + target.calibration + '.')
    const refusal = checkBuiltinLayout(target.pack, image, {
      platform: 'toyota',
      definitionOffset: delta,
    })
    if (refusal) throw new Error(refusal)
  }
}

function inspect(image: Uint8Array, spec: PatchSpec, delta: number) {
  validateTarget(image, spec.target, delta)
  if (!spec.regions.length) throw new Error('Patch has no regions')
  const groups = new Map<string, { stock: boolean; applied: boolean }>()
  const rows = spec.regions.map((r, i) => {
    const offset = r.offset + delta
    const stock = hex(r.stock)
    const applied = hex(r.applied)
    if (
      !Number.isSafeInteger(delta) ||
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset + stock.length > image.length ||
      stock.length !== applied.length
    ) {
      throw new Error('Patch layout exceeds the image')
    }
    const matches = (bytes: Uint8Array) => bytes.every((b, j) => image[offset + j] === b)
    const key = r.table ?? 'Region ' + (i + 1) + ' at 0x' + offset.toString(16)
    const group = groups.get(key) ?? { stock: true, applied: true }
    group.stock &&= !r.stockUnknown && matches(stock)
    group.applied &&= matches(applied)
    groups.set(key, group)
    return { offset, stock, applied }
  })
  const incompatible = [...groups].filter(([, group]) => !group.stock && !group.applied)
  if (incompatible.length)
    throw new Error(
      spec.name + ' has incompatible values in ' + incompatible.map(([key]) => key).join(', '),
    )
  const all = [...groups.values()]
  const state: State = all.every((v) => v.stock)
    ? 'stock'
    : all.every((v) => v.applied)
      ? 'applied'
      : 'partial'
  return { rows, state }
}

export function describePatch(
  image: Uint8Array,
  spec: PatchSpec,
  delta = 0,
): { state: State; reason?: string } {
  try {
    return { state: inspect(image, spec, delta).state }
  } catch (error) {
    return { state: 'incompatible', reason: error instanceof Error ? error.message : String(error) }
  }
}
export function patchState(image: Uint8Array, spec: PatchSpec, delta = 0) {
  return describePatch(image, spec, delta).state
}

export function applyPatch(session: EditSession, spec: PatchSpec, apply: boolean, delta = 0) {
  const { rows } = inspect(session.bytes, spec, delta)
  // The package workflow restores exactly what this session opened. A resolved
  // spec might be reused, so verify that the original also belongs to the patch.
  if (!apply && spec.restoreOpened) inspect(session.original, spec, delta)
  const spans: Span[] = rows.map((r) => ({
    offset: r.offset,
    bytes: apply
      ? r.applied
      : spec.restoreOpened
        ? session.original.subarray(r.offset, r.offset + r.stock.length)
        : r.stock,
  }))
  return session.commit((apply ? 'Apply ' : 'Revert ') + spec.name, spans)
}

/** Inputs to the named-table resolver have already been decoded locally. */
export interface PatchImage {
  bytes: Uint8Array
  pack: DefinitionPack
}
export interface TablePatchDefinition {
  id: string
  name: string
  note: string
  builds: string[]
  titles: string[]
  appliedCalibration: string
  stock: { calibration: string } | { hashes: Record<string, string> }
}

function checkImage(source: PatchImage, expected: string) {
  if (toyotaCalibration(source.bytes) !== expected)
    throw new Error('The patch source must contain ' + expected + '.')
  const refusal = checkBuiltinLayout(source.pack, source.bytes, { platform: 'toyota' })
  if (refusal) throw new Error(refusal)
}

interface Run {
  offset: number
  length: number
}
function itemByTitle(pack: DefinitionPack, title: string) {
  const found = pack.items.filter((m) => m.name === title)
  if (found.length !== 1)
    throw new Error(pack.name + ' contains ' + found.length + ' items named ' + title)
  return found[0]
}
function footprint(m: MapItem): Run[] {
  const pieces: Run[] = []
  for (const axis of [m.x, m.y, m.z]) {
    if (!axis || axis.labels) continue
    for (let i = 0; i < axis.count; i++)
      pieces.push({ offset: axis.offset + i * axis.stride, length: axis.bits / 8 })
  }
  const d = m.data
  for (let k = 0; k < (m.z?.count ?? 1); k++) {
    for (let r = 0; r < m.y.count; r++) {
      for (let c = 0; c < m.x.count; c++)
        pieces.push({
          offset: d.offset + k * (d.planeStride ?? 0) + r * d.rowStride + c * d.colStride,
          length: d.bits / 8,
        })
    }
  }
  const runs: Run[] = []
  for (const piece of pieces.sort((a, b) => a.offset - b.offset)) {
    const previous = runs[runs.length - 1]
    if (previous && piece.offset <= previous.offset + previous.length) {
      previous.length = Math.max(previous.length, piece.offset + piece.length - previous.offset)
    } else runs.push(piece)
  }
  return runs
}
function gather(source: PatchImage, title: string, expected?: Run[]) {
  const runs = footprint(itemByTitle(source.pack, title))
  if (
    expected &&
    (runs.length !== expected.length || runs.some((run, i) => run.length !== expected[i].length))
  ) {
    throw new Error(title + ' has different stored layouts in the two definitions.')
  }
  const bytes = new Uint8Array(runs.reduce((n, r) => n + r.length, 0))
  let dest = 0
  for (const r of runs) {
    bytes.set(source.bytes.subarray(r.offset, r.offset + r.length), dest)
    dest += r.length
  }
  return { runs, bytes }
}

type Digest = (bytes: Uint8Array) => Promise<string>
async function sha256(bytes: Uint8Array) {
  // Structural type keeps the core DOM-free; Web Crypto is also provided by Node.
  const web = (
    globalThis as {
      crypto?: { subtle?: { digest(algo: string, bytes: Uint8Array): Promise<ArrayBuffer> } }
    }
  ).crypto?.subtle
  if (!web) throw new Error('SHA-256 verification requires Web Crypto.')
  return toHex(new Uint8Array(await web.digest('SHA-256', bytes)))
}

/** Resolve names against validated target and donor layouts. A cached, prepared
 * patch can be applied/reverted without the package files. A SHA-only stock
 * side retains only bytes that actually matched its trusted hash. */
export async function resolveTablePatch(
  definition: TablePatchDefinition,
  opened: PatchImage,
  donor?: PatchImage,
  stock?: PatchImage,
  digest: Digest = sha256,
): Promise<PatchSpec> {
  const calibration = toyotaCalibration(opened.bytes)
  if (!definition.builds.includes(calibration))
    throw new Error('This patch requires ' + definition.builds.join(' or ') + '.')
  checkImage(opened, calibration)
  if (!donor) throw new Error('The patch value source is unavailable.')
  checkImage(donor, definition.appliedCalibration)
  if ('calibration' in definition.stock) {
    if (!stock) throw new Error('The stock value source is unavailable.')
    checkImage(stock, definition.stock.calibration)
  }
  if (!definition.titles.length || new Set(definition.titles).size !== definition.titles.length) {
    throw new Error('Patch table titles must be present and unique.')
  }
  const regions: PatchRegion[] = []
  for (const title of definition.titles) {
    const current = gather(opened, title)
    const applied = gather(donor, title, current.runs).bytes
    let baseline = current.bytes
    let stockUnknown = false
    if ('hashes' in definition.stock) {
      const expected = definition.stock.hashes[title]
      if (!/^[0-9a-f]{64}$/i.test(expected ?? ''))
        throw new Error('Missing stock SHA-256 for ' + title)
      stockUnknown = (await digest(current.bytes)).toLowerCase() !== expected.toLowerCase()
      if (stockUnknown && !current.bytes.every((v, i) => v === applied[i])) {
        throw new Error(title + ' matches neither stock SHA-256 nor patch values.')
      }
    } else {
      baseline = gather(stock!, title, current.runs).bytes
    }
    let start = 0
    for (const run of current.runs) {
      regions.push({
        offset: run.offset,
        table: title,
        stockUnknown,
        stock: toHex(baseline.subarray(start, start + run.length)),
        applied: toHex(applied.subarray(start, start + run.length)),
      })
      start += run.length
    }
  }
  const prepared: PatchSpec = {
    id: definition.id,
    name: definition.name,
    note: definition.note,
    regions,
    target: { platform: 'toyota', calibration, pack: opened.pack },
    restoreOpened: true,
  }
  inspect(opened.bytes, prepared, 0)
  return prepared
}
