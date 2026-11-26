// SPDX-License-Identifier: GPL-3.0-or-later
import {
  parseDefinitionJson,
  parseXdf,
  writeXdf,
  parseA2lStream,
  exportA2l,
  detectPlatform,
  builtinFor,
  builtinNamed,
  loadBuiltin,
  scan,
  checkBuiltinLayout,
} from '../../core/src'
import type { DefinitionPack, Detection } from '../../core/src'
import { decodeA2lFile, prepareA2lIncludes, type DefinitionIncludes } from './a2l-file'
import { buildChanges, type ChangeRequest } from './changes-engine'

type Request =
  | ChangeRequest
  | { kind: 'open'; bytes: Uint8Array; assets: string }
  | {
      kind: 'parse'
      streamResult?: boolean
      autoMap?: boolean
      file: File
      includes?: DefinitionIncludes
      bytes: Uint8Array
      delta: number
      detection?: Detection
    }
  | { kind: 'scan'; bytes: Uint8Array; calibrationId?: string }
  | { kind: 'builtin'; file: string; bytes: Uint8Array; assets: string }
  | { kind: 'write'; format: 'xdf' | 'a2l' | 'json'; pack: DefinitionPack; addressOffset: number }

async function execute(req: Request) {
  if (req.kind === 'changes') return buildChanges(req)
  if (req.kind === 'scan') return scan(req.bytes, req.calibrationId)
  if (req.kind === 'builtin') {
    const entry = builtinNamed(req.file)
    if (!entry) throw Error('Unknown built-in definition')
    const match = detectPlatform(req.bytes)
    if (!match || builtinFor(match.detection.calibrationId)?.file !== entry.file)
      throw Error('This definition belongs to a different calibration')
    return loadBuiltin(
      entry,
      async (name) => {
        const r = await fetch(new URL('packs/' + encodeURIComponent(name), req.assets))
        if (!r.ok) throw Error('Could not read ' + name)
        return new Uint8Array(await r.arrayBuffer())
      },
      req.bytes,
    )
  }
  if (req.kind === 'open') {
    const match = detectPlatform(req.bytes),
      d = match?.detection
    const found = d?.platformId.startsWith('toyota') ? scan(req.bytes, d.calibrationId) : []
    let pack: DefinitionPack = {
      version: 1,
      name: found.length ? 'Structural scan' : 'No definition',
      items: [],
    }
    const entry = d && builtinFor(d.calibrationId)
    if (entry)
      try {
        pack = await loadBuiltin(
          entry,
          async (file) => {
            const r = await fetch(new URL('packs/' + encodeURIComponent(file), req.assets))
            if (!r.ok) throw Error('Built-in pack could not load (' + r.status + ')')
            return new Uint8Array(await r.arrayBuffer())
          },
          req.bytes,
        )
        pack.name = entry.file
      } catch (e) {
        pack.diagnostics = [(e as Error).message]
      }
    return { d, pack, found }
  }
  if (req.kind === 'parse') {
    const isA2l = /\.a2l$/i.test(req.file.name)
    let pack: DefinitionPack
    if (isA2l) {
      const progress = (done: number) => postMessage({ progress: done })
      const fileOffset = req.autoMap && req.detection ? -req.detection.flashBase : req.delta
      const parsed = await parseA2lStream(decodeA2lFile(req.file, progress), {
        ...(await prepareA2lIncludes(req.file, req.includes)),
        image: req.bytes,
        addressOffset: 0,
        mapSingleSegment: !req.detection && !!req.autoMap,
        imageDelta: fileOffset,
        onProgress: progress,
      })
      parsed.recommendedFileOffset ??= fileOffset
      pack = parsed
    } else if (/\.json$/i.test(req.file.name)) pack = parseDefinitionJson(await req.file.text())
    else {
      pack = parseXdf(new Uint8Array(await req.file.arrayBuffer()))
      if (req.detection?.platformId.startsWith('toyota')) {
        const refusal = checkBuiltinLayout(pack, req.bytes)
        if (refusal) (pack.diagnostics ??= []).push(refusal)
      }
    }
    return pack
  }
  if (req.kind === 'write') {
    if (req.format === 'a2l') return exportA2l(req.pack, { addressOffset: req.addressOffset })
    return {
      text: req.format === 'json' ? JSON.stringify(req.pack, null, 2) : writeXdf(req.pack),
      diagnostics: [],
    }
  }
}
self.onmessage = async ({ data }: { data: Request }) => {
  try {
    const result = await execute(data)
    if (
      data.kind === 'parse' &&
      data.streamResult &&
      result &&
      'items' in result &&
      Array.isArray(result.items) &&
      result.items.length > 1024
    ) {
      const { items, ...header } = result
      // Each event contains a bounded model fragment so receiving a large file remains interruptible.
      for (let from = 0; from < items.length; from += 256)
        postMessage({ items: items.slice(from, from + 256) })
      postMessage({ result: header, chunked: true })
      return
    }
    postMessage(
      { result },
      result instanceof Uint8Array ? { transfer: [result.buffer] } : undefined,
    )
  } catch (e) {
    postMessage({ error: e instanceof Error ? e.message : String(e) })
  }
}
