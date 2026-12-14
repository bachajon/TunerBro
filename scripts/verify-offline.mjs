// SPDX-License-Identifier: AGPL-3.0-or-later
// Exercise the exact worker text embedded by the offline build, without an HTTP server.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
const html = await readFile('packages/editor/dist/TunerBro.html', 'utf8')
assert(!/<script [^>]*src=|<link [^>]*rel="stylesheet"/i.test(html))
const match = html.match(/<script>const embeddedAssets=(.*?);\n/)
assert(match, 'Missing inline assets')
const assets = JSON.parse(match[1])
assert(
  assets.css.includes('.tb-overview') &&
    assets.css.includes('.tb-wave') &&
    assets.css.includes('.tour-stage'),
)
assert(assets.license.startsWith('data:text/plain'))
assert(assets.css.includes('.live-editor') && assets.css.includes('.cells td'))
assert(!html.includes('sample-table') && !html.includes('torque-preview'))
for (const name of [
  'Interactive TunerBro demo',
  'Start from stock',
  'Reset demo',
  'Hex + waveform',
])
  assert(html.includes(name), name)
let response
const scope = {
  TextEncoder,
  TextDecoder,
  Uint8Array,
  ArrayBuffer,
  DataView,
  postMessage: (x) => {
    response = x
  },
  self: {},
}
runInNewContext(assets.source, scope)
async function work(data) {
  response = undefined
  await scope.self.onmessage({ data })
  assert(!response.error, response.error)
  return response.result
}
const records = new File([':020010000102EB\n:00000001FF'], 'test.hex')
assert.deepEqual([...(await work({ kind: 'image', file: records })).bytes], [1, 2])
const bytes = new Uint8Array(4096)
const v = new DataView(bytes.buffer)
for (const [i, n] of [
  8,
  8,
  ...Array.from({ length: 16 }, (_, i) => i),
  ...Array.from({ length: 64 }, (_, i) => i * 4),
].entries())
  v.setUint16(i * 2, n, true)
const scan = await work({ kind: 'discover', bytes, start: 0, end: bytes.length })
assert.equal(scan.candidates[0].offset, 36)
const original = bytes.slice()
bytes[10]++
const summary = await work({
  kind: 'overview',
  current: bytes,
  reference: original,
  items: [],
  delta: 0,
  referenceDelta: 0,
})
assert.equal(summary.unknown, 1)
const wave = {
  kind: 'wave',
  start: 0,
  end: bytes.length,
  step: 2,
  little: true,
  signed: false,
  seq: 1,
}
const whole = await work({ ...wave, images: [bytes, original] })
assert.equal(whole.values.length, 2)
const detail = await work({ ...wave, start: 10, end: 12, seq: 2 })
assert.equal(detail.values[0][0] - detail.values[1][0], 1)
console.log(
  'Embedded HTML, CSS, licenses and worker passed (records, discovery, comparison, waveform and zoom).',
)
