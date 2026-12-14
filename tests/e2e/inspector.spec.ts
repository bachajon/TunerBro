// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'
import type { DefinitionPack, MapItem } from '../../packages/core/src/model'
import { writeXdf } from '../../packages/core/src/xdf'
import { exportA2l } from '../../packages/core/src/a2l'

test('maps the final bytes of an 8 MiB image and navigates between the map and hex on a phone', async ({
  page
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const bytes = Buffer.alloc(8 * 1024 * 1024)
  bytes.writeUInt16LE(0x1234, bytes.length - 4)
  bytes.writeUInt16LE(0x5678, bytes.length - 2)
  await page.goto('/pages/tunerbro/')
  await page.getByLabel('Open calibration image').setInputFiles({
    name: 'synthetic-8m.bin',
    mimeType: 'application/octet-stream',
    buffer: bytes
  })
  await page.getByRole('tab', { name: 'Hex + waveform', exact: true }).click()
  const inspector = page.getByRole('grid', { name: 'Image bytes' })
  await page.getByLabel('Go to file offset').fill('7FFFFC')
  await page.getByRole('button', { name: 'Go', exact: true }).click()
  await expect(inspector.locator('[data-byte="8388604"]')).toBeVisible()
  await inspector.press('Shift+ArrowRight')
  await inspector.press('Shift+ArrowRight')
  await inspector.press('Shift+ArrowRight')
  await expect(inspector.locator('[aria-selected="true"]')).toHaveCount(4)
  expect(await inspector.getByRole('gridcell').count()).toBeLessThan(400)
  await page.getByRole('button', { name: 'Map selection' }).click()
  await page.getByLabel('Map name').fill('Tail words')
  await page.getByRole('button', { name: 'Save definition' }).click()
  const table = page.getByRole('grid', { name: 'Tail words' })
  await expect(table.locator('td[data-c="0"]')).toHaveText('4660')
  await expect(table.locator('td[data-c="1"]')).toHaveText('22136')
  await page.getByRole('tab', { name: 'Hex + waveform', exact: true }).click()
  await expect(inspector.locator('[data-byte="8388604"]')).toHaveAttribute('data-role', 'data')
  await page.getByRole('button', { name: 'Open map' }).click()
  await expect(table).toBeVisible()
})

test('compares XDF and A2L maps by name and jumps to the changed cell in physical units', async ({
  page
}) => {
  const axis = { bits: 8 as const, count: 2, offset: 0, stride: 1, labels: [0, 1] }
  const item: MapItem = {
    id: 'test',
    origin: 'user',
    kind: 'table',
    name: 'Test demand',
    address: 16,
    x: axis,
    y: axis,
    data: { bits: 8, offset: 16, rowStride: 2, colStride: 1, unit: 'rpm' }
  }
  const pack: DefinitionPack = { version: 1, name: 'Local layout', regionSize: 128, items: [item] }
  const other: DefinitionPack = {
    version: 1,
    name: 'Alternate layout',
    regionSize: 256,
    items: [{ ...item, id: 'another-id', address: 80, data: { ...item.data, offset: 80, scale: 0.5 } }]
  }
  const left = Buffer.alloc(128),
    right = Buffer.alloc(256)
  left.set([1, 2, 3, 11], 16)
  right.set([2, 4, 6, 26], 80)
  await page.goto('/pages/tunerbro/')
  await page
    .getByLabel('Open calibration image')
    .setInputFiles({ name: 'first.bin', mimeType: 'application/octet-stream', buffer: left })
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await page
    .getByLabel('Load definition files')
    .setInputFiles({ name: 'first.xdf', mimeType: 'text/xml', buffer: Buffer.from(writeXdf(pack)) })
  await expect(page.getByRole('grid', { name: 'Test demand' })).toBeVisible()
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page
    .getByLabel('Comparison image')
    .setInputFiles({ name: 'other.bin', mimeType: 'application/octet-stream', buffer: right })
  await expect(page.getByRole('dialog')).toContainText('other.bin')
  await page
    .getByLabel('Comparison definition')
    .setInputFiles({ name: 'other.a2l', mimeType: 'text/plain', buffer: Buffer.from(exportA2l(other).text) })
  await expect(page.getByText('Comparing maps by name', { exact: true })).toBeAttached()
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('tab', { name: 'Diffs', exact: true }).click()
  const changed = page.getByRole('button', { name: 'Row 2, column 2' })
  await expect(changed).toBeVisible()
  await expect(changed.locator('xpath=ancestor::tr')).toContainText('13')
  await expect(changed.locator('xpath=ancestor::tr')).toContainText('11')
  await changed.click()
  await expect(
    page.getByRole('grid', { name: 'Test demand' }).locator('td[data-r="1"][data-c="1"]')
  ).toHaveAttribute('aria-selected', 'true')
})

test('displays a read-only map and breakpoint in raw units when XDF formulas are unavailable', async ({
  page
}) => {
  const input = Buffer.alloc(128)
  input.set([4, 7], 8)
  input.set([17, 19], 32)
  const xdf = `<XDFFORMAT><XDFHEADER><deftitle>Stored counters</deftitle></XDFHEADER>
    <XDFTABLE><title>Diagnostic counters</title><XDFAXIS id="x"><indexcount>2</indexcount>
      <EMBEDDEDDATA mmedelementsizebits="8" mmedaddress="8"/><units>rpm</units><MATH equation="LOOKUP(X)"/>
    </XDFAXIS><XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="32" mmedelementsizebits="8" mmedcolcount="2"/>
      <units>kPa</units><MATH equation="CELL(1;X)"/></XDFAXIS></XDFTABLE>
    </XDFFORMAT>`
  await page.goto('/pages/tunerbro/')
  await page
    .getByLabel('Open calibration image')
    .setInputFiles({ name: 'counters.bin', mimeType: 'application/octet-stream', buffer: input })
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await page
    .getByLabel('Load definition files')
    .setInputFiles({ name: 'counters.xdf', mimeType: 'text/xml', buffer: Buffer.from(xdf) })
  const grid = page.getByRole('grid', { name: 'Diagnostic counters' })
  await expect(grid.locator('td[data-c="0"]')).toHaveText('17 raw')
  const axis = grid.getByRole('button', { name: '4 raw', exact: true })
  await expect(axis).toHaveAttribute('title', /LOOKUP.*raw storage values/)
  await expect(page.getByRole('button', { name: 'Set', exact: true })).toBeDisabled()
  await expect(page.locator('.grid-pane .notice').filter({ hasText: 'CELL(1;X)' })).toContainText(
    'raw storage values'
  )
  await axis.dblclick()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
