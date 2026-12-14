// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { demo } from '../../fixtures/demo'
import { writeXdf } from '../../packages/core/src/xdf'
import type { MapItem } from '../../packages/core/src/model'
import { display, rawValue } from './expected'

function cell(page: Page, row: number, col: number) {
  return page.locator('td[role="gridcell"][data-r="' + row + '"][data-c="' + col + '"]')
}
async function openFile(page: Page, name: string, bytes: Uint8Array) {
  await page.getByLabel('Open calibration image').setInputFiles({
    name, mimeType: 'application/octet-stream', buffer: Buffer.from(bytes),
  })
  await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
}
function address(m: MapItem, row: number, col: number) {
  return m.data.offset + row * m.data.rowStride + col * m.data.colStride
}
test('opens a BIN and XDF, edits and pastes, copies a family, undoes, and saves exact bytes', async ({ page, baseURL }) => {
  const sample = demo()
  const member = (mode: number, gear: number) => sample.pack.items.find(m => m.name.endsWith(' / Mode ' + mode + ' / Gear ' + gear))!
  const destination = member(1, 0), source = member(3, 0)
  const edited = display(source, rawValue(source, 73.4))
  const original = new DataView(sample.bytes.buffer).getUint16(address(destination, 1, 1), true)
  const errors: string[] = [], unexpectedRequests: string[] = []
  page.on('request', req => {
    const url = new URL(req.url())
    if (/^https?:$/.test(url.protocol) && (url.origin !== new URL(baseURL!).origin || req.method() !== 'GET')) {
      unexpectedRequests.push(req.method() + ' ' + url.origin + url.pathname)
    }
  })
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/pages/tunerbro/')
  // Give untouched footer bytes a recognizable value to catch any export-time rewrites.
  sample.bytes.set([0x53,0xb1,0x2a,0x7e],0x1efef8)
  await openFile(page, 'synthetic-yamaha.bin', sample.bytes)
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await page.getByLabel('Load definition files').setInputFiles({
    name: 'synthetic.xdf', mimeType: 'text/xml', buffer: Buffer.from(writeXdf(sample.pack)),
  })
  await page.getByRole('button', { name: /Response surface/ }).click()
  await expect(page.getByRole('grid')).toHaveAttribute('aria-label', destination.name)
  // Edit the source mode. The final family copy must pick up both cells.
  await page.getByLabel('Mode', { exact: true }).selectOption('Mode 3')
  await cell(page, 0, 0).click()
  await page.getByLabel('Cell value').fill('73.4')
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await expect(cell(page, 0, 0)).toHaveText(edited)
  await page.getByRole('button', { name: 'Copy', exact: true }).click()
  await cell(page, 1, 1).click()
  await page.getByRole('button', { name: 'Paste', exact: true }).click()
  await expect(cell(page, 1, 1)).toHaveText(edited)

  // Exercise TSV paste through the grid's native paste event too.
  await cell(page, 0, 2).click()
  await page.getByRole('grid').evaluate(grid => {
    const data = new DataTransfer()
    data.setData('text/plain', '41.7\t62.8\n50.1\t53.9')
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: data })
    grid.dispatchEvent(event)
  })
  await expect(cell(page, 1, 3)).toHaveText(display(source, rawValue(source, 53.9)))
  const grid = page.getByRole('grid')
  const expected = new Uint8Array(sample.bytes)
  const view = new DataView(expected.buffer)
  for (const [r, c, physical] of [[0,0,73.4],[1,1,73.4],[0,2,41.7],[0,3,62.8],[1,2,50.1],[1,3,53.9]]) {
    view.setUint16(address(source,r,c), rawValue(source,physical), true)
  }

  await page.getByRole('button', { name: 'Copy across family' }).click()
  const dialog = page.getByRole('dialog', { name: 'Copy across family' })
  await dialog.getByRole('combobox', { name: 'From', exact: true }).selectOption('Mode 3')
  await dialog.getByRole('combobox', { name: 'To', exact: true }).selectOption('Mode 1')
  await expect(dialog.getByRole('listitem')).toHaveCount(7)
  await dialog.getByRole('button', { name: 'Apply family copy' }).click()
  await page.getByLabel('Mode', { exact: true }).selectOption('Mode 1')
  await expect(cell(page, 1, 1)).toHaveText(edited)
  await page.getByRole('button', { name: /Undo/ }).click()
  await expect(cell(page, 1, 1)).toHaveText(display(destination, original))
  await page.getByRole('button', { name: /Redo/ }).click()
  await expect(cell(page, 1, 1)).toHaveText(edited)
  await expect(grid).toHaveAttribute('aria-label', destination.name)

  // Independently copy each paired table in the expected buffer.
  for (let gear = 0; gear < 7; gear++) {
    const src = member(3, gear)
    const dst = member(1, gear)
    for (let row = 0; row < src.y.count; row++) for (let col = 0; col < src.x.count; col++) {
      view.setUint16(address(dst,row,col), view.getUint16(address(src,row,col),true),true)
    }
  }
  await page.getByRole('button', { name: 'Save image', exact: true }).click()
  const save = page.getByRole('dialog', { name: 'Review image export' })
  const downloading = page.waitForEvent('download')
  await save.getByRole('button', { name: 'Download BIN', exact: true }).click()
  const file = await downloading
  expect(file.suggestedFilename()).toBe('synthetic-yamaha-edited.bin')
  const actual = await readFile((await file.path())!)
  expect(actual.length).toBe(sample.bytes.length)
  expect(Buffer.compare(actual, expected)).toBe(0)
  expect(errors).toEqual([])
  expect(unexpectedRequests).toEqual([])
})

