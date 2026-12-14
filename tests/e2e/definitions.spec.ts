// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'

test('opens an identified BIN with a user-supplied XDF and offers one demo', async ({ page, context, request }) => {
  const packRequests: string[] = []
  context.on('request', req => {
    if (/\/packs\//.test(new URL(req.url()).pathname)) packRequests.push(req.url())
  })
  await page.goto('/pages/tunerbro/')
  await expect(page.getByRole('button', { name: 'Open demo', exact: true })).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Definitions', exact: true })).toHaveCount(0)

  const image = Buffer.alloc(0x1f0000)
  image.write('1289c04042524c44', 0x1efd08, 'hex')
  image.writeUInt32LE(0x10000, 0x1efef0)
  image.writeUInt32LE(0x1ffef7, 0x1efef4)
  await page.getByLabel('Open calibration image').setInputFiles({
    name: 'local.bin', mimeType: 'application/octet-stream', buffer: image,
  })
  await expect(page.getByText(/BRL-8591A-10/)).toBeVisible()
  await expect(page.getByRole('grid')).toHaveCount(0)
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await expect(page.getByRole('button', { name: /library/i })).toHaveCount(0)
  await page.getByLabel('Load definition files').setInputFiles({
    name: 'local.xdf', mimeType: 'application/xml',
    buffer: Buffer.from('<XDFFORMAT><XDFCONSTANT><title>Bench value</title><EMBEDDEDDATA mmedaddress="0x40" mmedelementsize="2"/></XDFCONSTANT></XDFFORMAT>'),
  })
  await expect(page.getByRole('grid', {name: 'Bench value'})).toBeVisible()
  expect(packRequests).toEqual([])
  for (const file of ['tenere.xdf', 'a2l/tenere.a2l']) {
    expect((await request.get('/pages/tunerbro/embed/packs/' + file)).status()).toBe(404)
  }
})

test('cancels a large A2L import and keeps the current map available for editing', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button',{name:'Open demo',exact:true}).click()
  const grid = page.getByRole('grid',{name:'Torque map 2nd A (lock-up engaged)'})
  await expect(grid).toBeVisible()
  await page.getByLabel('Load definition files').evaluate(input => {
    const fileInput = input as HTMLInputElement
    const parts = ['/begin PROJECT P "" /begin MODULE M "" /begin RECORD_LAYOUT L FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT\n']
    const description = 'Synthetic record description. '.repeat(125)
    for (let i=0; i<16_384; i++) {
      parts.push('/begin CHARACTERISTIC C'+i+' "'+description+'" VALUE '+i+' L 0 NO_COMPU_METHOD 0 255 /end CHARACTERISTIC\n')
    }
    parts.push('/end MODULE /end PROJECT')
    const transfer = new DataTransfer()
    transfer.items.add(new File(parts,'cancellable.a2l'))
    fileInput.files = transfer.files
    fileInput.dispatchEvent(new Event('change',{bubbles:true}))
  })
  const status = page.getByRole('status').filter({hasText:/Parsing \d+%/})
  const cancel = status.getByRole('button',{name:'Cancel'})
  await expect(cancel).toBeVisible()
  await cancel.click()
  await expect(page.getByRole('button',{name:'Cancel',exact:true})).toHaveCount(0)
  await expect(grid).toBeVisible()
  await grid.getByRole('gridcell').first().click()
  await grid.press('+')
  await expect(grid.getByRole('gridcell').first()).toHaveClass(/edited/)
  await expect(page.getByRole('button',{name:/Undo/})).toBeEnabled()
})
