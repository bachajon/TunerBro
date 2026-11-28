// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from '@playwright/test'
import { demo } from '../../fixtures/demo'

test('double-clicks the pointed cell to enter its value or toggle its flag', async ({ page }) => {
  const xdf = `<XDFFORMAT><XDFTABLE><title>Pair</title>
    <XDFAXIS id="z"><EMBEDDEDDATA mmedaddress="0" mmedcolcount="2"/></XDFAXIS>
    </XDFTABLE><XDFFLAG><title>Marker</title><EMBEDDEDDATA mmedaddress="2"/>
    <mask>4</mask></XDFFLAG></XDFFORMAT>`
  await page.goto('/')
  await page.getByLabel('Open calibration image').setInputFiles({
    name: 'bench.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([17, 29, 3]),
  })
  await expect(page.getByRole('heading', { name: 'bench.bin' })).toBeVisible()
  await page.getByLabel('Load definition files').setInputFiles({
    name: 'bench.xdf',
    mimeType: 'text/xml',
    buffer: Buffer.from(xdf),
  })
  const second = page.getByRole('gridcell').nth(1)
  await second.dblclick()
  const input = page.getByLabel('Cell value')
  await expect(input).toBeFocused()
  await expect(input).toHaveValue('29')
  await input.pressSequentially('43')
  await input.press('Enter')
  await expect(second).toHaveText('43')
  await page.locator('.map-list').getByTitle('Marker', { exact: true }).click()
  const flag = page.getByRole('gridcell')
  await expect(flag).toHaveText('Off')
  await flag.dblclick()
  await expect(flag).toHaveText('On')
  await page.getByRole('button', { name: /Undo/ }).click()
  await expect(flag).toHaveText('Off')
})

