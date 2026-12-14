// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  parseDefinitionJson,
  parseXdf,
  writeXdf,
  parseA2lStream,
  exportA2l,
  detectPlatform,
  scan,
  checkToyotaLayout,
} from '../../core/src'
import type { DefinitionPack, Detection } from '../../core/src'
import { decodeA2lFile, prepareA2lIncludes, type DefinitionIncludes } from './a2l-file'
import { buildChanges, type ChangeRequest } from './changes-engine'

import { analyze, type AnalysisRequest } from './analysis'
import { discover, type ScanRequest } from './discovery'
import { readImage } from './image-formats'
import { traces, type WaveRequest } from './waveform'
let waveData: Uint8Array[] = []
export type WorkerRequest =
  | WaveRequest
  | AnalysisRequest
  | ScanRequest
  | { kind: 'image'; file: File }
  | ChangeRequest
  | { kind: 'open'; bytes: Uint8Array }
  | {
      kind: 'parse'
      streamResult?: boolean
      autoMap?: boolean
      file: File
      source?: ArrayBuffer
      includes?: DefinitionIncludes
      bytes: Uint8Array
      delta: number
      detection?: Detection
    }
  | { kind: 'scan'; bytes: Uint8Array; calibrationId?: string }
  | { kind: 'write'; format: 'xdf' | 'a2l' | 'json'; pack: DefinitionPack; addressOffset: number }

async function execute(req: WorkerRequest) {
  if (req.kind === 'wave') {
    if (req.images) waveData = req.images
    return { seq: req.seq, ...traces(waveData, req) }
  }
  if (req.kind === 'overview') return analyze(req)
  if (req.kind === 'discover') return discover(req)
  if (req.kind === 'image') return readImage(req.file)
  if (req.kind === 'changes') return buildChanges(req)
  if (req.kind === 'scan') return scan(req.bytes, req.calibrationId)
  if (req.kind === 'open') {
    const match = detectPlatform(req.bytes),
      d = match?.detection
    const found = d?.platformId.startsWith('toyota') ? scan(req.bytes, d.calibrationId) : []
    return { d, found }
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
    } else if (/\.json$/i.test(req.file.name)) {
      pack = parseDefinitionJson(
        req.source ? new TextDecoder().decode(req.source) : await req.file.text(),
      )
    } else {
      pack = parseXdf(new Uint8Array(req.source ?? (await req.file.arrayBuffer())))
      if (req.detection?.platformId.startsWith('toyota')) {
        const refusal = checkToyotaLayout(pack, req.bytes)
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
self.onmessage = async ({ data }: { data: WorkerRequest }) => {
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
