// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  checkItem,
  detectPlatform,
  parseDefinitionJson,
  type DefinitionPack,
  type Span,
} from '../../core/src'
import { maxImage } from './image-formats'
import type { Mark, Reference } from './local-tools'

export interface ProjectView {
  layout?: string
  paired?: boolean
  section: string
  selected: string
  plane: number
  offset: number
  corner: string
}
export interface Project {
  name: string
  original: Uint8Array
  bytes: Uint8Array
  pack: DefinitionPack
  delta: number
  marks: Mark[]
  view: ProjectView
  comparison?: Reference
  base?: number
  demo: boolean
}
const encoder = new TextEncoder()
const signature = encoder.encode('TBR1')
const maxMeta = 48 * 1024 * 1024
const digest = async (data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(data)))
function validatePack(pack: DefinitionPack, length: number, delta: number) {
  if (!Number.isSafeInteger(delta)) throw Error('Invalid project mapping')
  const parsed = parseDefinitionJson(JSON.stringify(pack))
  const ids = new Set<string>()
  for (const item of parsed.items) {
    if (ids.has(item.id) || !item.id || !item.name) throw Error('Invalid project map IDs')
    ids.add(item.id)
    checkItem(item, length, delta)
  }
  return parsed
}
// Self-contained, little-endian length-prefixed metadata and byte segments.
// Store original + current for bounded decoding even when every other byte changed.
export async function saveProject(p: Project) {
  const { original, bytes, comparison, ...rest } = p
  if (
    !original.length ||
    original.length > maxImage ||
    original.length !== bytes.length ||
    (comparison?.data.length ?? 0) > maxImage
  )
    throw Error('Invalid project image size')
  restoredEdits(original, bytes)
  validatePack(p.pack, bytes.length, p.delta)
  if (comparison?.items)
    validatePack(
      { version: 1, name: comparison.name, items: comparison.items },
      comparison.data.length,
      comparison.delta,
    )
  const meta = encoder.encode(
    JSON.stringify({
      ...rest,
      length: original.length,
      comparison: comparison && {
        name: comparison.name,
        delta: comparison.delta,
        items: comparison.items,
        length: comparison.data.length,
        base: comparison.base,
      },
    }),
  )
  if (meta.length > maxMeta) throw Error('Project definitions exceed 48 MiB')
  const out = new Uint8Array(40 + meta.length + 2 * bytes.length + (comparison?.data.length ?? 0))
  out.set(signature)
  new DataView(out.buffer).setUint32(36, meta.length, true)
  out.set(meta, 40)
  out.set(original, 40 + meta.length)
  out.set(bytes, 40 + meta.length + bytes.length)
  if (comparison) out.set(comparison.data, 40 + meta.length + 2 * bytes.length)
  out.set(await digest(out.subarray(36)), 4)
  return out
}
export async function readProject(file: Blob): Promise<Project & { edits: Span[] }> {
  if (file.size < 41 || file.size > 40 + maxMeta + maxImage * 3) throw Error('Invalid project size')
  const data = new Uint8Array(await file.arrayBuffer())
  if (!signature.every((b, i) => data[i] === b)) throw Error('Unknown TunerBro project version')
  if (!(await digest(data.subarray(36))).every((b, i) => b === data[i + 4]))
    throw Error('Project integrity check failed')
  const size = new DataView(data.buffer).getUint32(36, true),
    start = 40 + size
  if (size > maxMeta || start >= data.length) throw Error('Invalid project metadata')
  const meta = JSON.parse(new TextDecoder().decode(data.subarray(40, start)))
  const { name, length, delta, marks, view, comparison: ref, base } = meta
  const validSize = (n: number) => Number.isInteger(n) && n > 0 && n <= maxImage
  const offset = (n: number) => Number.isInteger(n) && n >= 0 && n < length
  const validBase = (n?: number) =>
    n === undefined || (Number.isSafeInteger(n) && n >= 0 && n < 2 ** 32)
  if (
    !validSize(length) ||
    !validBase(base) ||
    (base ?? 0) + length > 2 ** 32 ||
    typeof name !== 'string' ||
    !name ||
    (ref &&
      (!validSize(ref.length) ||
        !validBase(ref.base) ||
        typeof ref.name !== 'string' ||
        !Number.isSafeInteger(ref.delta))) ||
    data.length !== start + 2 * length + (ref?.length ?? 0) ||
    !Array.isArray(marks) ||
    marks.some((m) => !offset(m.at) || typeof m.note !== 'string') ||
    !view ||
    !offset(view.offset) ||
    typeof view.selected !== 'string' ||
    !Number.isSafeInteger(view.plane) ||
    view.plane < 0 ||
    (view.layout !== undefined && !['standard', 'split', 'bottom', 'full'].includes(view.layout)) ||
    (view.paired !== undefined && typeof view.paired !== 'boolean') ||
    !['maps', 'hex', 'overview', 'constants', 'changes'].includes(view.section) ||
    !['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(view.corner)
  )
    throw Error('Invalid project contents')
  const original = data.slice(start, start + length),
    bytes = data.slice(start + length, start + 2 * length)
  const pack = validatePack(meta.pack, length, delta)
  const edits = restoredEdits(original, bytes)
  let comparison: Reference | undefined
  if (ref) {
    const other = data.slice(start + 2 * length)
    const items =
      ref.items === undefined
        ? undefined
        : validatePack({ version: 1, name: ref.name, items: ref.items }, other.length, ref.delta)
            .items
    comparison = {
      name: ref.name,
      delta: ref.delta,
      data: other,
      items,
      base: ref.base,
      d: detectPlatform(other)?.detection,
    }
  }
  return {
    name,
    original,
    bytes,
    pack,
    delta,
    base,
    marks,
    comparison,
    view,
    edits,
    demo: meta.demo === true,
  }
}

function restoredEdits(original: Uint8Array, bytes: Uint8Array) {
  const length = bytes.length
  const edits: Span[] = []
  let count = 0
  for (let i = 0; i < length; ) {
    if (original[i] === bytes[i]) {
      i++
      continue
    }
    const from = i
    while (i < length && original[i] !== bytes[i]) i++
    count += i - from
    if (count > 1_000_000 || edits.length >= 100000)
      throw Error('Too many changes to restore in one undo step')
    edits.push({ offset: from, bytes: bytes.subarray(from, i) })
  }
  return edits
}
