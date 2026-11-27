// SPDX-License-Identifier: AGPL-3.0-or-later
import { build } from 'esbuild'
import { cp, mkdir, readdir, readFile, writeFile, rm, copyFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve, relative, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { marked } from 'marked'

const root = fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
const editor = 'packages/editor/dist',
  site = 'apps/site/dist',
  core = 'packages/core/dist'
for (const dir of [editor, site, core]) {
  await rm(dir, { recursive: true, force: true })
  await mkdir(dir, { recursive: true })
}
const opts = {
  bundle: true,
  minify: true,
  target: 'es2022',
  legalComments: 'eof',
  jsx: 'automatic',
  jsxImportSource: 'preact',
  logLevel: 'warning',
}
await build({
  ...opts,
  entryPoints: ['packages/core/src/index.ts'],
  outfile: core + '/index.js',
  format: 'esm',
})
for (const kind of ['esm', 'iife']) {
  const base =
    kind === 'esm'
      ? "new URL('./',import.meta.url).href"
      : "new URL('./', document.currentScript?.src || document.baseURI).href"
  await build({
    ...opts,
    entryPoints: ['packages/editor/src/index.ts'],
    outfile: editor + (kind === 'esm' ? '/editor.js' : '/editor.iife.js'),
    banner: {
      js:
        '/* SPDX-License-Identifier: AGPL-3.0-or-later */\n' +
        (kind === 'iife' ? '(()=>{' : '') +
        'const TB_ASSETS=' +
        base +
        ';',
    },
    footer: { js: kind === 'iife' ? 'window.Tunerbro=Tunerbro;})();' : '' },
    define: {
      TUNERBRO_ASSET_BASE: 'TB_ASSETS',
      ...(kind === 'iife' ? { 'import.meta.url': 'TB_ASSETS' } : {}),
    },
    format: kind,
    ...(kind === 'iife' ? { globalName: 'Tunerbro' } : {}),
  })
}
await build({
  ...opts,
  entryPoints: ['packages/editor/src/worker.ts'],
  outfile: editor + '/worker.js',
  format: 'esm',
})
await build({
  entryPoints: ['packages/editor/src/flash-shell.css'],
  outfile: editor + '/flash-shell.css',
  minify: true,
})
const css = (
  await Promise.all(
    ['packages/editor/src/editor.css', 'packages/editor/src/inspector.css'].map((p) =>
      readFile(p, 'utf8'),
    ),
  )
).join('\n')
await build({
  stdin: { contents: css, loader: 'css' },
  outfile: editor + '/editor.css',
  minify: true,
  legalComments: 'eof',
})
await copyFile(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  editor + '/inter.woff2',
)
await copyFile(
  'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  editor + '/mono.woff2',
)
for (const [p, name] of [
  ['node_modules/@fontsource-variable/inter/LICENSE', 'inter-license.txt'],
  ['node_modules/@fontsource/ibm-plex-mono/LICENSE', 'mono-license.txt'],
  ['LICENSE', 'LICENSE.txt'],
  ['NOTICE', 'NOTICE.txt'],
  ['licenses/saxes.txt', 'saxes-license.txt'],
  ['node_modules/xmlchars/LICENSE', 'xmlchars-license.txt'],
  ['node_modules/preact/LICENSE', 'preact-license.txt'],
  ['node_modules/ajv/LICENSE', 'ajv-license.txt'],
])
  await copyFile(p, editor + '/' + name)
for (const [pkg, folder] of [
  ['core', core],
  ['editor', editor],
]) {
  execFileSync(
    'node',
    ['node_modules/typescript/bin/tsc', '-p', 'packages/' + pkg + '/tsconfig.build.json'],
    { stdio: 'inherit' },
  )
  const index = pkg === 'editor' ? 'packages/editor/src/index' : 'packages/core/src/index'
  await writeFile(folder + '/index.d.ts', "export * from './types/" + index + "'\n")
}
await cp(editor, site + '/embed', {
  recursive: true,
  filter: (path) => !path.endsWith('/types') && !path.endsWith('.d.ts'),
})
await build({
  ...opts,
  entryPoints: ['apps/site/src/index.ts'],
  outfile: site + '/site.js',
  format: 'esm',
  plugins: [
    {
      name: 'built-editor',
      setup(b) {
        b.onResolve({ filter: /packages\/editor\/src\/index$/ }, () => ({
          path: './embed/editor.js',
          external: true,
        }))
      },
    },
  ],
})
await copyFile('apps/site/index.html', site + '/index.html')
await cp('apps/site/public', site, { recursive: true })
await mkdir(site + '/docs', { recursive: true })
const guide = (await readFile('docs/integration.md', 'utf8'))
  .replaceAll('](../LICENSE)', '](../embed/LICENSE.txt)')
  .replaceAll('](../NOTICE)', '](../embed/NOTICE.txt)')
const template = await readFile('apps/site/integration.html', 'utf8')
await writeFile(site + '/docs/integration.html', template.replace('<!-- integration guide -->', () => marked.parse(guide)))

const example = site + '/examples/plain-host'
await cp('examples/plain-host', example, { recursive: true })
const examplePage = await readFile(example + '/index.html', 'utf8')
await writeFile(example + '/index.html', examplePage.replace('../../packages/editor/dist/', '../../embed/'))

const files = await readdir(site, { recursive: true, withFileTypes: true })
const digest = createHash('sha256'),
  paths = []
for (const file of files
  .filter((d) => d.isFile())
  .sort((a, b) => join(a.parentPath, a.name).localeCompare(join(b.parentPath, b.name)))) {
  const path = join(file.parentPath, file.name)
  const url = './' + relative(site, path).split('\\').join('/')
  if (/\.(?:xdf|a2l|bin|hex|s19|cuw)$/i.test(url) || url.startsWith('./embed/packs/'))
    throw Error('Vehicle files do not belong in the site distribution: ' + url)
  digest.update(url).update(await readFile(path))
  paths.push(url)
}
const version = digest.digest('hex').slice(0, 16)
await writeFile(
  site + '/sw.js',
  `// SPDX-License-Identifier: AGPL-3.0-or-later
const prefix='tunerbro:'+self.registration.scope+':',cacheName=prefix+'${version}'
self.addEventListener('install',e=>e.waitUntil((async()=>{const c=await caches.open(cacheName);await c.addAll(${JSON.stringify(paths)});await self.skipWaiting()})()))
self.addEventListener('activate',e=>e.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cacheName)await caches.delete(key);await self.clients.claim()})()))
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return;e.respondWith((async()=>{const c=await caches.open(cacheName);return (await c.match(e.request))||(e.request.mode==='navigate'&&new URL(e.request.url).pathname.endsWith('/')&&await c.match(new URL('index.html',e.request.url)))||fetch(e.request)})())})
`,
)
let total = 0
for (const path of ['editor.js', 'worker.js', 'editor.css']) {
  const size = gzipSync(await readFile(resolve(editor, path))).length
  total += size
  console.log(path + ' · ' + size.toLocaleString() + ' bytes gzip')
}
console.log('Editor + worker + CSS · ' + total.toLocaleString() + ' bytes gzip')
if (total > 250000) throw Error('Editor exceeds 250 KB gzip')
