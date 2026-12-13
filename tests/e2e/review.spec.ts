// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'

test('edits scalar constants inline and reviews changes across maps and constants', async ({ page }) => {
  await page.goto('/pages/tunerbro/')
  await expect(page.getByRole('link', { name: 'GitHub', exact: true })).toHaveAttribute('href', 'https://github.com/bachajon/tunerbro')
  await page.getByRole('button', { name: 'Start from stock', exact: true }).click()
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
  await page.getByRole('tab', { name: 'Maps', exact: true }).click()
  await page.getByRole('button', { name: 'Expand map plot' }).click()
  await page.getByRole('tab', { name: /^Diffs/ }).click()
  const rows = page.locator('.tb-cell-changes tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'Torque map 2nd A (lock-up engaged)' })).toHaveCount(1)
  await page.getByRole('searchbox', { name: 'Filter diffs by map' }).fill('idle')
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('+60 rpm')
  await rows.getByRole('button', { name: 'Value' }).click()
  await expect(page.getByRole('grid', { name: 'Idle speed' })).toBeVisible()
  await expect(page.getByRole('gridcell', { selected: true })).toHaveText('1310')
})

for (const width of [1440, 390]) {
  test('expands the corner plot over the table and restores edits at ' + width + 'px', async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
    await page.goto('/pages/tunerbro/')
    await page.getByRole('button', { name: 'Open demo', exact: true }).click()
    const stage = page.locator('.map-stage')
    const panel = stage.getByRole('region', { name: 'Map plot' })
    const grid = page.getByRole('grid')
    const selected = grid.locator('td[data-r="2"][data-c="3"]')
    await selected.click()
    await page.getByLabel('Cell value').fill('61')
    const scroll = stage.locator('.grid-scroll')
    const position = await scroll.evaluate(el => {
      el.scrollTo(100, 120)
      return [el.scrollLeft, el.scrollTop]
    })
    const relativeBox = () => stage.evaluate(el => {
      const panel = el.querySelector('.plot')!.getBoundingClientRect()
      const stage = el.getBoundingClientRect()
      return [panel.left - stage.left, panel.top - stage.top, stage.right - panel.right,
        stage.bottom - panel.bottom].map(Math.round)
    })
    const preview = await relativeBox()
    expect(preview[0]).toBeGreaterThan(80)
    expect(preview[1]).toBeGreaterThan(80)
    expect(preview[2]).toBeGreaterThan(0)
    expect(preview[3]).toBeGreaterThan(0)
    const expand = panel.getByRole('button', { name: 'Expand map plot' })
    await expand.click()
    const back = panel.getByRole('button', { name: 'Back to table' })
    await expect(back).toHaveAttribute('aria-expanded', 'true')
    await expect.poll(relativeBox).toEqual([0,0,0,0])
    await expect(grid).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true)
    await expect(page.getByLabel('Map', { exact: true })).toBeEnabled()
    const canvas = panel.locator('canvas')
    await canvas.scrollIntoViewIfNeeded()
    const box = (await canvas.boundingBox())!
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await page.mouse.move(center.x, center.y)
    await page.mouse.down()
    await page.mouse.move(center.x + 45, center.y + 10)
    await page.mouse.up()
    await panel.getByLabel('Plot type').selectOption('curves')
    if (width === 390) await page.keyboard.press('Escape')
    else await back.click()
    await expect(expand).toBeFocused()
    await expect.poll(relativeBox).toEqual(preview)
    await expect(panel.getByLabel('Plot type')).toHaveValue('curves')
    await expect(selected).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByLabel('Cell value')).toHaveValue('61')
    expect(await scroll.evaluate(el => [el.scrollLeft, el.scrollTop])).toEqual(position)

    await panel.getByRole('button', { name: 'Minimize plot preview' }).click()
    await expect(canvas).toBeHidden()
    await expand.click()
    await expect(canvas).toBeVisible()
    await page.getByLabel('Gear', { exact: true }).selectOption('3rd')
    await back.click()
    await expect(canvas).toBeHidden()
    await expect(page.getByRole('grid')).toHaveAttribute('aria-label', /Torque map 3rd A/)
    await panel.getByRole('button', { name: 'Show plot preview' }).click()
    await expect(canvas).toBeVisible()
  })
}

test('keeps the surface and floor centered between the canvas labels as the view changes', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/pages/tunerbro/')
  await page.getByRole('button', { name: 'Open demo', exact: true }).click()
  const plot = page.getByRole('region', { name: 'Map plot' })
  const canvas = plot.locator('canvas')
  // Measure the rendered geometry separately from the text drawn on the same canvas.
  await canvas.evaluate(el => el.style.setProperty('--muted', 'transparent'))
  await page.getByRole('button', { name: /^Ignition advance/ }).click()
  async function checkFrame() {
    await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => {
      const { width, height } = el
      const pixels = el.getContext('2d')!.getImageData(0, 0, width, height).data
      let first = height, last = -1
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (pixels[(y * width + x) * 4 + 3] > 64) {
            first = Math.min(first, y)
            last = y
            break
          }
      const ratio = el.clientHeight / height
      const top = first * ratio - 18
      const bottom = (height - 1 - last) * ratio - (el.clientWidth >= 300 ? 20 : 0)
      return last >= first && Math.min(top, bottom) >= 2 && Math.abs(top - bottom) <= 2
    })).toBe(true)
  }
  await checkFrame()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + 15)
  await page.mouse.down()
  await page.mouse.move(box.x + 12, box.y + box.height - 8)
  await page.mouse.up()
  await checkFrame()
  await plot.getByRole('button', { name: 'Expand map plot' }).click()
  await checkFrame()
  await page.setViewportSize({ width: 390, height: 844 })
  await checkFrame()
})

