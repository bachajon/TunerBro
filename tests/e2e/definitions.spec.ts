// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test'

test('cancels a large A2L import and keeps the current map available for editing', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button',{name:'Open demo',exact:true}).click()
  const grid = page.getByRole('grid',{name:'Response / Mode 1 / Gear 0'})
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
  await grid.press('+')
  await expect(grid.getByRole('gridcell').first()).toHaveClass(/edited/)
  await expect(page.getByRole('button',{name:/Undo/})).toBeEnabled()
})
