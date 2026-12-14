// SPDX-License-Identifier: AGPL-3.0-or-later
import { analysisWorker, offline } from './assets'
import type { WorkerRequest } from './worker'
import { EditSession, checkItem, matchesA2lEpk, detectPlatform } from '../../core/src'
import type { DefinitionIncludes } from './a2l-file'
import type { DefinitionPack, Detection, MapItem, Platform, Span } from '../../core/src'
export const PRODUCT_NAME = 'TunerBro'
export type Theme = 'system' | 'light' | 'dark'
export interface HostImage {
  name: string
  bytes: Uint8Array
  original: Uint8Array
}
export interface HostPatch {
  id: string
  name: string
  state: string
  note?: string
  reason?: string
  tables?: { name: string; state: string }[]
  apply?: () => Promise<Span[]>
  revert?: () => Promise<Span[]>
}
export interface TuneOptions {
  assetsUrl?: string
  /** Show the standalone landing page with an editable demonstration session. */
  standalone?: boolean
  theme?: Theme
  hostName?: string
  /** Use the flashing app's native toolbar, welcome copy and button theme. */
  flashShell?: {
    imageHint: string
    introduction: string
    dropHint: string
  }
  accent?: 'toyota' | 'yamaha'
  resolveDefinition?: (image: {
    bytes: Uint8Array
    detection: Detection
    signal: AbortSignal
  }) => Promise<{ file: File; extraItems?: MapItem[] } | undefined>
  listPatches?: (image: HostImage, signal: AbortSignal) => Promise<HostPatch[]>
  platforms?: Platform[]
  definitionPacks?: DefinitionPack[]
  actions?: {
    id: string
    label: string
    available?: (detection: Detection | undefined, demo: boolean) => boolean
    toolbar?: 'save' | 'send'
    confirmLabel?: string
    marksSaved?: boolean
    run: (image: HostImage) => void | Promise<void>
  }[]
  persistence?: 'none' | 'indexeddb'
}
export type EventName = 'change' | 'dirty' | 'log' | 'error'
type Listener = (detail: unknown) => void
export class Controller {
  session?: EditSession
  name = ''
  hostDefinition?: { file: File; pack: DefinitionPack; delta: number }
  isDemo = false
  preview = false
  clipboard?: number[][]
  pack: DefinitionPack = { version: 1, name: 'No definition', items: [] }
  found: MapItem[] = []
  base?: number
  delta = 0
  d?: Detection
  busy = ''
  message = ''
  theme: Theme
  revision = 0
  definitionDirty = false
  private comparedRevision = -1
  private differsFromSave = false
  savedRevision = 0
  savedBytes?: Uint8Array
  readonly onDraw = new Set<() => void>()
  private listeners = new Map<EventName, Set<Listener>>()
  private workers = new Map<Worker, () => void>()
  private definitionRequest?: AbortController
  private epoch = 0
  private disposed = false
  constructor(
    readonly options: TuneOptions,
    readonly assets: string,
  ) {
    this.theme = options.theme ?? 'system'
  }
  draw() {
    for (const fn of this.onDraw) fn()
  }
  emit(event: EventName, detail: unknown) {
    this.listeners.get(event)?.forEach((fn) => fn(detail))
  }
  on(event: EventName, fn: Listener) {
    let set = this.listeners.get(event)
    if (!set) this.listeners.set(event, (set = new Set()))
    set.add(fn)
    return () => set.delete(fn)
  }
  log(message: string) {
    this.message = message
    this.emit('log', message)
    this.draw()
  }
  fail(e: unknown) {
    this.message = e instanceof Error ? e.message : String(e)
    this.emit('error', this.message)
    this.draw()
  }
  async work<T>(request: WorkerRequest, progress?: (n: number) => void): Promise<T> {
    if (this.disposed) throw Error('Editor closed')
    // WebKit's file:// blob workers can fail to read a cloned File. Transfer the
    // XDF/JSON buffer from the picker and keep parsing in the worker.
    const transfer: Transferable[] = []
    if (offline && request.kind === 'parse' && !/\.a2l$/i.test(request.file.name)) {
      const token = this.epoch
      const source = await request.file.arrayBuffer()
      if (token !== this.epoch || this.disposed) throw Error('Operation cancelled')
      request = { ...request, source }
      transfer.push(source)
    }
    const worker = analysisWorker(this.assets)
    const items: MapItem[] = []
    return new Promise((resolve, reject) => {
      const close = () => {
        worker.terminate()
        this.workers.delete(worker)
      }
      this.workers.set(worker, () => {
        close()
        reject(new Error('Operation cancelled'))
      })
      worker.onmessage = ({ data }) => {
        if (data.items) {
          items.push(...data.items)
          return
        }
        if ('progress' in data) {
          progress?.(data.progress)
          return
        }
        close()
        if (data.error) reject(new Error(data.error))
        else resolve(data.chunked ? { ...data.result, items } : data.result)
      }
      worker.onerror = (e) => {
        close()
        reject(new Error(e.message || 'Editor worker failed'))
      }
      worker.postMessage(request, transfer)
    })
  }
  cancel() {
    this.epoch++
    this.definitionRequest?.abort()
    this.definitionRequest = undefined
    for (const cancel of [...this.workers.values()]) cancel()
    this.busy = ''
    this.draw()
  }
  async open(
    name: string,
    input: Uint8Array | ArrayBuffer,
    initialPack?: DefinitionPack,
    restore?: {
      base?: number
      delta?: number
      demo?: boolean
      edits?: import('../../core/src').Span[]
    },
  ) {
    this.cancel()
    const token = this.epoch
    this.busy = 'Reading image'
    this.draw()
    try {
      const bytes =
        input instanceof ArrayBuffer ? new Uint8Array(input.slice(0)) : new Uint8Array(input)
      if (!bytes.length) throw Error('The selected file is empty')
      const result = await this.work<{ found: MapItem[]; d?: Detection }>({
        kind: 'open',
        bytes,
      })
      if (token !== this.epoch) return false
      const custom = this.options.platforms ? detectPlatform(bytes, this.options.platforms) : null
      const d = this.options.platforms ? custom?.detection : result.d
      let delta = restore?.delta ?? d?.definitionOffset ?? 0
      const found = this.options.platforms ? [] : result.found
      let selected: DefinitionPack = initialPack ?? {
        version: 1,
        name: found.length ? 'Structural scan' : 'No definition',
        items: [],
      }
      if (!initialPack)
        for (const candidate of this.options.definitionPacks ?? []) {
          if (!candidate.epk) continue
          const offsets = new Set([
            candidate.recommendedFileOffset,
            -(d?.flashBase ?? 0),
            d?.definitionOffset ?? 0,
          ])
          const matching = [...offsets].filter(
            (offset): offset is number =>
              offset !== undefined && matchesA2lEpk(candidate, bytes, offset),
          )
          if (matching.length === 1) {
            delta = matching[0]
            selected = candidate
            break
          }
        }
      let hostDefinition: Controller['hostDefinition']
      if (!initialPack && !selected.items.length && d && this.options.resolveDefinition) {
        const request = new AbortController()
        this.definitionRequest = request
        try {
          const result = await this.options.resolveDefinition({
            bytes: bytes.slice(),
            detection: { ...d },
            signal: request.signal,
          })
          if (request.signal.aborted) return false
          if (result) {
            const pack = await this.work<DefinitionPack>({
              kind: 'parse',
              file: result.file,
              bytes,
              detection: d,
              delta,
              autoMap: true,
              streamResult: true,
            })
            const mapped = pack.recommendedFileOffset ?? delta
            const candidate = {
              ...pack,
              name: result.file.name,
              items: [...pack.items, ...(result.extraItems ?? [])],
            }
            this.validate(candidate, bytes.length, mapped)
            hostDefinition = { file: result.file, pack: structuredClone(candidate), delta: mapped }
            selected = candidate
            delta = mapped
          }
        } catch (error) {
          if (request.signal.aborted) return false
          selected.diagnostics = [
            'Host definition: ' + (error instanceof Error ? error.message : String(error)),
          ]
        } finally {
          if (this.definitionRequest === request) this.definitionRequest = undefined
        }
        if (token !== this.epoch) return false
      }
      this.validate(selected, bytes.length, delta)
      const next = new EditSession(bytes)
      if (restore?.edits) next.commit('Restore project edits', restore.edits)
      this.definitionDirty = false
      this.comparedRevision = -1
      this.preview = false
      this.session = next
      this.base = restore?.base
      this.hostDefinition = hostDefinition
      this.isDemo = restore?.demo ?? !!initialPack
      this.savedBytes = undefined
      this.revision = 0
      this.savedRevision = 0
      this.name = name
      this.d = d
      this.delta = delta
      this.found = found
      this.pack = restore?.edits ? selected : this.merge(selected)
      this.log([...(this.pack.diagnostics ?? []), 'Opened ' + name].join(' · '))
      this.emit('change', { type: 'open', name })
      this.emit('dirty', this.unsaved)
      return true
    } finally {
      if (token === this.epoch) {
        this.busy = ''
        this.draw()
      }
    }
  }
  private validate(pack: DefinitionPack, size: number, delta: number) {
    if (pack?.version !== 1 || !Array.isArray(pack.items) || typeof pack.name !== 'string')
      throw Error('Unsupported definition format')
    const ids = new Set<string>()
    for (const m of pack.items) {
      if (!m?.id || !m.name || ids.has(m.id))
        throw Error('Definitions require unique item IDs and names')
      if (!['value', 'flag', 'table', 'ascii', 'measurement'].includes(m.kind))
        throw Error('Unsupported item kind')
      ids.add(m.id)
      checkItem(m, size, delta)
    }
  }
  private merge(p: DefinitionPack) {
    // A scanned map can overlap a named map in interleaved rows. Retain only scans whose data are uncovered.
    if (!this.found.length) return p
    const ranges = p.items.map((m) => [
      m.data.offset,
      m.data.offset +
        (m.x.count - 1) * m.data.colStride +
        (m.y.count - 1) * m.data.rowStride +
        ((m.z?.count ?? 1) - 1) * (m.data.planeStride ?? 0) +
        m.data.bits / 8,
    ])
    const inDefinitionSpace = this.delta
      ? this.found.map((m) => ({
          ...m,
          address: m.address - this.delta,
          end: m.end === undefined ? undefined : m.end - this.delta,
          x: { ...m.x, offset: m.x.offset - this.delta },
          y: { ...m.y, offset: m.y.offset - this.delta },
          data: { ...m.data, offset: m.data.offset - this.delta },
        }))
      : this.found
    const defined = new Set(p.items.map((m) => m.id))
    const found = inDefinitionSpace.filter(
      (m) =>
        !ranges.some(
          ([lo, hi]) => m.data.offset < hi && (m.end ?? m.data.offset + m.data.bits / 8) > lo,
        ) && !defined.has(m.id),
    )
    return { ...p, items: [...p.items, ...found] }
  }
  async loadDefinition(file: File, includes?: DefinitionIncludes, requestedDelta?: number) {
    if (requestedDelta === undefined && this.base !== undefined && /\.a2l$/i.test(file.name))
      requestedDelta = -this.base
    const delta = requestedDelta ?? this.d?.definitionOffset ?? 0
    if (!this.session) throw Error('Open an image first')
    this.cancel()
    const token = this.epoch
    this.busy = 'Reading ' + file.name
    this.draw()
    try {
      const pack = await this.work<DefinitionPack & { recommendedFileOffset?: number }>(
        {
          kind: 'parse',
          streamResult: true,
          file,
          includes,
          bytes: this.session.bytes,
          detection: this.d,
          delta,
          autoMap: requestedDelta === undefined,
        },
        (n) => {
          this.busy = 'Parsing ' + Math.round(n * 100) + '%'
          this.draw()
        },
      )
      if (token !== this.epoch) return
      const mapped = requestedDelta ?? pack.recommendedFileOffset ?? delta
      this.validate(pack, this.session.bytes.length, mapped)
      this.delta = mapped
      this.pack = this.merge({ ...pack, name: file.name })
      this.log([file.name, ...(pack.diagnostics ?? [])].join(' · '))
      this.definitionExported()
      this.emit('change', { type: 'definition' })
    } finally {
      if (token === this.epoch) {
        this.busy = ''
        this.draw()
      }
    }
  }
  restoreHostDefinition() {
    const source = this.hostDefinition
    if (!source || !this.session || !this.confirmDefinitionReplacement()) return
    this.cancel()
    this.delta = source.delta
    this.pack = this.merge(structuredClone(source.pack))
    this.definitionExported()
    this.emit('change', { type: 'definition' })
    this.log('Restored ' + source.file.name)
  }
  async scanBase() {
    const session = this.session
    if (!session) throw Error('Open an image first')
    const found = await this.work<MapItem[]>({
      kind: 'scan',
      bytes: session.original,
      calibrationId: this.d?.calibrationId,
    })
    if (this.session !== session) throw Error('Image was replaced')
    this.found = found
    this.delta = 0
    this.pack = { version: 1, name: 'Structural scan', items: found }
    this.log('Found ' + found.length + ' structural maps')
    this.definitionExported()
    this.emit('change', { type: 'definition' })
  }
  get unsaved() {
    if (!this.session) return false
    if (this.definitionDirty) return true
    if (!this.savedBytes) return this.session.dirty
    if (this.savedRevision === this.revision) return false
    if (this.comparedRevision !== this.revision) {
      const saved = this.savedBytes,
        current = this.session.bytes
      this.differsFromSave = false
      for (let i = 0; i < saved.length; i++)
        if (current[i] !== saved[i]) {
          this.differsFromSave = true
          break
        }
      this.comparedRevision = this.revision
    }
    return this.differsFromSave
  }
  definitionEdited(message: string) {
    this.definitionDirty = true
    this.emit('change', { type: 'definition' })
    this.emit('dirty', true)
    this.log(message)
  }
  definitionExported() {
    if (!this.definitionDirty) return
    this.definitionDirty = false
    this.emit('dirty', this.unsaved)
  }
  confirmDefinitionReplacement() {
    return !this.definitionDirty || window.confirm('Discard unsaved map definition changes?')
  }
  changed(label: string) {
    const s = this.session
    if (!s) return
    this.revision++
    this.emit('change', { type: 'edit', label, bytes: s.changed.size })
    this.emit('dirty', this.unsaved)
    this.log(label)
  }
  hostImage(): HostImage {
    if (!this.session) throw Error('Open an image first')
    return {
      name: this.name,
      bytes: this.session.bytes.slice(),
      original: this.session.original.slice(),
    }
  }
  async getImage() {
    if (!this.session) throw Error('Open an image first')
    return new Uint8Array(this.session.bytes)
  }
  markSaved() {
    if (this.session) {
      this.savedBytes = new Uint8Array(this.session.bytes)
      this.savedRevision = this.revision
      this.emit('dirty', this.unsaved)
      this.draw()
    }
  }
  destroy() {
    this.disposed = true
    this.cancel()
    this.listeners.clear()
    this.onDraw.clear()
  }
}
