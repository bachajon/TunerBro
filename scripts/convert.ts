// SPDX-License-Identifier: GPL-3.0-or-later
import { readFile, writeFile, readdir, mkdir, rename, rm } from 'node:fs/promises'
import { resolve, basename, dirname, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { parseXdf, xdfChecksumNotice } from '../packages/core/src/xdf'
import { parseAddressOffset } from '../packages/core/src/values'
import { exportA2l, parseA2l } from '../packages/core/src/a2l'
import { compareDefinition } from './verify-definition'

const root = fileURLToPath(new URL('../', import.meta.url))
const args = process.argv.slice(2)
const option = args.indexOf('--address-offset')
let override: number | undefined
if (option >= 0) {
  override = parseAddressOffset(args[option + 1] ?? '')
  if (override === undefined) throw Error('Missing --address-offset value')
  args.splice(option, 2)
}
async function convert(input: string, output: string) {
  if (extname(input).toLowerCase() !== '.xdf' || extname(output).toLowerCase() !== '.a2l')
    throw Error('Expected input.xdf and output.a2l')
  const pack = parseXdf(await readFile(input))
  const issues = pack.diagnostics.filter((message) => message !== xdfChecksumNotice)
  if (issues.length) throw Error(issues.join('\n'))
  const delta =
    override ?? (pack.xdf.dialect === 'yamaflash' && pack.regionSize === 0x1f0000 ? 0x10000 : 0)
  const { text, diagnostics } = exportA2l(pack, { addressOffset: delta })
  const again = parseA2l(text, { addressOffset: -delta })
  if (again.diagnostics?.length) throw Error(again.diagnostics.join('\n'))
  compareDefinition(pack, again)
  await mkdir(dirname(output), { recursive: true })
  const temporary = output + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, text)
    await rename(temporary, output)
  } finally {
    await rm(temporary, { force: true })
  }
  const displacement = (delta < 0 ? '-0x' : '+0x') + Math.abs(delta).toString(16)
  console.log(basename(output) + '  ' + pack.items.length + ' items  ' + displacement)
  for (const warning of [...pack.diagnostics, ...diagnostics]) console.log('  ' + warning)
}
if (args.length === 1 && args[0] === '--builtin') {
  const packs = resolve(root, 'packages/core/packs')
  for (const file of (await readdir(packs)).filter((p) => p.endsWith('.xdf')).sort())
    await convert(resolve(packs, file), resolve(packs, 'a2l', file.replace(/\.xdf$/, '.a2l')))
} else if (args.length === 2) await convert(resolve(args[0]), resolve(args[1]))
else
  throw Error(
    'Usage: npm run convert:xdf -- input.xdf output.a2l [--address-offset 0x10000], or npm run convert:packs',
  )
