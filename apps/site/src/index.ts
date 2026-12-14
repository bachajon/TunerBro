// SPDX-License-Identifier: AGPL-3.0-or-later
import { mountTuneEditor } from '../../../packages/editor/src/index'
mountTuneEditor(document.getElementById('app')!, {
  standalone: true,
  assetsUrl: new URL('./embed/', document.baseURI).href,
})
if ('serviceWorker' in navigator)
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js?v=__TUNERBRO_VERSION__').catch(console.error)
  })