test('links flasher authors to the embed guide, example and bundled license', async ({
  page,
}) => {
  await page.goto('/pages/tunerbro/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Tune your ECU maps.')
  await expect(page.getByText(/A TunerPro alternative/)).toBeVisible()
  await expect(
    page.getByText(
      'Your flashing tool handles checksum correction and writes the BIN to the ECU.',
      { exact: false },
    ),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open BIN file' })).toBeVisible()
  const example = page.getByRole('link', { name: 'Try the JavaScript example' })
  await expect(example).toHaveAttribute('href', './examples/plain-host/index.html')
  await page.getByRole('link', { name: 'Integration guide' }).click()
  await expect(page.getByRole('heading', { name: 'Embedding the calibration editor' })).toBeVisible()
  await page.getByRole('link', { name: 'Classic-script example' }).click()
  await expect(page.getByText('Example write queue')).toBeVisible()
  await page.getByRole('button', { name: 'Open demo' }).click()
  await expect(page.getByRole('grid')).toBeVisible()
  await page.goto('/pages/tunerbro/')
  await page.getByRole('link', { name: 'AGPL-3.0-or-later' }).click()
  await expect(page).toHaveURL(/\/pages\/tunerbro\/embed\/LICENSE\.txt$/)
  await expect(page.locator('body')).toContainText('GNU AFFERO GENERAL PUBLIC LICENSE')
})

test('maps an ECU address in a plain BIN automatically and honors an explicit displacement', async ({
  page,
}) => {
  const sample = demo(),
    memory = 0x10020
  sample.bytes[32] = 73
  sample.bytes[memory] = 118
  const a2l =
    '/begin PROJECT P "" /begin MODULE M "" /begin RECORD_LAYOUT L FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT /begin CHARACTERISTIC marker "Marker" VALUE 0x10020 L 0 NO_COMPU_METHOD 0 255 /end CHARACTERISTIC /end MODULE /end PROJECT'
  const definition = { name: 'test.a2l', mimeType: 'text/plain', buffer: Buffer.from(a2l) }
  await page.goto('/')
  await page.getByLabel('Open calibration image').setInputFiles({
    name: 'plain.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(sample.bytes),
  })
  await expect(page.getByRole('heading', { name: 'plain.bin' })).toBeVisible()
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Load XDF, A2L or JSON' }).click()
  await (await picker).setFiles(definition)
  const cell = page.getByRole('gridcell').first()
  await expect(cell).toHaveText('73')
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await page.getByLabel('Definition-to-file offset').fill('0')
  await page.getByLabel('Load definition files').setInputFiles(definition)
  await expect(cell).toHaveText('118')
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await page.getByLabel('Definition-to-file offset').fill('-0x10000')
  const manualPicker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Load XDF, A2L or JSON' }).click()
  await (await manualPicker).setFiles(definition)
  await expect(cell).toHaveText('73')
})

test('keeps dense rows aligned and edits the last cell of a wide, tall table', async ({ page }) => {
  const count = 1400,
    rows = 125,
    bytes = Buffer.alloc(count * rows),
    a = { bits: 8, offset: 0, stride: 0, count: 1, labels: [0] }
  const pack = {
    version: 1,
    name: 'Wide map',
    items: [
      {
        id: 'wide',
        name: 'Wide map',
        kind: 'table',
        origin: 'user',
        address: 0,
        x: { ...a, count, labels: Array.from({ length: count }, (_, n) => n) },
        y: { ...a, count: rows, labels: Array.from({ length: rows }, (_, n) => n) },
        data: { bits: 8, offset: 0, colStride: 1, rowStride: count },
      },
    ],
  }
  bytes[bytes.length - 1] = 53
  await page.goto('/')
  await page
    .getByLabel('Open calibration image')
    .setInputFiles({ name: 'wide.bin', mimeType: 'application/octet-stream', buffer: bytes })
  await expect(page.getByRole('heading', { name: 'wide.bin' })).toBeVisible()
  await page.getByLabel('Load definition files').setInputFiles({
    name: 'wide.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(pack)),
  })
  const table = page.getByRole('grid', { name: 'Wide map' })
  await expect(table).toBeVisible()
  const first = table.getByRole('gridcell').first()
  await expect(first).toHaveCSS('height', '26px')
  await expect(first).toHaveCSS('font-size', '12px')
  await expect(first).toHaveCSS('text-align', 'right')
  await page.getByLabel('Plot corner').selectOption('top-left')
  await table.evaluate((el) => {
    const scroll = el.parentElement!
    scroll.scrollLeft = scroll.scrollWidth
    scroll.scrollTop = scroll.scrollHeight
  })
  const last = table.locator('td[data-r="124"][data-c="1399"]')
  await expect(last).toHaveText('53')
  await last.click()
  await page.getByLabel('Cell value').fill('81')
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await expect(last).toHaveText('81')
})

test('reads a virtual parameter from current edited bytes', async ({ page }) => {
  const data = Buffer.from([3, 7, 15])
  const content = `ASAP2_VERSION 1 71
  /begin PROJECT P "" /begin MODULE M ""
  /begin RECORD_LAYOUT L FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT
  /begin CHARACTERISTIC A "First" VALUE 0 L 0 NO_COMPU_METHOD 0 255 /end CHARACTERISTIC
  /begin CHARACTERISTIC B "Second" VALUE 1 L 0 NO_COMPU_METHOD 0 255 /end CHARACTERISTIC
  /begin CHARACTERISTIC Total "Sum of readings" VALUE 0 L 0 NO_COMPU_METHOD 0 510
  /begin VIRTUAL_CHARACTERISTIC "X1+X2" A B /end VIRTUAL_CHARACTERISTIC /end CHARACTERISTIC
  /end MODULE /end PROJECT`
  await page.goto('/')
  await page
    .getByLabel('Open calibration image')
    .setInputFiles({ name: 'readings.bin', mimeType: 'application/octet-stream', buffer: data })
  await expect(page.getByRole('heading', { name: 'readings.bin' })).toBeVisible()
  await page
    .getByLabel('Load definition files')
    .setInputFiles({ name: 'readings.a2l', mimeType: 'text/plain', buffer: Buffer.from(content) })
  await expect(page.getByRole('gridcell').first()).toHaveText('3')
  await page.getByLabel('Cell value').fill('5')
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await page.getByRole('button', { name: 'Definitions', exact: true }).click()
  await expect(page.getByLabel('Calculated value')).toHaveText('12')
})