test('keeps hover coordinates below the canvas without moving the plotted points', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/pages/tunerbro/')
  await page.getByRole('button', { name: 'Open demo', exact: true }).click()
  const plot = page.getByRole('region', { name: 'Map plot' })
  const canvas = plot.locator('canvas')
  const readout = plot.locator('.plot-readout')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 })
    for (const expanded of [false, true]) {
      if (expanded) await plot.getByRole('button', { name: 'Expand map plot' }).click()
      await plot.getByLabel('Plot type').hover()
      await canvas.scrollIntoViewIfNeeded()
      const before = (await canvas.boundingBox())!
      await canvas.hover()
      await expect(readout).toHaveText(/· X .+ · Y .+/)
      const graph = (await canvas.boundingBox())!
      const footer = (await readout.boundingBox())!
      const panel = (await plot.boundingBox())!
      expect(footer.y).toBeGreaterThanOrEqual(graph.y + graph.height - 1)
      expect(footer.y + footer.height).toBeLessThanOrEqual(panel.y + panel.height + 1)
      expect(graph).toEqual(before)
      if (expanded) await plot.getByRole('button', { name: 'Back to table' }).click()
    }
  }
})

test('positions the preview and minimized plot in all four corners of the table', async ({ page }) => {
  await page.goto('/pages/tunerbro/')
  await page.getByRole('button', { name: 'Open demo', exact: true }).click()
  const stage = page.locator('.map-stage')
  const plot = stage.getByRole('region', { name: 'Map plot' })
  const picker = plot.getByRole('combobox', { name: 'Plot corner' })
  const canvas = plot.locator('canvas')
  const expand = plot.getByRole('button', { name: 'Expand map plot' })
  const minimize = plot.getByRole('button', { name: 'Minimize plot preview' })
  const restore = plot.getByRole('button', { name: 'Show plot preview' })
  async function checkCorner(corner: string) {
    await expect(picker).toHaveValue(corner)
    await expect.poll(() => stage.evaluate((stage, corner) => {
      const frame = stage.getBoundingClientRect()
      const cells = stage.querySelector('.grid-scroll')!.getBoundingClientRect()
      const panel = stage.querySelector('.plot')!.getBoundingClientRect()
      const x = corner.endsWith('left') ? panel.left - frame.left : frame.right - panel.right
      const y = corner.startsWith('top') ? panel.top - cells.top : frame.bottom - panel.bottom
      return x >= 0 && x <= 12 && y >= 0 && y <= 12
    }, corner)).toBe(true)
  }
  await checkCorner('bottom-right')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 850 })
    for (const corner of ['top-right', 'bottom-left', 'top-left', 'bottom-right']) {
      await picker.selectOption(corner)
      await checkCorner(corner)
      await minimize.click()
      await expect(canvas).toBeHidden()
      await checkCorner(corner)
      await restore.click()
      await expect(canvas).toBeVisible()
    }
  }
  await expand.click()
  await picker.selectOption('top-left')
  await checkCorner('top-left')
  await expect(page.getByRole('grid')).toBeVisible()
  await expand.click()
  await minimize.click()
  await expect(canvas).toBeHidden()
  await checkCorner('top-left')
  await picker.selectOption('bottom-left')
  await checkCorner('bottom-left')
  await expect(canvas).toBeHidden()
  await restore.click()
  await expand.click()
  await plot.getByRole('button', { name: 'Back to table' }).click()
  await checkCorner('bottom-left')
  await page.getByRole('tab', { name: 'Constants' }).click()
  await page.getByRole('tab', { name: 'Maps', exact: true }).click()
  await checkCorner('bottom-left')
})

