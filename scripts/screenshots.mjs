// SPDX-License-Identifier: GPL-3.0-or-later
import { mkdir } from 'node:fs/promises'
import { chromium } from '@playwright/test'
import { serve } from '../tests/e2e/serve.mjs'

const output = new URL('../docs/screenshots/', import.meta.url)
await mkdir(output, { recursive: true })
const server = await serve()
const browser = await chromium.launch()
try {
  for (const [width, height] of [[390,844],[1024,850],[1600,1000]]) {
    for (const theme of ['light', 'dark']) {
      const context = await browser.newContext({
        viewport: { width, height }, colorScheme: theme, reducedMotion: 'reduce', deviceScaleFactor: 1,
      })
      try {
        const page = await context.newPage()
        await page.goto(server.base + '/pages/tunerbro/')
        async function capture(view) {
          await page.evaluate(async () => {
            await document.fonts.ready
            await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
          })
          await page.screenshot({ path: new URL(view + '-' + width + '-' + theme + '.png', output).pathname,
            fullPage: !['family', 'save', 'fullscreen'].includes(view), animations: 'disabled' })
        }
        await page.getByRole('button', { name: 'Open demo' }).waitFor()
        await capture('landing')
        await page.getByRole('button', { name: 'Open demo' }).click()
        await page.getByRole('grid').waitFor()
        const firstOffset = await page.locator('.map-tags code').innerText()
        await capture('editor')
        await page.getByRole('button', { name: 'Fullscreen plot' }).click()
        await page.getByRole('button', { name: 'Exit fullscreen' }).waitFor()
        await capture('fullscreen')
        await page.getByRole('button', { name: 'Exit fullscreen' }).click()
        await page.getByRole('tab', { name: 'Constants' }).click()
        await page.getByRole('button', { name: /^Edit Idle speed/ }).click()
        await capture('constants')
        await page.getByRole('tab', { name: 'Maps', exact: true }).click()
        await page.getByRole('button', { name: 'Copy across family' }).click()
        const copy = page.getByRole('dialog', { name: 'Copy across family' })
        await copy.getByRole('combobox', { name: 'From', exact: true }).selectOption('Mode 3')
        await copy.getByRole('combobox', { name: 'To', exact: true }).selectOption('Mode 1')
        await capture('family')
        await copy.getByRole('button', { name: 'Apply family copy' }).click()
        await page.getByRole('tab', { name: /^Diffs/ }).click()
        await page.getByRole('heading', { name: 'Changed values' }).waitFor()
        await capture('changes')
        await page.getByRole('tab', { name: 'Hex', exact: true }).click()
        await page.getByLabel('Go to file offset').fill(firstOffset)
        await page.getByRole('button', { name: 'Go', exact: true }).click()
        await capture('hex')
        await page.getByRole('button', { name: 'Save image', exact: true }).click()
        await page.getByRole('button', { name: 'Download BIN' }).waitFor()
        await capture('save')
        console.log('Captured synthetic screens at ' + width + 'px in ' + theme)
      } finally { await context.close() }
    }
  }
} finally {
  await browser.close()
  await server.close()
}
