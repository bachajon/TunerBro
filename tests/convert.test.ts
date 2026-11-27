// SPDX-License-Identifier: AGPL-3.0-or-later
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { parseA2l } from '../packages/core/src/a2l'

it('converts calibration items alongside a checksum declaration and preserves the destination on unsupported input', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tunerbro-convert-'))
  try {
    const input = join(dir, 'bench.xdf'),
      output = join(dir, 'bench.a2l')
    const xdf =
      '<XDFFORMAT><XDFCONSTANT><title>Bench value</title><EMBEDDEDDATA mmedaddress="0x40" mmedelementsize="2"/></XDFCONSTANT><XDFCHECKSUM/></XDFFORMAT>'
    const cli = fileURLToPath(new URL('../scripts/convert.ts', import.meta.url))
    const convert = () =>
      spawnSync(
        process.execPath,
        ['--import', 'tsx', cli, input, output, '--address-offset', '-0x10'],
        { encoding: 'utf8' },
      )
    writeFileSync(input, xdf)
    const success = convert()
    expect(success.status, success.stderr).toBe(0)
    expect(success.stdout).toContain('Checksum declarations are omitted')
    const saved = readFileSync(output, 'utf8')
    expect(parseA2l(saved).items[0]).toMatchObject({
      name: 'Bench value',
      data: { bits: 16, offset: 0x30 },
    })
    writeFileSync(input, xdf.replace('</XDFFORMAT>', '<XDFUNKNOWN/></XDFFORMAT>'))
    const refused = convert()
    expect(refused.status).not.toBe(0)
    expect(refused.stderr).toContain('Unsupported XDF element XDFUNKNOWN')
    expect(readFileSync(output, 'utf8')).toBe(saved)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