test('downloads the same bytes from an unknown platform through the standard image export', async ({ page }) => {
  await page.goto('/')
  const original = Buffer.alloc(65536, 0xad)
  const prompts: string[] = []
  page.on('dialog', async prompt => { prompts.push(prompt.message()); await prompt.dismiss() })
  await openFile(page, 'synthetic-unknown.bin', original)
  await page.getByRole('button', { name: 'Save image', exact: true }).click()
  const download = page.getByRole('dialog').getByRole('button', { name: 'Download BIN', exact:true })
  const downloading = page.waitForEvent('download')
  await download.click()
  const saved = await downloading
  expect(Buffer.compare(await readFile((await saved.path())!), original)).toBe(0)
  expect(prompts).toEqual([])
})

test('keeps the subpath app available offline and opens the synthetic demo after reload', async ({ page, context }) => {
  // Simulate a previous version that cached a definition during installation.
  await page.goto('/examples/plain-host/')
  await page.evaluate(async () => {
    const scope = new URL('/pages/tunerbro/', location.href)
    const old = await caches.open('tunerbro:' + scope.href + ':previous-release')
    await old.put(new URL('embed/packs/tenere.xdf', scope), new Response('old pack'))
  })
  await page.goto('/pages/tunerbro/')
  await expect(page.getByRole('button', { name: 'Open demo' })).toBeVisible()
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    if (!registration.scope.endsWith('/pages/tunerbro/')) throw new Error('Unexpected service worker scope')
    if (!navigator.serviceWorker.controller) {
      await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true }))
    }
  })
  const cacheState = await page.evaluate(async () => {
    const prefix = 'tunerbro:' + (await navigator.serviceWorker.ready).scope + ':'
    const names = (await caches.keys()).filter(name => name.startsWith(prefix))
    const files = (await Promise.all(names.map(async name => (await caches.open(name)).keys()))).flat()
    return {names, vehicles: files.map(file => file.url).filter(url => /\/packs\/|\.(?:xdf|a2l|bin)$/i.test(url))}
  })
  expect(cacheState.names).toHaveLength(1)
  expect(cacheState.names[0]).not.toContain('previous-release')
  expect(cacheState.vehicles).toEqual([])
  await context.setOffline(true)
  await page.getByRole('link', {name:'Integration guide'}).click()
  await expect(page.getByRole('heading', {name:'Mount API'})).toBeVisible()
  await page.goto('/pages/tunerbro/examples/plain-host/')
  await expect(page.getByText('Example write queue')).toBeVisible()
  await page.goto('/pages/tunerbro/')
  await page.reload()
  await page.getByRole('button', { name: 'Open demo' }).click()
  const first = demo().pack.items[0]
  const grid = page.getByRole('grid', { name:first.name })
  await expect(page.getByRole('heading', { name:'Torque maps' })).toBeVisible()
  await expect(grid).toHaveAttribute('aria-rowcount', String(first.y.count + 1))
  await expect(grid).toHaveAttribute('aria-colcount', String(first.x.count + 1))
})

