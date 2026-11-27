// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { parseA2l } from '../../core/src/a2l'
import { decodeA2lFile, prepareA2lIncludes, selectedA2lFiles } from './a2l-file'

async function decode(bytes: Uint8Array<ArrayBuffer>) {
  let result = ''
  for await (const chunk of decodeA2lFile(new Blob([bytes]))) result += chunk
  return result
}

it('decodes ISO-8859-1 without a BOM, and marked UTF-8/16/32 in both orders', async () => {
  expect(await decode(Uint8Array.from([0xb5, 0xb0, 0x80]))).toBe('µ°\u0080')
  for (const input of [
    [0xef, 0xbb, 0xbf, 0xc2, 0xb5],
    [0xff, 0xfe, 0xb5, 0],
    [0xfe, 0xff, 0, 0xb5],
    [0xff, 0xfe, 0, 0, 0xb5, 0, 0, 0],
    [0, 0, 0xfe, 0xff, 0, 0, 0, 0xb5],
  ])
    expect(await decode(Uint8Array.from(input))).toBe('µ')
  await expect(decode(Uint8Array.from([0xff, 0xfe, 0, 0, 0xb5]))).rejects.toThrow(
    /Incomplete UTF-32/,
  )
})

it('resolves flat picker sidecars relative to nested includes and retains their declared encodings', async () => {
  const main = new File(
    ['/begin PROJECT P "" /begin MODULE M "" /include "refs/index.inc" /end MODULE /end PROJECT'],
    'main.a2l',
  )
  const index = new File(['/include "methods/cell.inc"'], 'index.inc')
  const words =
    '/begin CHARACTERISTIC Temp "Temperature °" VALUE 0 R 0 NO_COMPU_METHOD 0 255 /end CHARACTERISTIC ' +
    '/begin RECORD_LAYOUT R FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT'
  const bytes = Uint8Array.from(words, (char) => char.charCodeAt(0))
  const cell = new File([bytes], 'cell.inc')
  const options = await prepareA2lIncludes(main, selectedA2lFiles(main, [main, index, cell]))
  const parsed = parseA2l(await main.text(), options)
  expect(parsed.diagnostics).toEqual([])
  expect(parsed.items[0].note).toBe('Temperature °')
  const ambiguous = (await main.text()).replace(
    '/end MODULE',
    '/include "other/index.inc" /end MODULE',
  )
  expect(() => parseA2l(ambiguous, options)).toThrow(/Ambiguous selected include/)
  await expect(
    prepareA2lIncludes(main, selectedA2lFiles(main, [main, index, new File([''], 'index.inc')])),
  ).rejects.toThrow(/same path/)
})
