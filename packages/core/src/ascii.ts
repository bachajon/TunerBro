// SPDX-License-Identifier: AGPL-3.0-or-later
import { cellOffset, checkItem } from './values'
import type { MapItem } from './model'
import type { EditSession } from './session'

function textStart(item: MapItem, bytes: Uint8Array, delta: number) {
  if (
    item.kind !== 'ascii' ||
    item.data.bits !== 8 ||
    item.data.colStride !== 1 ||
    item.y.count !== 1 ||
    item.z
  )
    throw Error('Expected a contiguous ASCII record')
  checkItem(item, bytes.length, delta)
  return cellOffset(item, 0, 0, 0, delta)
}
export function readAscii(item: MapItem, bytes: Uint8Array, delta = 0) {
  const start = textStart(item, bytes, delta)
  let text = ''
  for (const ch of bytes.subarray(start, start + item.x.count)) {
    if (ch === 0) break
    text += String.fromCharCode(ch)
  }
  return text
}
export function setAscii(session: EditSession, item: MapItem, value: string, delta = 0) {
  if (item.readOnly) throw Error(item.readOnly)
  const offset = textStart(item, session.bytes, delta)
  if (value.length > item.x.count)
    throw Error('Text exceeds the fixed ' + item.x.count + '-byte field')
  const bytes = new Uint8Array(item.x.count)
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code === 0 || code > 127) throw Error('Enter ASCII text without embedded NUL characters')
    bytes[i] = code
  }
  return session.commit('Set text', [{ offset, bytes }])
}
