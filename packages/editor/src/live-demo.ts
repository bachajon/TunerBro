// SPDX-License-Identifier: AGPL-3.0-or-later
import { EditSession, cellOffset, type Position } from '../../core/src'
import { demo } from '../../../fixtures/demo'
import type { Controller } from './controller'

export const focusCell = { r: 6, c: 7 }
export const scanStart = 0x30000
export const scanEnd = scanStart + 0x1000
export function liveDemo() {
  const { name, bytes, pack } = demo()
  // A separate unlabelled table gives Discover a deterministic, verifiable example.
  const raw = new DataView(bytes.buffer)
  let at = scanStart
  function word(n: number) {
    raw.setUint16(at, n, true)
    at += 2
  }
  word(17)
  word(17)
  for (let x = 0; x < 17; x++) word(x * 625)
  for (let y = 0; y < 17; y++) word(600 + y * 400)
  for (let y = 0; y < 17; y++) for (let x = 0; x < 17; x++) word(400 + x * (120 - (y - 9) ** 2))
  const session = new EditSession(bytes)
  const positions: Position[] = []
  for (let r = 6; r < 9; r++) for (let col = 7; col < 11; col++) positions.push([r, col])
  const map = pack.items[0]
  session.edit(
    'Sample comparison',
    map,
    positions,
    (value, _stock, _r, col) => value + (col < 9 ? 2 : -2),
  )
  return { session, pack, name, offset: cellOffset(map, focusCell.r, focusCell.c) }
}

// Standalone only. Every restart allocates fresh demo bytes and an independent edit history.
export function startTour(c: Controller) {
  const sample = liveDemo()
  c.cancel()
  c.preview = true
  c.isDemo = true
  c.session = sample.session
  c.pack = sample.pack
  c.name = sample.name
  c.d = undefined
  c.base = undefined
  c.hostDefinition = undefined
  c.found = []
  c.delta = 0
  c.definitionDirty = false
  c.clipboard = undefined
  c.message = ''
  c.revision++
  c.emit('change', { type: 'open', name: sample.name })
  c.markSaved()
}
