// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, test } from '@playwright/test'

test('edits scalar constants inline and reviews changes across maps and constants', async ({ page }) => {
  await page.goto('/pages/tunerbro/')
  await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toHaveAttribute('href', 'https://github.com/bachajon/tunerbro')
  await page.getByRole('button', { name: 'Open demo', exact: true }).click()
  await page.getByLabel('Cell value').fill('45')
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await page.getByRole('tab', { name: 'Constants' }).click()
  await expect(page.locator('.constant-row')).toHaveCount(3)
  const edit = page.getByRole('button', { name: /^Edit Idle speed/ })
  await edit.click()
  const input = page.getByRole('textbox', { name: 'Idle speed', exact: true })
  await input.fill('1310')
  await input.press('Escape')
  await expect(edit).toContainText('1250')
  await edit.click()
  await input.fill('invalid')
  await input.press('Enter')
  await expect(page.getByRole('alert')).toContainText('Enter a number')
  await input.fill('1310')
  await input.press('Enter')
  await expect(edit).toContainText('1310')
  await expect(edit).toBeFocused()
  await page.getByRole('button', { name: /Undo/ }).click()
  await expect(edit).toContainText('1250')
  await page.getByRole('button', { name: /Redo/ }).click()
  await expect(edit).toContainText('1310')
  await page.getByRole('tab', { name: /^Diffs/ }).click()
  const rows = page.locator('.tb-cell-changes tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('Response / Mode 1 / Gear 0')
  await page.getByRole('searchbox', { name: 'Filter diffs by map' }).fill('idle')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('+60 rpm')
  await rows.getByRole('button', { name: 'Value' }).click()
  await expect(page.getByRole('grid', { name: 'Idle speed' })).toBeVisible()
  await expect(page.getByRole('gridcell', { selected: true })).toHaveText('1310')
})

for (const fallback of [false, true]) {
  test('expands and restores the plot ' + (fallback ? 'in a narrow embedded viewport' : 'with browser fullscreen available'), async ({ page }) => {
    if (fallback) {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { value: false }))
    }
    await page.goto('/pages/tunerbro/')
    await page.getByRole('button', { name: 'Open demo', exact: true }).click()
    const grid = page.getByRole('grid')
    const selected = grid.locator('td[data-r="2"][data-c="3"]')
    await selected.click()
    const open = page.getByRole('button', { name: 'Fullscreen plot' })
    await open.click()
    const exit = page.getByRole('button', { name: 'Exit fullscreen' })
    await expect(exit).toBeVisible()
    const panel = page.locator('.plot-expanded')
    const size = await panel.boundingBox()
    // Native fullscreen can change the viewport to the monitor's dimensions.
    const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    expect(Math.abs(size!.width - viewport.width)).toBeLessThanOrEqual(2)
    expect(Math.abs(size!.height - viewport.height)).toBeLessThanOrEqual(2)
    const canvas = page.locator('.plot-expanded canvas')
    const box = (await canvas.boundingBox())!
    expect(box.height).toBeGreaterThan(size!.height * 0.70)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2 + 12)
    await page.mouse.up()
    await page.getByRole('combobox', { name: 'Plot type' }).selectOption('curves')
    if (fallback) await page.keyboard.press('Escape')
    else await exit.click()
    await expect(open).toBeVisible()
    await expect(open).toBeFocused()
    await expect(page.getByRole('combobox', { name: 'Plot type' })).toHaveValue('curves')
    await expect(selected).toHaveAttribute('aria-selected', 'true')
  })
}

test('keeps modify controls above the grid and aligns the table with the map browser', async ({ page }) => {
  await page.goto('/pages/tunerbro/')
  await page.getByRole('button', { name: 'Open demo', exact: true }).click()
  for (const width of [1600, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const toolbar = (await page.getByRole('group', { name: 'Modify selected cells' }).boundingBox())!
    const grid = (await page.locator('.grid-scroll').boundingBox())!
    expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(grid.y + 1)
    if (width > 760) {
      const browser = (await page.locator('.browser').boundingBox())!
      const pane = (await page.locator('.grid-pane').boundingBox())!
      expect(Math.abs(browser.y + browser.height - pane.y - pane.height)).toBeLessThanOrEqual(1)
    }
  }
})

test('pages across diffing maps and preserves exact read-only scalar values', async ({ page }) => {
  const axis = { bits: 8, offset: 0, stride: 0, count: 1, labels: [0] }
  function parameter(name: string, offset: number, cols: number, bits = 8) {
    return { id: name, name, kind: cols === 1 ? 'value' : 'table', origin: 'user', address: offset,
      x: { ...axis, count: cols, labels: Array.from({ length: cols }, (_, i) => i) }, y: axis,
      data: { bits, offset, colStride: bits / 8, rowStride: cols * bits / 8 } }
  }
  const bin = Buffer.alloc(128)
  bin.writeBigUInt64LE(0xfedcba9876543210n, 96)
  const pack = { version: 1, name: 'Two curves', items: [
    parameter('First curve', 8, 37), parameter('Second curve', 48, 12), parameter('Counter', 96, 1, 64),
  ] }
  await page.goto('/pages/tunerbro/')
  await page.getByLabel('Open calibration image').setInputFiles({ name: 'before.bin', mimeType: 'application/octet-stream', buffer: bin })
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await page.getByLabel('Load definition files').setInputFiles({ name: 'curves.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) })
  await expect(page.getByRole('grid', { name: 'First curve' })).toBeVisible()
  await page.getByRole('tab', { name: 'Constants' }).click()
  const counter = page.getByRole('button', { name: /^Edit Counter/ })
  await expect(counter).toBeDisabled()
  await expect(counter).toHaveText('18364758544493064720 raw')
  const peer = Buffer.from(bin)
  peer.fill(8, 8, 45)
  peer.fill(4, 48, 60)
  await page.getByRole('button', { name: 'Compare', exact: true }).click()
  await page.getByLabel('Comparison image').setInputFiles({ name: 'peer.bin', mimeType: 'application/octet-stream', buffer: peer })
  await expect(page.getByRole('dialog')).toContainText('peer.bin')
  await page.getByRole('button', { name: 'Close dialog' }).click()
  await page.getByRole('tab', { name: /^Diffs/ }).click()
  const rows = page.locator('.tb-cell-changes tbody tr')
  await expect(rows).toHaveCount(40)
  await expect(rows.last()).toContainText('Second curve')
  await expect(rows.last().getByRole('button')).toHaveText('Row 1, column 3')
  await page.getByRole('button', { name: 'Next changes page' }).click()
  await expect(rows).toHaveCount(9)
  await expect(rows.first().getByRole('button')).toHaveText('Row 1, column 4')
  await page.getByRole('searchbox', { name: 'Filter diffs by map' }).fill('second')
  await expect(rows).toHaveCount(12)
  await expect(rows.first().getByRole('button')).toHaveText('Row 1, column 1')
})