test('animates from the current plot bounds and honors reduced motion in an embed', async ({ page }) => {
  await page.goto('/examples/plain-host/')
  await page.getByRole('button', { name: 'Open demo', exact: true }).first().click()
  const panel = page.getByRole('region', { name: 'Map plot' }).first()
  const trigger = panel.getByRole('button', { name: 'Expand map plot' })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const motion = await trigger.evaluate(async (button: HTMLButtonElement) => {
    const panel = button.closest('section')!
    const width = () => panel.getBoundingClientRect().width
    const preview = width(), expanded = panel.parentElement!.getBoundingClientRect().width
    const frame = () => new Promise<void>(done => requestAnimationFrame(() => done()))
    button.click()
    await frame()
    const opening = panel.getAnimations()[0]
    opening.pause()
    const openDuration = Number(opening.effect!.getTiming().duration)
    opening.currentTime = openDuration / 2
    const halfway = width()
    button.click()
    await frame()
    const closing = panel.getAnimations()[0]
    const closeDuration = Number(closing.effect!.getTiming().duration)
    closing.pause()
    closing.currentTime = 0
    const reversed = width()
    closing.finish()
    await frame()
    return { preview, halfway, reversed, expanded, restored: width(), openDuration, closeDuration }
  })
  expect(motion.openDuration).toBe(520)
  expect(motion.closeDuration).toBe(260)
  expect(motion.halfway).toBeGreaterThan(motion.preview)
  expect(motion.halfway).toBeLessThan(motion.expanded)
  expect(Math.abs(motion.halfway - motion.reversed)).toBeLessThan(2)
  expect(Math.abs(motion.restored - motion.preview)).toBeLessThan(2)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await trigger.click()
  expect(await panel.evaluate(el => el.getAnimations().length)).toBe(0)
  await expect(page.getByRole('button', { name: 'Back to table' })).toBeEnabled()
})

test('keeps the calibration table flush with the map browser and workspace edges', async ({ page }) => {
  await page.goto('/pages/tunerbro/')
  await page.getByRole('button', { name: 'Open demo', exact: true }).click()
  for (const width of [1600, 1024, 768, 390]) {
    await page.setViewportSize({ width, height: 900 })
    const toolbar = (await page.getByRole('group', { name: 'Modify selected cells' }).boundingBox())!
    const grid = (await page.locator('.grid-scroll').boundingBox())!
    expect(toolbar.y + toolbar.height).toBeLessThanOrEqual(grid.y + 1)
    const pane = (await page.locator('.grid-pane').boundingBox())!
    const right = await page.evaluate(() => document.documentElement.clientWidth)
    expect(pane.x + pane.width).toBeCloseTo(right, 0)
    await expect(page.locator('.grid-pane')).toHaveCSS('border-top-left-radius', '0px')
    if (width > 760) {
      const browser = (await page.locator('.browser').boundingBox())!
      expect(browser.x).toBe(0)
      expect(browser.x + browser.width).toBeCloseTo(pane.x, 0)
      expect(Math.abs(browser.y + browser.height - pane.y - pane.height)).toBeLessThanOrEqual(1)
    } else {
      expect(pane.x).toBe(0)
    }
  }
})

test('keeps Constants, Hex and Diffs flush while insetting the hex jump controls', async ({ page }) => {
  await page.goto('/pages/tunerbro/')
  await page.getByRole('button', { name: 'Open demo', exact: true }).click()
  for (const width of [2560, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [tab, selector] of [['Constants', '.constants-pane'], ['Hex', '.tb-hex-scroll'], ['Diffs', '.tb-changes']] as const) {
      await page.getByRole('tab', { name: tab }).click()
      const panel = page.locator(selector)
      await expect(panel).toHaveCSS('border-top-left-radius', '0px')
      const box = (await panel.boundingBox())!
      expect(box.x).toBe(0)
      expect(box.width).toBeCloseTo(await page.evaluate(() => document.documentElement.clientWidth), 0)
      if (tab === 'Hex') {
        const offset = (await page.getByLabel('Go to file offset').boundingBox())!
        expect(offset.x).toBeGreaterThanOrEqual(10)
      }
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

test('switches to the original YotaFlash cell and plot colors without editing the image', async ({ page }) => {
  await page.goto('/pages/tunerbro/')
  await page.getByRole('button', { name: 'Start from stock', exact: true }).click()
  const grid = page.getByRole('grid')
  const first = grid.getByRole('gridcell', { name: '-35.3', exact: true }).first()
  const canvas = page.locator('.plot canvas')
  const pixels = () => canvas.evaluate(node => (node as HTMLCanvasElement).toDataURL())
  await expect(first).toHaveText('-35.3')
  const before = await first.evaluate(node => getComputedStyle(node).backgroundColor)
  const beforePlot = await pixels()

  const prefs = page.getByRole('button', { name: 'Theme and preferences' })
  await prefs.click()
  const palette = page.getByLabel('Heat palette')
  await expect(palette.locator('option:checked')).toHaveText('Flash spectrum')
  await palette.selectOption({ label: 'YotaFlash classic' })
  await page.keyboard.press('Escape')
  // These are the original translucent fills at the two ends of the scale.
  await expect(first).toHaveCSS('background-color', 'rgba(31, 78, 173, 0.55)')
  await expect(grid.getByRole('gridcell', { name: '349.9', exact: true }).first())
    .toHaveCSS('background-color', 'rgba(173, 31, 31, 0.55)')
  const text = await grid.evaluate(node => getComputedStyle(node).color)
  await expect(first).toHaveCSS('color', text)
  await expect.poll(pixels).not.toBe(beforePlot)
  await expect(page.getByRole('button', { name: /Undo/ })).toBeDisabled()

  await prefs.click()
  await palette.selectOption({ label: 'Flash spectrum' })
  await page.keyboard.press('Escape')
  await expect(first).toHaveCSS('background-color', before)
  await expect.poll(pixels).toBe(beforePlot)
})
