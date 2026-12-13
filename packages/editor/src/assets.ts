// SPDX-License-Identifier: AGPL-3.0-or-later
declare const TUNERBRO_OFFLINE: { css: string; source: string; license: string } | undefined
export const offline = typeof TUNERBRO_OFFLINE === 'undefined' ? undefined : TUNERBRO_OFFLINE
let blob: string | undefined
export function analysisWorker(assets: string) {
  const url = offline
    ? (blob ??= URL.createObjectURL(new Blob([offline.source], { type: 'text/javascript' })))
    : new URL('worker.js', assets)
  return new Worker(url, { type: 'module' })
}
