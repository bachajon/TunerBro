// SPDX-License-Identifier: AGPL-3.0-or-later
export const imagePattern = /\.(bin|rom|ori|mod|hex|ihex|s19|s28|s37|srec|mot)$/i
export const textImage = /\.(hex|ihex|s19|s28|s37|srec|mot)$/i
export interface LocalImage {
  bytes: Uint8Array
  base?: number
}
export const maxImage = 64 * 1024 * 1024

// Decode in two passes. Validate the entire address span before allocating it.
// Track written bytes independently of the erased-flash fill value.
export function decodeRecords(text: string, limit = maxImage): LocalImage {
  const lines = text.trim().split(/\r?\n/)
  const intel = lines[0]?.startsWith(':')
  const records: { at: number; data: Uint8Array }[] = []
  let upper = 0,
    min = Infinity,
    max = 0,
    ended = false
  for (const [idx, source] of lines.entries()) {
    const line = source.trim()
    if (!line) continue
    const fail = (why: string): never => {
      throw Error('Record ' + (idx + 1) + ' · ' + why)
    }
    if (ended) fail('Data after end record')
    if (
      line.length > 521 ||
      !(intel ? /^:(?:[0-9a-f]{2}){5,}$/i : /^S[012356789](?:[0-9a-f]{2}){4,}$/i).test(line)
    )
      fail('Invalid record')
    const raw = line.slice(intel ? 1 : 2)
    const b = new Uint8Array(raw.length / 2)
    let sum = 0
    for (let i = 0; i < b.length; i++) sum += b[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16)
    if ((sum & 255) !== (intel ? 0 : 255)) fail('Checksum mismatch')
    if (b.length !== b[0] + (intel ? 5 : 1)) fail('Length mismatch')
    let at: number, data: Uint8Array
    if (intel) {
      const address = b[1] * 256 + b[2],
        type = b[3]
      data = b.subarray(4, -1)
      if (type !== 0 && address) fail('Invalid control address')
      if (type === 1) {
        if (data.length) fail('Invalid end')
        ended = true
        continue
      }
      if (type === 2 || type === 4) {
        if (data.length !== 2) fail('Invalid base')
        upper = (data[0] * 256 + data[1]) * (type === 2 ? 16 : 65536)
        continue
      }
      if (type === 3 || type === 5) {
        if (data.length !== 4) fail('Invalid entry')
        continue
      }
      if (type !== 0) fail('Unsupported type')
      at = upper + address
    } else {
      const type = Number(line[1]),
        width = [2, 2, 3, 4, 0, 2, 3, 4, 3, 2][type]
      if (b.length < width + 2) fail('Truncated address')
      at = 0
      for (let j = 1; j <= width; j++) at = at * 256 + b[j]
      data = b.subarray(width + 1, -1)
      if (type === 0) continue
      if (type >= 5) {
        if (data.length) fail('Unexpected payload')
        if (type >= 7) ended = true
        else if (at !== records.length) fail('Record count mismatch')
        continue
      }
    }
    if (!data.length) continue
    min = Math.min(min, at)
    max = Math.max(max, at + data.length)
    if (max > 2 ** 32 || max - min > limit) fail('Address span too large')
    records.push({ at, data })
  }
  if (!ended || !records.length) throw Error('Missing data or end record')
  const bytes = new Uint8Array(max - min).fill(255),
    used = new Uint8Array(Math.ceil(bytes.length / 8))
  for (const { at, data } of records)
    for (let j = 0; j < data.length; j++) {
      const i = at - min + j,
        mask = 1 << (i & 7)
      if (used[i >> 3] & mask && bytes[i] !== data[j])
        throw Error('Conflicting records at 0x' + (min + i).toString(16))
      used[i >> 3] |= mask
      bytes[i] = data[j]
    }
  return { bytes, base: min }
}
export async function readImage(file: File): Promise<LocalImage> {
  if (!file.size) throw Error('The selected file is empty')
  if (file.size > maxImage * (textImage.test(file.name) ? 2 : 1))
    throw Error('Image exceeds the local size limit')
  if (textImage.test(file.name)) return decodeRecords(await file.text())
  return { bytes: new Uint8Array(await file.arrayBuffer()) }
}
