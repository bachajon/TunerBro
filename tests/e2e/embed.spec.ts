// SPDX-License-Identifier: AGPL-3.0-or-later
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
  await expect(page.locator('#staged-image')).toHaveText('Waiting for an edited BIN')
  await page.getByRole('button', { name: 'Open demo' }).click()
  await expect(page.getByRole('grid')).toBeVisible()
  await page.getByLabel('Cell value').fill('45')
  await page.getByRole('button', { name: 'Set', exact: true }).click()
  await page.getByRole('button', { name: 'Save image', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Review image export' })
  await dialog.getByRole('button', { name: 'Send to Write' }).click()
  await dialog.getByRole('button', { name: 'Send edited BIN' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('#staged-image')).toHaveText(/studio-demo\.bin · \d+ bytes · [1-9]\d* changed/)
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

test('uses host definitions and undoable patches, and passes distinct original and edited bytes to a save action', async ({page}) => {
  type Handle = ReturnType<typeof import('../../packages/editor/src/index').mountTuneEditor>
  type Host = Window & {Tunerbro: typeof import('../../packages/editor/src/index'), handle: Handle, audit: string}
  await page.goto('/examples/plain-host/')
  await page.evaluate(async () => {
    const w = window as unknown as Host
    const image = new Uint8Array(0x1f0000)
    const view = new DataView(image.buffer)
    view.setUint32(0x1efef0, 0x10000, true)
    view.setUint32(0x1efef4, 0x1ffef7, true)
    const holder = document.createElement('div')
    holder.id = 'host-extensions'
    document.body.append(holder)
    w.handle = w.Tunerbro.mountTuneEditor(holder, {
      hostName: 'Bench', accent: 'toyota', persistence: 'none',
      async resolveDefinition({bytes}) {
        bytes[0] = 255
        const xdf = '<XDFFORMAT><XDFCONSTANT><title>Bench scalar</title><EMBEDDEDDATA mmedaddress="0" mmedelementsize="1"/></XDFCONSTANT></XDFFORMAT>'
        return {file:new File([xdf],'bench.xdf')}
      },
      async listPatches({bytes}) {
        return [{id:'step',name:'Bench patch',state: String(bytes[0]), apply:async () => [{offset:0,bytes:Uint8Array.of(7)}]}]
      },
      actions:[{id:'capture',label:'Host save',confirmLabel:'Save to bench',run({original,bytes}){
        w.audit = [original[0], bytes[0]].join(',')
        bytes[0] = 42
      }}],
    })
    await w.handle.open('bench.bin',image)
  })
  const host=page.locator('#host-extensions')
  await expect(host.getByRole('link',{ name:'powered by tunerbro' })).toBeVisible()
  const cell=host.getByRole('gridcell').first()
  await expect(cell).toHaveText('0')
  await host.getByRole('button',{name:'Definitions',exact:true}).click()
  await host.getByLabel('Load definition files').setInputFiles({
    name:'custom.xdf',mimeType:'application/xml',
    buffer:Buffer.from('<XDFFORMAT><XDFCONSTANT><title>Custom</title><EMBEDDEDDATA mmedaddress="2" mmedelementsize="1"/></XDFCONSTANT></XDFFORMAT>'),
  })
  await expect(host.getByRole('grid',{name:'Custom'})).toBeVisible()
  await host.getByRole('button',{name:'Definitions',exact:true}).click()
  await host.getByRole('button',{name:'Restore host definition',exact:true}).click()
  await expect(host.getByRole('grid',{name:'Bench scalar'})).toHaveCount(1)
  await host.getByRole('button',{name:'Calibration patches',exact:true}).click()
  await host.getByRole('button',{name:'Apply',exact:true}).click()
  await expect(host.locator('section small').last()).toHaveText('7')
  await page.keyboard.press('Escape')
  await expect(cell).toHaveText('7')
  await host.getByRole('button',{name:/Undo/}).first().click()
  await expect(cell).toHaveText('0')
  await host.getByRole('button',{name:/Redo/}).first().click()
  await host.getByRole('button',{name:'Save image',exact:true}).click()
  await host.getByRole('button',{name:'Host save',exact:true}).click()
  await host.getByRole('button',{name:'Save to bench',exact:true}).click()
  expect(await page.evaluate(()=>(window as unknown as Host).audit)).toBe('0,7')
  expect(await page.evaluate(async ()=>(await (window as unknown as Host).handle.getImage())[0])).toBe(7)
})

test('cancels a pending host definition when another BIN opens', async ({page}) => {
  type API = typeof import('../../packages/editor/src/index')
  await page.goto('/examples/plain-host/')
  const result = await page.evaluate(async () => {
    const {Tunerbro} = window as unknown as {Tunerbro: API}
    const holder = document.createElement('div')
    document.body.append(holder)
    let started!: () => void, finish!: () => void
    const pending = new Promise<void>(resolve => {started = resolve})
    let cancelled = false
    const editor = Tunerbro.mountTuneEditor(holder, {
      async resolveDefinition({signal}) {
        started()
        await new Promise<void>(resolve => {finish = resolve})
        cancelled = signal.aborted
        return undefined
      },
    })
    const image = new Uint8Array(0x1f0000), view = new DataView(image.buffer)
    view.setUint32(0x1efef0, 0x10000, true)
    view.setUint32(0x1efef4, 0x1ffef7, true)
    const slow = editor.open('first.bin',image).then(()=>'opened', err => err.name)
    await pending
    await editor.open('second.bin',Uint8Array.of(17))
    finish()
    const first = await slow
    const bytes = [...await editor.getImage()]
    editor.destroy()
    return {cancelled,first,bytes}
  })
  expect(result).toEqual({cancelled:true,first:'AbortError',bytes:[17]})
})

test('native Tune toolbar shares edits, save review and image replacement with the workspace', async ({ page }) => {
  await page.goto('/examples/plain-host/')
  await page.evaluate(() => {
    type Mount = typeof import('../../packages/editor/src/index').mountTuneEditor
    const host = window as unknown as { Tunerbro: { mountTuneEditor: Mount } }
    const root = document.createElement('div')
    root.id = 'native-tune'
    document.body.prepend(root)
    host.Tunerbro.mountTuneEditor(root, {
      hostName: 'Test host', theme: 'dark', persistence: 'none',
      flashShell: { imageHint: 'Open an image.', introduction: 'Edit a local image.', dropHint: 'Drop a BIN here.' },
      actions: [{ id: 'correct', label: 'Correct checksums', toolbar: 'save', confirmLabel: 'Download corrected image',
        available: (_detected, demo) => !demo, run: image => { root.dataset.saved = image.bytes.join(',') } }],
    })
  })
  const host = page.locator('#native-tune')
  const button = (name: string) => host.getByRole('button', { name, exact: true })
  const tab = (name: string) => host.getByRole('tab', { name, exact: true })
  await expect(host.locator('.tb-flash-toolbar')).toHaveCSS('display', 'flex')
  await expect(button('Save BIN')).toBeDisabled()
  await button('Open demo').click()
  await expect(host.getByRole('grid')).toBeVisible()
  await host.getByLabel('Cell value').fill('20')
  await button('Set').click()
  await tab('Diffs').click()
  await expect(host.locator('.tb-cell-changes tbody tr')).toHaveCount(1)
  await button('Undo').click()
  await expect(button('Redo')).toBeEnabled()
  await tab('Constants').click()
  await expect(host.locator('.constant-row')).toHaveCount(3)
  await tab('Constants').press('ArrowRight')
  await expect(tab('Hex')).toHaveAttribute('aria-selected', 'true')
  await page.setViewportSize({ width: 600, height: 844 })
  await button('Definitions').click()
  const popup = await host.getByRole('region', { name: 'Definitions' }).boundingBox()
  expect(popup!.x).toBeGreaterThanOrEqual(0)
  expect(popup!.x + popup!.width).toBeLessThanOrEqual(600)
  await expect(host.getByRole('region', { name: 'Definitions' })).toContainText('Export A2L')
  await page.keyboard.press('Escape')
  await expect(button('Definitions')).toBeFocused()
  await button('Save BIN').click()
  await expect(button('Download BIN')).toBeVisible()
  await page.keyboard.press('Escape')
  await host.getByLabel('Open calibration image').setInputFiles({
    name: 'sample.bin', mimeType: 'application/octet-stream', buffer: Buffer.from([42, 43, 44]),
  })
  await expect(host.getByRole('heading', { name: 'sample.bin' })).toBeVisible()
  await button('Save BIN').click()
  await button('Download corrected image').click()
  await expect(host).toHaveAttribute('data-saved', '42,43,44')
  await button('More tune actions').click()
  await button('Preferences').click()
  await expect(host.getByRole('dialog', { name: 'Preferences' })).toBeVisible()
  await expect(host.getByLabel('Heat palette').locator('option:checked')).toHaveText('YotaFlash classic')
  await page.keyboard.press('Escape')
  await button('More tune actions').click()
  await button('Files').click()
  await button('Close image').click()
  await expect(host.getByRole('heading', { name: 'Tune a calibration' })).toBeVisible()
  await expect(tab('Maps')).toBeDisabled()
})
