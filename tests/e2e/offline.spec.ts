// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test('the hosted app loads one release of the editor, styles and workers', async ({ page }) => {
  const urls: URL[] = []
  page.on('request', (request) => {
    urls.push(new URL(request.url()))
  })
  await page.goto('/pages/tunerbro/')
  await expect(page.getByRole('button', { name: 'Open BIN with definition' })).toBeVisible()
  const worker = page.waitForEvent('worker')
  await page.getByRole('tab', { name: 'Hex + waveform' }).click()
  const registration = await page.evaluate(
    async () => (await navigator.serviceWorker.ready).active!.scriptURL,
  )
  const version = new URL(registration).search
  expect(version).toMatch(/^\?v=[a-f0-9]{16}$/)
  expect(new URL((await worker).url()).search).toBe(version)
  for (const path of ['site.js', 'embed/editor.js', 'embed/editor.css']) {
    expect(urls.find((url) => url.pathname === '/pages/tunerbro/' + path)?.search).toBe(version)
  }
})

test('review a changed byte in full layout, save, reopen and undo offline', async ({
  page,
  context,
}) => {
  await page.goto('/pages/tunerbro/')
  await page.getByRole('button', { name: 'Open demo' }).click()
  await expect(page.getByRole('tab', { name: 'Overview' })).toBeVisible()
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await context.setOffline(true)
  await page.getByRole('tab', { name: 'Hex + waveform', exact: true }).click()
  await page.getByLabel('Inspector layout').selectOption('full')
  await expect(page.locator('.tb-linked .plot canvas')).toBeVisible()
  await expect(page.getByLabel('Image waveform')).toBeVisible()
  await page.getByRole('button', { name: 'Bookmarks' }).click()
  await page.getByLabel('Bookmark note').fill('Inspect here')
  await page.getByRole('button', { name: /Mark 0x/ }).click()
  await page.getByRole('button', { name: 'Find / edit' }).click()
  await page.getByLabel('Go to file offset').fill('00')
  await page.getByRole('button', { name: 'Go', exact: true }).click()
  await page.getByLabel('Replacement bytes').fill('AF')
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Fill selection' }).click()
  await page.getByRole('button', { name: 'Side by side' }).click()
  await expect(page.locator('.tb-hex-row [data-diff]')).toHaveCount(2)
  await page.getByRole('tab', { name: 'Overview' }).click()
  await expect(page.locator('.tb-metrics')).toContainText('1 outside definitions')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save project' }).click()
  const project = await download
  expect(project.suggestedFilename()).toMatch(/\.tbr$/)
  page.once('dialog', (d) => d.accept())
  await page.getByLabel('Open calibration image').setInputFiles({
    name: 'session.tbr',
    mimeType: 'application/octet-stream',
    buffer: await readFile((await project.path())!),
  })
  await expect(page.locator('.activity')).toContainText('Opened')
  await page.getByRole('tab', { name: 'Hex + waveform', exact: true }).click()
  await page.getByRole('button', { name: /Bookmarks/ }).click()
  await expect(page.locator('.tb-zones')).toContainText('Inspect here')
  await page.getByRole('button', { name: /Undo/ }).click()
  await expect(page.locator('[role=gridcell][data-byte="0"]')).toHaveText('00')
})
