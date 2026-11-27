// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'
import { writeXdf } from '../../packages/core/src/xdf'
import type { DefinitionPack } from '../../packages/core/src/model'

test('cross-compares an XDF scalar against its named A2L peer in a differently sized image', async ({ page }) => {
  const primary = Buffer.alloc(65536)
  primary[0x4000] = 12
  const label = { bits: 16 as const, stride:0, offset:0, count:1, labels:[0] }
  const pack: DefinitionPack = { name:'Cross compare',version:1,regionSize:primary.length,items:[{
    id:'baseline',name:'SharedGain',kind:'value',origin:'user',address:0x4000,x:label,y:label,
    data:{bits:8,offset:0x4000,rowStride:1,colStride:1},
  }]}
  const second = new Uint8Array(0x1f0000)
  const view = new DataView(second.buffer)
  view.setUint32(0x1efef0,0x10000,true)
  view.setUint32(0x1efef4,0x1ffef7,true)
  view.setUint16(0x6000,20,false)
  view.setUint16(0x16000,66,false)
  const source = `ASAP2_VERSION 1 71
/begin PROJECT Synthetic ""
/begin MODULE Test ""
/begin MOD_COMMON "" BYTE_ORDER MSB_FIRST /end MOD_COMMON
/begin RECORD_LAYOUT Word FNC_VALUES 1 UWORD ROW_DIR DIRECT /end RECORD_LAYOUT
/begin COMPU_METHOD Half "" LINEAR "%5.1" "" COEFFS_LINEAR 0.5 0 /end COMPU_METHOD
/begin CHARACTERISTIC Other "" VALUE 0x16020 Word 0 Half 0 255 /end CHARACTERISTIC
/begin CHARACTERISTIC SharedGain "" VALUE 0x16000 Word 0 Half 0 255 /end CHARACTERISTIC
/end MODULE /end PROJECT`
  await page.goto('/')
  await page.getByLabel('Open calibration image').setInputFiles({ name:'primary.bin',mimeType:'application/octet-stream',buffer:primary })
  await expect(page.getByRole('heading',{name:'primary.bin',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Definitions',exact:true}).click()
  await page.getByLabel('Load definition files').setInputFiles({name:'first.xdf',mimeType:'application/xml',buffer:Buffer.from(writeXdf(pack))})
  const grid = page.getByRole('grid',{name:'SharedGain'})
  await expect(grid.getByRole('gridcell')).toHaveText('12')
  await page.getByRole('button',{name:'Compare',exact:true}).click()
  await page.getByLabel('Comparison image',{exact:true}).setInputFiles({name:'secondary.bin',mimeType:'application/octet-stream',buffer:Buffer.from(second)})
  const dialog = page.getByRole('dialog',{name:'Compare images'})
  await expect(dialog.getByText('secondary.bin')).toBeVisible()
  await page.getByLabel('Comparison definition',{exact:true}).setInputFiles({name:'other.a2l',mimeType:'text/plain',buffer:Buffer.from(source)})
  await expect(page.getByText('Comparing maps by name', { exact:true })).toBeVisible()
  if (await dialog.isVisible()) await dialog.getByRole('button',{name:'Close dialog'}).click()
  // Distinct absolute address, file offset, endianness and conversion.
  // The expected difference is 12 - (20 * 0.5).
  await expect(grid.getByRole('gridcell')).toHaveText('2')
  await page.getByRole('button',{name:'Compare',exact:true}).click()
  await dialog.getByRole('button',{name:'Clear comparison'}).click()
  await expect(grid.getByRole('gridcell')).toHaveText('12')
})