test('navigates between hex and map views and keeps the mobile editor within the viewport', async ({ page }) => {
  const first = demo().pack.items[0]
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Open demo' }).click()
  await expect(page.getByRole('grid')).toBeVisible()
  const saveButton = page.getByRole('button',{name:'Save image',exact:true})
  await saveButton.hover()
  const contrast = await saveButton.evaluate(button => {
    const ctx = document.createElement('canvas').getContext('2d')!
    const css = getComputedStyle(button)
    const brightness = Number(css.filter.match(/brightness\(([^)]+)\)/)?.[1] ?? 1)
    function light(color: string) {
      ctx.fillStyle = color
      ctx.fillRect(0,0,1,1)
      const [r,g,b] = Array.from(ctx.getImageData(0,0,1,1).data).map(raw => {
        const v = Math.min(1,raw * brightness / 255)
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      return r! * .2126 + g! * .7152 + b! * .0722
    }
    const a = light(css.color), b = light(css.backgroundColor)
    return (Math.max(a,b) + .05) / (Math.min(a,b) + .05)
  })
  expect(contrast).toBeGreaterThanOrEqual(4.5)
  const width = await page.evaluate(() => ({ actual: document.documentElement.scrollWidth, viewport: innerWidth }))
  expect(width.actual).toBeLessThanOrEqual(width.viewport + 1)
  await page.getByRole('button', { name: /Browse maps/ }).click()
  await page.getByRole('searchbox', { name: 'Find a map' }).fill('Ignition')
  await page.getByRole('button', { name: 'Ignition advance' }).click()
  await expect(page.getByRole('grid')).toHaveAttribute('aria-label', 'Ignition advance')
  await page.getByRole('tab', { name: 'Hex' }).click()
  await page.getByLabel('Go to file offset').fill('0x' + address(first,0,1).toString(16))
  await page.getByRole('button', { name: 'Go', exact: true }).click()
  await page.getByRole('button', { name: 'Open map' }).click()
  await expect(page.getByRole('grid')).toHaveAttribute('aria-label', first.name)
})

test('expands the live 17×17 torque demo without a file picker', async ({ page }) => {
  let fileChoosers = 0
  page.on('filechooser', () => { fileChoosers++ })
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable:true, value:() => {
        document.documentElement.dataset.pickerRequested = 'true'
        throw Error('Demo unexpectedly requested the OS file picker')
      },
    })
  })
  await page.goto('/')
  await expect(page.locator('.live-editor .cells td.edited')).toHaveCount(12)
  const open = page.getByRole('button', { name:'Open demo', exact:true })
  await expect(open).toHaveCount(1)
  await open.click()
  const grid = page.getByRole('grid', { name:'Torque map 2nd A (lock-up engaged)', exact:true })
  await expect(page.getByRole('heading', { name:'studio-demo.bin', exact:true })).toBeVisible()
  await expect(page.getByRole('heading', { name:'Torque maps', exact:true })).toBeVisible()
  // The extra ARIA row and column hold the two axes.
  await expect(grid).toHaveAttribute('aria-rowcount','18')
  await expect(grid).toHaveAttribute('aria-colcount','18')
  await expect(grid.getByRole('gridcell')).toHaveCount(289)
  await page.getByRole('button', { name:'Save image', exact:true }).click()
  const save = page.getByRole('dialog', { name:'Review image export' })
  await expect(save.getByRole('button', { name:'Download BIN', exact:true })).toBeEnabled()
  expect(fileChoosers).toBe(0)
  expect(await page.locator('html').getAttribute('data-picker-requested')).toBeNull()
})
