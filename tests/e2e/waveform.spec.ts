// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'
import { pathToFileURL } from 'node:url'

test('waveform follows the selected map and keeps its zoom when opening the workspace', async ({
  page,
}) => {
  await page.goto('/pages/tunerbro/')
  await page.getByRole('tab', { name: 'Hex + waveform' }).click()
  const panel = page.getByRole('region', { name: 'Waveform inspector' })
  const wave = panel.getByRole('slider', { name: 'Image waveform' })
  const mini = panel.getByRole('slider', { name: 'Pan waveform' })
  const grid = page.getByRole('grid', { name: 'Image bytes' })
  const selected = grid.locator('[aria-selected="true"]')
  await expect(panel).toContainText('289 samples')
  await expect(panel).toContainText('Current 11699')
  await expect(panel).toContainText('Reference11635')
  await expect(panel).toContainText('Δ +64')
  await expect(selected).toHaveAttribute('data-byte', String(0x200da))
  await wave.press('ArrowRight')
  await expect(selected).toHaveAttribute('data-byte', String(0x200dc))
  await panel.getByRole('button', { name: 'Zoom in' }).click()
  await expect(panel).toContainText('145 samples')
  await mini.press('End')
  await expect(mini).toHaveAttribute('aria-valuetext', /0x1EFFFF$/)
  await panel.getByRole('button', { name: 'Center selection' }).click()
  await expect(panel.getByRole('button', { name: 'Center selection' })).toHaveCount(0)
  await panel.getByLabel('Show reference').uncheck()
  await expect(panel).not.toContainText('Δ')
  await page.getByRole('button', { name: 'Open demo' }).click()
  await expect(page.getByRole('tab', { name: 'Hex + waveform', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await expect(panel).toContainText('145 samples')
  await expect(panel.getByLabel('Show reference')).not.toBeChecked()
  await expect(selected).toHaveAttribute('data-byte', String(0x200dc))
  expect(await grid.getByRole('gridcell').count()).toBeLessThan(500)
  await panel.getByRole('button', { name: 'Fit file' }).click()
  await expect(panel.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
  await panel.getByRole('button', { name: 'Fit map' }).click()
  await expect(panel).toContainText('289 samples')
  await wave.press('End')
  await expect(selected).toHaveAttribute('data-byte', String(0x20240))
  await page.getByRole('button', { name: 'Open map' }).click()
  await expect(page.getByRole('gridcell', { selected: true })).toHaveAttribute('data-r', '16')
  await expect(page.getByRole('gridcell', { selected: true })).toHaveAttribute('data-c', '16')
})

test('mobile sample picking, panning and paired rows stay aligned without horizontal clipping', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('tab', { name: 'Hex + waveform' }).click()
  const wave = page.getByLabel('Image waveform')
  const grid = page.getByRole('grid', { name: 'Image bytes' })
  const selected = grid.locator('[aria-selected=true]')
  await expect(selected).toBeVisible()
  await expect(grid).toHaveAttribute('data-stacked', 'true')
  expect(await grid.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await wave.scrollIntoViewIfNeeded()
  const rect = (await wave.boundingBox())!
  const x = rect.x + rect.width * 0.72,
    y = rect.y + rect.height / 2
  await page.mouse.move(x, y)
  const label = page.locator('.wave-offset')
  await expect(label).toContainText('Preview')
  const offset = Number(await label.locator('b').innerText())
  await expect(selected).toHaveAttribute('data-byte', String(0x200da))
  await page.mouse.click(x, y)
  await expect(selected).toHaveAttribute('data-byte', String(offset))
  await expect(grid.locator('[data-picked]')).toHaveAttribute('data-byte', String(offset))
  const mini = page.getByLabel('Pan waveform')
  const start = await mini.getAttribute('aria-valuenow')
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 85, y, { steps: 5 })
  await page.mouse.up()
  await expect(mini).not.toHaveAttribute('aria-valuenow', start!)
  await expect(selected).toHaveAttribute('data-byte', String(offset))
  await page.getByLabel('Sample width').selectOption('1')
  await expect(page.getByLabel('Byte order')).toBeDisabled()
  await expect(page.locator('.wave-current b')).toHaveText(
    String(parseInt(await selected.innerText(), 16)),
  )
  await page.setViewportSize({ width: 1280, height: 920 })
  await expect(grid).not.toHaveAttribute('data-stacked', 'true')
  await expect(selected).toHaveAttribute('data-byte', String(offset))
})

test('a discovered table opens directly at its fitted waveform without installing it', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Discover' }).click()
  await page.getByRole('button', { name: 'View waveform · 0x030048' }).click()
  const panel = page.getByRole('region', { name: 'Waveform inspector' })
  await expect(panel).toContainText('289 samples')
  await expect(panel).toContainText('Current 400')
  await expect(panel).toContainText('0x030048 – 0x030289')
  await expect(page.getByRole('button', { name: 'Open map' })).toHaveCount(0)
  await page.getByLabel('Byte order').selectOption('be')
  await expect(panel).toContainText('Current 36865')
  await page.getByLabel('Signed', { exact: true }).check()
  await expect(panel).toContainText('Current -28671')
  await page.getByRole('tab', { name: 'Table' }).click()
  await expect(page.getByRole('grid')).toHaveAccessibleName(/Torque map 2nd/)
  await expect(page.locator('.demo-count')).toContainText('12 changed cells')
})

function waveformFiles() {
  const buffer = Buffer.alloc(4096)
  for (let i = 0; i < 900; i++) buffer.writeInt16BE(i - 450, 256 + i * 2)
  const xml = `<XDFFORMAT><XDFTABLE><title>Sample surface</title>
    <XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0x100" mmedtypeflags="1"
      mmedelementsizebits="16" mmedrowcount="30" mmedcolcount="30"/></XDFAXIS>
    </XDFTABLE></XDFFORMAT>`
  return {
    image: { name: 'sample.bin', mimeType: 'application/octet-stream', buffer },
    definition: { name: 'surface.xdf', mimeType: 'text/xml', buffer: Buffer.from(xml) },
  }
}

test('the standalone HTML opens local files and draws the waveform without a server', async ({
  page,
  context,
}) => {
  const { image, definition } = waveformFiles()
  await context.setOffline(true)
  await page.goto(pathToFileURL('packages/editor/dist/TunerBro.html').href)
  await page.getByLabel('Open calibration image').setInputFiles([image, definition])
  await page.getByRole('button', { name: 'Open map waveform' }).click()
  const panel = page.getByRole('region', { name: 'Waveform inspector' })
  await expect(panel).toContainText('Current -450')
  // The minimap is rendered from the worker's whole-file trace.
  await expect
    .poll(() =>
      panel.getByLabel('Pan waveform').evaluate((el: HTMLCanvasElement) => {
        const ctx = el.getContext('2d')!
        return ctx.getImageData(0, 0, el.width, el.height).data.some((v) => v !== 0)
      }),
    )
    .toBe(true)
})

test('opening a BIN shows a whole-file waveform and loading an XDF refits the active inspector', async ({
  page,
}) => {
  const { image, definition } = waveformFiles()
  await page.goto('/')
  await page.getByLabel('Open calibration image').setInputFiles(image)
  const panel = page.getByRole('region', { name: 'Waveform inspector' })
  const wave = panel.getByLabel('Image waveform')
  await expect(panel).toContainText('2,048 samples')
  await expect(wave).toBeInViewport()
  await panel.getByLabel('Sample width').selectOption('1')
  await panel.getByRole('button', { name: 'Zoom in' }).click()
  await wave.press('ArrowRight')
  await page.getByRole('button', { name: 'Inspect in Hex' }).click()
  await expect(page.getByLabel('Inspector layout')).toHaveValue('bottom')
  await expect(panel).toContainText('2,048 samples')
  await expect(panel).toContainText('Selected 0x000001')
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await page.getByLabel('Load definition files').setInputFiles(definition)
  await expect(panel).toContainText('900 samples')
  await expect(panel).toContainText('0x000100 – 0x000807')
  await expect(panel.getByLabel('Sample width')).toHaveValue('2')
  await expect(panel.getByLabel('Byte order')).toHaveValue('be')
  await expect(panel.getByLabel('Signed', { exact: true })).toBeChecked()
  await expect(panel).toContainText('Current -450')
  await expect(page.locator('[data-byte="256"]')).toHaveAttribute('aria-selected', 'true')
})

test('picking a BIN and XDF together shows the waveform above the table and links the current cell', async ({
  page,
}) => {
  const { image, definition } = waveformFiles()
  await page.goto('/pages/tunerbro/')
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open BIN with definition' }).click()
  await (await chooser).setFiles([definition, image])
  const preview = page.getByRole('button', { name: 'Open map waveform' })
  await expect(preview).toContainText('900 samples')
  const canvas = preview.locator('canvas')
  const pixels = () => canvas.evaluate((el: HTMLCanvasElement) => el.toDataURL())
  await expect(canvas).toBeInViewport()
  const before = await pixels()
  const cell = page.locator('td[data-r="4"][data-c="5"]')
  await cell.click()
  await expect.poll(pixels).not.toEqual(before)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(canvas).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await preview.click()
  const panel = page.getByRole('region', { name: 'Waveform inspector' })
  await expect(panel).toContainText('900 samples')
  await expect(panel).toContainText('Selected 0x0001FA')
  await expect(panel).toContainText('Current -325')
  await expect(page.getByRole('tab', { name: 'Hex + waveform' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.getByLabel('Inspector layout').selectOption('standard')
  await expect(panel).toHaveCount(0)
  await page.getByRole('button', { name: 'Waveform', exact: true }).click()
  await expect(page.getByLabel('Inspector layout')).toHaveValue('bottom')
  await expect(panel).toContainText('Current -325')
  await page.getByLabel('Inspector layout').selectOption('standard')
  await expect(panel).toHaveCount(0)
  await page.getByRole('button', { name: 'Open map', exact: true }).click()
  await expect(cell).toHaveAttribute('aria-selected', 'true')
  await preview.click()
  await expect(panel).toContainText('Current -325')
})
