// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { dirname, extname, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const mounts = [
  ['/examples/plain-host/', 'examples/plain-host'],
  ['/apps/site/dist/', 'apps/site/dist'],
  ['/packages/editor/dist/', 'packages/editor/dist'],
  ['/pages/tunerbro/', 'apps/site/dist'],
  ['/', 'apps/site/dist'],
]
const mime = {
  '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.xdf': 'application/xml',
}
export async function serve(port = 0) {
  const server = createServer(async (req, res) => {
    try {
      if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405).end(); return }
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
      const [prefix, folder] = mounts.find(([prefix]) => path.startsWith(prefix))
      const root = resolve(repo, folder)
      let file = resolve(root, '.' + '/' + path.slice(prefix.length))
      if (file !== root && !file.startsWith(root + sep)) { res.writeHead(404).end(); return }
      if ((await stat(file)).isDirectory()) file = resolve(file, 'index.html')
      const data = await readFile(file)
      res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Content-Length': data.length })
      res.end(req.method === 'HEAD' ? null : data)
    } catch { res.writeHead(404).end() }
  })
  await new Promise((ok, fail) => server.once('error', fail).listen(port, '127.0.0.1', ok))
  return { base: 'http://127.0.0.1:' + server.address().port, close: () => new Promise(ok => server.close(ok)) }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { base } = await serve(Number(process.env.TUNERBRO_E2E_PORT ?? 4187))
  console.log('Serving production build at ' + base)
}
