// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash } from 'node:crypto'
import { rawValue } from './expected'
import { demo } from '../../fixtures/demo'
import { expect, test } from '@playwright/test'

test('runs as a classic script beside the host stylesheet and isolates CSS in both directions', async ({ page }) => {
  await page.goto('/examples/plain-host/')
  await expect(page.getByRole('button', { name: 'Open demo', exact: true }).first()).toBeVisible()
  expect(await page.locator('link[rel="stylesheet"]').evaluateAll(links =>
    links.some(el => (el as HTMLLinkElement).href.includes('style.css')))).toBe(true)
  const api = await page.evaluate(() => {
    type Editor = {destroy: () => void}
    type Mount = (el: HTMLElement, opts: {theme: string}) => Editor
    const w = window as unknown as {Tunerbro: {mountTuneEditor: Mount}}
    const probe = document.createElement('button')
    probe.id = 'qa-host-button'
    const style = document.createElement('style')
    style.textContent = 'button {color:rgb(250, 5, 20) !important;border-radius:39px !important}'
    document.head.append(style);document.body.append(probe)
    const before = [getComputedStyle(probe).color,getComputedStyle(probe).borderRadius]
    const container = document.createElement('div')
    container.id = 'qa-isolation'
    document.body.append(container)
    const mounted = w.Tunerbro.mountTuneEditor(container, { theme: 'light' })
    const after = [getComputedStyle(probe).color,getComputedStyle(probe).borderRadius]
    return { isolated: before.join() === after.join(), color: after[0], canDestroy: typeof mounted.destroy === 'function' }
  })
  expect(api).toEqual({ isolated: true, color: 'rgb(250, 5, 20)', canDestroy: true })
  const editor = page.locator('#qa-isolation')
  const button = editor.getByRole('button', { name: 'Open demo' })
  await expect(button).toBeVisible()
  await expect(button).not.toHaveCSS('color', 'rgb(250, 5, 20)')
  await expect(button).not.toHaveCSS('border-radius', '39px')
  await button.click()
  await expect(editor.getByRole('grid')).toHaveAttribute('aria-label', demo().pack.items[0].name)
})

test('passes an edited BIN through the example host action', async ({ page }) => {
  await page.goto('/examples/plain-host/')
  await page.getByRole('button', { name: 'Host action' }).click()
  await expect(page.locator('#activity')).toHaveText('Host action received')
  await page.getByRole('button', { name: 'Open demo' }).click()
  await expect(page.getByRole('grid')).toBeVisible()
  await page.getByRole('button', { name: 'Save image', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Review image export' })
  await dialog.getByRole('button', { name: 'Send to host' }).click()
  await dialog.getByRole('button', { name: 'Send edited BIN' }).click()
  await expect(dialog).toHaveCount(0)
  // The host displays both its own action and the editor's subsequent log event.
  await expect(page.locator('#activity')).toHaveText('Sent edited BIN')
})

test('exposes owned image buffers, change events, edits, and teardown to a classic-script host', async ({ page }) => {
  const sample = demo()
  const map = sample.pack.items[0]
  type Mount = typeof import('../../packages/editor/src/index').mountTuneEditor
  type TestHost = Window & {
    Tunerbro: { mountTuneEditor: Mount }
    testEditor: ReturnType<Mount>
    testEvents: unknown[]
  }
  await page.goto('/examples/plain-host/')
  const independent = await page.evaluate(async ({ encoded, pack }) => {
    const container = document.createElement('div')
    container.id = 'api-host'
    document.body.append(container)
    const host = window as unknown as TestHost
    const editor = host.Tunerbro.mountTuneEditor(container, { persistence:'none' })
    host.testEditor = editor
    host.testEvents = []
    editor.on('change', e => host.testEvents.push(e))
    editor.on('dirty', dirty => host.testEvents.push(dirty))
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0))
    await editor.open('synthetic-host.bin', bytes)
    await editor.loadDefinition(new File([JSON.stringify(pack)], 'host.json'))
    const supplied = bytes[9]
    bytes[9] ^= 0xff
    const raw = await editor.getImage()
    const opened = raw[9]
    raw[9] ^= 0xff
    return opened === supplied && (await editor.getImage())[9] === supplied
  }, { encoded:Buffer.from(sample.bytes).toString('base64'), pack:sample.pack })
  expect(independent).toBe(true)
  const shell = page.locator('#api-host')
  await shell.getByLabel('Cell value').fill('63.5')
  await shell.getByRole('button',{name:'Set',exact:true}).click()
  const result = await page.evaluate(async () => {
    const host = window as unknown as TestHost
    const image = await host.testEditor.getImage()
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(image)))
    host.testEditor.destroy()
    return { digest:Array.from(hash,b => b.toString(16).padStart(2,'0')).join(''), events:host.testEvents }
  })
  const expected = new Uint8Array(sample.bytes)
  new DataView(expected.buffer).setUint16(map.data.offset,rawValue(map,63.5),true)
  expect(result.digest).toBe(createHash('sha256').update(expected).digest('hex'))
  expect(result.events).toEqual([
    { type:'open',name:'synthetic-host.bin' }, false, { type:'definition' },
    { type:'edit',label:'Set value',bytes:expect.any(Number) }, true,
  ])
  await expect(shell.locator(':scope > *')).toHaveCount(0)
})
