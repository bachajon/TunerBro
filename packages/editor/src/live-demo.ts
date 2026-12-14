// SPDX-License-Identifier: AGPL-3.0-or-later
import { EditSession, cellOffset, type Position } from '../../core/src'
import { demo } from '../../../fixtures/demo'
import type { Controller } from './controller'

export const focusCell = { r: 6, c: 7 }
export { scanStart, scanEnd } from '../../../fixtures/demo'
export function liveDemo(stock = false) {
  const { name, bytes, pack } = demo()
  const session = new EditSession(bytes)
  if (stock) return { session, pack, name, offset: pack.items[0].data.offset }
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
export function startTour(c: Controller, mode: 'preview' | 'stock' = 'preview') {
  const sample = liveDemo(mode === 'stock')
  c.cancel()
  c.preview = mode === 'preview'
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
