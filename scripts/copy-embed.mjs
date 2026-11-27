// SPDX-License-Identifier: AGPL-3.0-or-later
// Copy the browser runtime and its notices into an embedding application.
import { copyFile, mkdir, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.argv.length !== 3) throw Error('Usage: node scripts/copy-embed.mjs <asset-directory>')
const source = fileURLToPath(new URL('../packages/editor/dist/', import.meta.url))
const dest = resolve(process.argv[2])
const files = ['editor.js', 'worker.js', 'editor.css', 'flash-shell.css', 'inter.woff2', 'mono.woff2']
files.push(...(await readdir(source)).filter(name => name.endsWith('.txt')))
await mkdir(dest, { recursive: true })
for (const file of files) await copyFile(join(source, file), join(dest, file))
