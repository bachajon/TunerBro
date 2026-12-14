// SPDX-License-Identifier: AGPL-3.0-or-later
export type WaveFormat = { step: number; little: boolean; signed: boolean }
export type WaveRequest = WaveFormat & {
  kind: 'wave'
  seq: number
  start: number
  end: number
  images?: Uint8Array[]
}
export type Traces = { step: number; values: Float64Array[]; differences: Uint8Array }

// Comparing only the extrema misses edits inside a bucket, especially at file scale.
export function traces(images: Uint8Array[], req: WaveRequest, width = 1536): Traces {
  const { start, end, step } = req
  const values = images.map((b) => envelope(b, start, end, req, width))
  const [current, reference] = images
  const n = Math.floor((end - start) / step)
  const columns = Math.min(width, n)
  const differences = new Uint8Array(columns)
  if (reference) {
    const shared = Math.floor(Math.min(current.length, reference.length) / step) * step
    for (let k = 0; k < columns; k++) {
      const stop = Math.min(shared, start + step * Math.floor(((k + 1) * n) / columns))
      for (let i = start + step * Math.floor((k * n) / columns); i < stop; i++) {
        if (current[i] !== reference[i]) {
          differences[k] = 1
          break
        }
      }
    }
  }
  return { step, values, differences }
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
