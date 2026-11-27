// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, DefinitionPack, MapItem } from './model'
function within(offset: number, width: number, runs: [number, number][], size: number): boolean {
  let low = offset
  let high = offset + width
  for (const [count, stride] of runs) {
    if (!Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(stride)) return false
    const step = (count - 1) * stride
    low += Math.min(0, step)
    high += Math.max(0, step)
  }
  return Number.isSafeInteger(low) && Number.isSafeInteger(high) && low >= 0 && high <= size
}

export function itemFits(item: MapItem, imageSize: number, delta = 0): boolean {
  const axisFits = (a: Axis | undefined) =>
    !a ||
    (a.labels
      ? a.count === a.labels.length
      : within(a.offset + delta, a.bits / 8, [[a.count, a.stride]], imageSize))
  const d = item.data
  return (
    axisFits(item.x) &&
    axisFits(item.y) &&
    axisFits(item.z) &&
    within(
      d.offset + delta,
      d.bits / 8,
      [
        [item.z?.count ?? 1, d.planeStride ?? 0],
        [item.y.count, d.rowStride],
        [item.x.count, d.colStride],
      ],
      imageSize,
    )
  )
}

function sizeText(bytes: number) {
  return bytes > 0 && bytes % 0x10000 === 0 ? `${bytes / 0x100000} MiB` : `${bytes} bytes`
}

/** Returns a refusal reason if any region, extent, or checkable header fails. */
export function checkToyotaLayout(
  pack: DefinitionPack,
  image: Uint8Array,
  delta = 0,
): string | null {
  if (!pack.regionSize) return `${pack.name} gives no image size`
  if (image.length !== pack.regionSize + delta)
    return `${pack.name} is for ${sizeText(pack.regionSize)} images; this one is ${sizeText(image.length)}`
  const outside = pack.items.filter((item) => !itemFits(item, image.length, delta)).length
  if (outside)
    return `${outside} of ${pack.items.length} items of ${pack.name} lie outside the image`
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength)
  let headers = 0
  let different = 0
  for (const { x, y } of pack.items) {
    if (x.labels || x.bits !== 16) continue
    headers++
    const first = x.offset + delta
    let valid = false
    if (first >= 8 && first <= image.length) {
      const before = (words: number) => view.getUint16(first - 2 * words, !x.big)
      valid = y.labels
        ? before(2) === x.count
        : [2, 3, 4].some((words) => before(words) === x.count && before(words - 1) === y.count)
    }
    if (!valid) different++
  }
  if (!headers) return `${pack.name} has no table header to check the image against`
  return different ? `${different} of ${headers} table headers differ from ${pack.name}` : null
}
