// SPDX-License-Identifier: AGPL-3.0-or-later
import { createServer } from 'node:http'
import { open, stat } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../apps/site/dist/', import.meta.url))
const types = {
  '.html': 'text/html',
  '.txt': 'text/plain; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.a2l': 'text/plain',
  '.xdf': 'text/xml',
}
const server = createServer(async (req, res) => {
  try {
    let path = resolve(
      root,
      '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname),
    )
    if (path !== resolve(root) && !path.startsWith(resolve(root) + sep)) {
      res.writeHead(403).end()
      return
    }
    if ((await stat(path)).isDirectory()) path = resolve(path, 'index.html')
    const file = await open(path, 'r')
    res.writeHead(200, {
      'Content-Type': types[extname(path)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    })
    file
      .createReadStream()
      .on('error', () => res.destroy())
      .pipe(res)
  } catch {
    res.writeHead(404).end('File not found')
  }
})
const port = Number(process.env.PORT ?? 4173)
server.listen(port, '127.0.0.1', () => console.log('Local: http://127.0.0.1:' + port + '/'))
