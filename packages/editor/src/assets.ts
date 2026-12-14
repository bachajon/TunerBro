// SPDX-License-Identifier: AGPL-3.0-or-later
declare const TUNERBRO_OFFLINE: { css: string; source: string; license: string } | undefined
export const offline = typeof TUNERBRO_OFFLINE === 'undefined' ? undefined : TUNERBRO_OFFLINE
let blob: string | undefined
// The hosted editor and its dependencies must use the same CDN cache key.
export function assetUrl(name: string, base: string) {
  const url = new URL(name, base)
  const version = new URL(import.meta.url).searchParams.get('v')
  if (version) url.searchParams.set('v', version)
  return url
}

export function analysisWorker(assets: string) {
  if (offline) {
    // A file:// document can fail to load a module worker from a blob URL.
    // The embedded worker is a complete script with no imports.
    blob ??= URL.createObjectURL(new Blob([offline.source], { type: 'text/javascript' }))
    return new Worker(blob)
  }
  return new Worker(assetUrl('worker.js', assets), { type: 'module' })
}
