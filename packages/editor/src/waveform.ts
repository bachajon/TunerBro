// SPDX-License-Identifier: AGPL-3.0-or-later
export type WaveFormat = { step: number; little: boolean; signed: boolean }
export type WaveRequest = WaveFormat & {
  kind: 'wave'
  seq: number
  start: number
  end: number
  images?: Uint8Array[]
}
export function envelope(
  bytes: Uint8Array,
  start: number,
  end: number,
  { step, little, signed }: WaveFormat,
  width = 1536,
) {
  if (![1, 2, 4].includes(step) || start < 0 || end <= start || start % step)
    throw Error('Invalid waveform window')
  const n = Math.floor((end - start) / step),
    w = Math.min(width, n),
    out = new Float64Array(w * 2).fill(NaN)
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  for (let k = 0; k < w; k++) {
    const stop = Math.min(start + step * Math.floor(((k + 1) * n) / w), bytes.length)
    let lo = Infinity,
      hi = -Infinity
    for (let i = start + step * Math.floor((k * n) / w); i + step <= stop; i += step) {
      const value =
        step === 1
          ? signed
            ? v.getInt8(i)
            : bytes[i]
          : step === 2
            ? signed
              ? v.getInt16(i, little)
              : v.getUint16(i, little)
            : signed
              ? v.getInt32(i, little)
              : v.getUint32(i, little)
      lo = Math.min(lo, value)
      hi = Math.max(hi, value)
    }
    if (lo !== Infinity) {
      out[k * 2] = lo
      out[k * 2 + 1] = hi
    }
  }
  return out
}
