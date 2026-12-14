// SPDX-License-Identifier: AGPL-3.0-or-later
import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { Script } from 'node:vm'
const dir = 'packages/editor/dist/'
const read = (path) => readFile(dir + path, 'utf8')
const license = (
  await Promise.all(
    [
      'NOTICE.txt',
      'LICENSE.txt',
      'ajv-license.txt',
      'preact-license.txt',
      'saxes-license.txt',
      'xmlchars-license.txt',
    ].map(read),
  )
).join('\n\n')
const assets = {
  source: await read('worker.js'),
  css: await read('editor.css'),
  license: 'data:text/plain;charset=utf-8;base64,' + Buffer.from(license).toString('base64'),
}
const bundle = await build({
  bundle: true,
  write: false,
  format: 'iife',
  globalName: 'Tunerbro',
  minify: true,
  target: 'es2022',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  entryPoints: ['packages/editor/src/index.ts'],
  define: {
    TUNERBRO_OFFLINE: 'embeddedAssets',
    TUNERBRO_ASSET_BASE: 'document.baseURI',
    'import.meta.url': 'document.baseURI',
  },
  banner: { js: 'const embeddedAssets=' + JSON.stringify(assets) + ';' },
})
const script = (
  bundle.outputFiles[0].text +
  '\nTunerbro.mountTuneEditor(document.getElementById("app"),{standalone:true});document.getElementById("status").remove();'
)
  .replaceAll(/<\/script/gi, '<\\/script')
  .replaceAll('./docs/integration.html', 'https://tunerbro.io/docs/integration.html')
  .replaceAll(
    './examples/plain-host/index.html',
    'https://tunerbro.io/examples/plain-host/index.html',
  )
new Script(script)
const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TunerBro · Offline editor</title><style>body{margin:0;background:#f0f2f6;color:#1c2738}@media(prefers-color-scheme:dark){body{background:#0c0e12;color:#edf2fa}}#status{padding:36px;font:18px system-ui}</style></head><body><div id="status">Open TunerBro.html in a browser with JavaScript enabled.</div><main id="app"></main><script>' +
  script +
  '</script></body></html>'
await writeFile(dir + 'TunerBro.html', html)
