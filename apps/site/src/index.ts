// SPDX-License-Identifier: GPL-3.0-or-later
import { mountTuneEditor, PRODUCT_NAME } from '../../../packages/editor/src/index'
document.title = PRODUCT_NAME + ' · Calibration workbench'
mountTuneEditor(document.getElementById('app')!, {
  assetsUrl: new URL('./embed/', document.baseURI).href,
})
if ('serviceWorker' in navigator)
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(console.error)
  })
