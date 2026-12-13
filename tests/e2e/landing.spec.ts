// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'

test('scrolls between the map, editable sample and comparison without editing the demo', async ({
  page,
}) => {
  await page.goto('/pages/tunerbro/')
  const surface = page.locator('.torque-preview canvas')
  await expect(surface).toHaveAttribute('aria-label', /216.6 Nm/)
  await surface.press('ArrowRight')
  await expect(surface).toHaveAttribute('aria-label', /29.9% demand/)
  const rotate = page.getByRole('slider', { name: 'Rotate torque map' })
  await rotate.press('End')
  await expect(rotate).toHaveValue('30')

  await page.evaluate(() => window.scrollTo(0, window.innerHeight * 0.65))
  const table = page.getByRole('table', { name: 'Torque preview in Nm' })
  await expect(table).toBeVisible()
  await expect(table.locator('.sample-selection')).toHaveCount(12)
  const control = page.getByRole('slider', { name: 'Torque adjustment' })
  await control.press('Home')
  await expect(table.getByRole('row', { name: /3000/ })).toContainText('184.1')
  await page.getByRole('button', { name: /Compare to stock/ }).click()
  await expect(surface).toHaveAttribute('aria-label', /184.1 Nm/)
  await expect(page.locator('.map-tools')).toContainText('Stock 216.6 Nm')
  await page.getByRole('button', { name: 'Open demo' }).click()
  await expect(page.getByRole('grid', { name: 'Torque map 2nd A (lock-up engaged)' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Undo/ })).toBeDisabled()
})

test('reduced-motion users can switch chapters directly on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  for (const chapter of ['Table editor', 'Compare to stock', '3D surface']) {
    const button = page.getByRole('button', { name: new RegExp(chapter) })
    await button.click()
    await expect(button).toHaveAttribute('aria-current', 'step')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
  await page.getByText('Map families', { exact: true }).click()
  await expect(page.getByText(/Preview matching gears/)).toBeVisible()
})
