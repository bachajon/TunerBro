// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'

test('the landing table and full workspace share live values, styles and editing history', async ({
  page,
}) => {
  await page.goto('/pages/tunerbro/')
  const demo = page.getByRole('region', { name: 'Interactive TunerBro demo' })
  const grid = page.getByRole('grid', { name: 'Torque map 2nd A (lock-up engaged)' })
  await expect(demo.locator('.map-stage .cells td')).toHaveCount(289)
  await expect(grid.locator('td.edited')).toHaveCount(12)
  const cell = grid.locator('[data-r="6"][data-c="7"]')
  const color = () => cell.evaluate((el) => getComputedStyle(el).backgroundColor)
  const before = await cell.innerText()
  await cell.click()
  await page.getByLabel('Cell value').fill('184.5')
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await expect(cell).toHaveText('184.5')
  const fill = await color()
  await demo.getByRole('tab', { name: '3D plot' }).click()
  await page.getByLabel('Plot type').selectOption('blend')
  await page.getByLabel('Current weight').press('Home')
  await expect(page.getByLabel('Current weight')).toHaveValue('0')
  await demo.getByRole('tab', { name: 'Diffs' }).click()
  const rows = demo.locator('.tb-cell-changes tbody tr')
  await expect(rows).toHaveCount(12)
  await rows.filter({ hasText: '184.5' }).first().getByRole('button').click()
  await expect(cell).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('button', { name: 'Open demo', exact: true }).click()
  await expect(demo).toHaveCount(0)
  await expect(cell).toHaveText('184.5')
  expect(await color()).toBe(fill)
  await page.getByRole('button', { name: /Undo/ }).click()
  await expect(cell).toHaveText(before)
  await page.getByRole('button', { name: /Undo/ }).click()
  await expect(grid.locator('td.edited')).toHaveCount(0)
})
test('the landing page runs real analysis and discovery, including on mobile with motion reduced', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const demo = page.getByRole('region', { name: 'Interactive TunerBro demo' })
  for (const name of ['Overview', 'Discover', 'Hex + waveform', 'Diffs', 'Constants', 'Table']) {
    const tab = demo.getByRole('tab', { name, exact: true })
    await tab.click()
    await expect(tab).toHaveAttribute('aria-selected', 'true')
    if (name === 'Overview')
      await expect(demo.locator('.tb-metrics')).toContainText('0 outside definitions')
    if (name === 'Discover')
      await expect(demo.getByRole('button', { name: 'Review definition' })).toBeVisible()
    if (name === 'Hex + waveform') {
      await expect(demo.getByLabel('Image waveform')).toBeVisible()
      await expect(demo.locator('.tb-linked .plot canvas')).toBeVisible()
      await expect(demo.locator('.tb-peer').first()).toBeVisible()
    }
    if (name === 'Diffs') await expect(demo.locator('.tb-cell-changes tbody tr')).toHaveCount(12)
    if (name === 'Constants') await expect(demo.locator('.constant-row')).toHaveCount(3)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
  await demo.getByRole('button', { name: /Undo/ }).click()
  await expect(demo.locator('.demo-count')).toHaveText('Stock values')
  page.once('dialog', (dialog) => dialog.accept())
  await demo.getByRole('button', { name: 'Reset demo' }).click()
  await expect(demo.locator('.demo-count')).toContainText('12 changed cells')
  await page.getByText('Map families', { exact: true }).click()
  await expect(page.getByText(/Preview matching gears/)).toBeVisible()
})
