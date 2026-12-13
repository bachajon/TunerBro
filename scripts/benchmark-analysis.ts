// SPDX-License-Identifier: AGPL-3.0-or-later
import { demo } from '../fixtures/demo'
import { analyze } from '../packages/editor/src/analysis'
import { discover } from '../packages/editor/src/discovery'
import { envelope } from '../packages/editor/src/waveform'
const seed = demo()
let state = 123456
for (const mib of [2, 8, 16]) {
  const bytes = new Uint8Array(mib * 1024 ** 2)
  for (let i = 0; i < bytes.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    bytes[i] = state >>> 24
  }
  bytes.set(seed.bytes.subarray(0, 0x21000))
  const reference = bytes.slice()
  for (let i = 0; i < 64; i++) bytes[0x20000 + i] ^= 1
  const begin = performance.now()
  const overview = analyze({
    kind: 'overview',
    current: bytes,
    reference,
    items: seed.pack.items,
    delta: 0,
    referenceDelta: 0,
  })
  const t = performance.now()
  const result = discover({ kind: 'discover', bytes, start: 0, end: bytes.length })
  const u = performance.now()
  for (const image of [bytes, reference])
    envelope(image, 0, image.length, { step: 2, little: true, signed: false })
  const v = performance.now()
  console.log({
    mib,
    changed: overview.changed,
    items: seed.pack.items.length,
    overviewMs: Math.round(t - begin),
    scanMs: Math.round(u - t),
    limited: result.limited,
    candidates: result.candidates.length,
    wavePairMs: Math.round(v - u),
  })
}
