// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { display, rawValue } from './expected'
import { demo } from '../../fixtures/demo'

test('writes the edited image to the original file handle and holds a replacement while changes are unsaved', async ({ page }) => {
  const sample = demo()
  const map = sample.pack.items[0]
  const stored = rawValue(map,42.7)
  await page.addInitScript(({ encoded }) => {
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
    const audit = { writes:0, closes:0, digest:'' }
    Object.defineProperty(window,'qaFile',{ value:audit })
    // The file picker and writable stream are supplied by the OS. Provide an
    // in-memory handle so this test never changes an actual file on the user’s disk.
    Object.defineProperty(window,'showOpenFilePicker',{ configurable:true, value:async () => [{
      getFile:async () => new File([bytes],'picked.bin'),
      createWritable:async () => ({
        async write(data:Uint8Array<ArrayBuffer>) {
          audit.writes++
          const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',data))
          audit.digest = Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('')
        },
        async close() { audit.closes++ },
      }),
    }]})
  }, { encoded: Buffer.from(sample.bytes).toString('base64') })
  await page.goto('/')
  await page.getByRole('button',{name:'Open BIN file'}).click()
  await expect(page.getByRole('heading',{name:'picked.bin',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Definitions',exact:true}).click()
  await page.getByLabel('Load definition files').setInputFiles({
    name:'demo.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(sample.pack)),
  })
  await page.getByLabel('Cell value').fill('42.7')
  await page.getByRole('button',{name:'Set',exact:true}).click()
  await expect(page.getByRole('gridcell').first()).toHaveText(display(map,stored))
  const once = page.waitForEvent('dialog').then(async dialog => {
    expect(dialog.message()).toMatch(/unsaved/i)
    await dialog.dismiss()
  })
  await page.getByLabel('Open calibration image').setInputFiles({name:'replacement.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(1024)})
  await once
  await expect(page.getByRole('heading',{name:'picked.bin',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Save image',exact:true}).click()
  await page.getByRole('button',{name:'Save in place',exact:true}).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)

  const expected = new Uint8Array(sample.bytes)
  const view = new DataView(expected.buffer)
  view.setUint16(map.data.offset,stored,true)
  const actual = await page.evaluate(() => (window as unknown as {qaFile:object}).qaFile)
  expect(actual).toEqual({writes:1,closes:1,digest:createHash('sha256').update(expected).digest('hex')})
})
