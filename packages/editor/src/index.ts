// SPDX-License-Identifier: AGPL-3.0-or-later
import { h, render } from 'preact'
import { App } from './App'
import { Controller, type TuneOptions, type EventName } from './controller'
export { PRODUCT_NAME } from './controller'
export type { TuneOptions, Theme, EventName, HostPatch, HostImage } from './controller'
declare const TUNERBRO_ASSET_BASE: string
const bundledBase =
  typeof TUNERBRO_ASSET_BASE === 'string'
    ? TUNERBRO_ASSET_BASE
    : new URL('./', import.meta.url).href
const fonts = new Map<string, Promise<void>>()
function loadFonts(base: string) {
  for (const [family, file, weight] of [
    ['TB Sans', 'inter.woff2', '100 900'],
    ['TB Mono', 'mono.woff2', '400'],
  ]) {
    const url = new URL(file, base).href
    if (!fonts.has(url))
      fonts.set(
        url,
        (async () => {
          try {
            const face = new FontFace(family, 'url(' + JSON.stringify(url) + ')', {
              weight,
              display: 'swap',
            })
            document.fonts.add(face)
            await face.load()
          } catch {
            /* The system font stack is usable offline while a font loads. */
          }
        })(),
      )
  }
}
export function mountTuneEditor(el: HTMLElement, options: TuneOptions = {}) {
  const base = new URL(options.assetsUrl ?? bundledBase, document.baseURI).href.replace(/\/?$/, '/')
  const shell = document.createElement('div'),
    root = shell.attachShadow({ mode: 'open' }),
    link = document.createElement('link'),
    content = document.createElement('div')
  link.rel = 'stylesheet'
  link.href = new URL('editor.css', base).href
  root.append(link, content)
  const toolbarRoot = options.flashShell ? document.createElement('div') : undefined
  if (toolbarRoot) {
    const sheet = document.createElement('link')
    sheet.rel = 'stylesheet'
    sheet.href = new URL('flash-shell.css', base).href
    toolbarRoot.append(sheet)
    el.append(toolbarRoot)
  }
  el.append(shell)
  loadFonts(base)
  const c = new Controller(options, base)
  render(h(App, { c, toolbarRoot }), content)
  const report = async <T>(task: Promise<T>) => {
    try {
      return await task
    } catch (e) {
      c.fail(e)
      throw e
    }
  }
  return {
    async open(name: string, bytes: Uint8Array | ArrayBuffer) {
      if (!(await report(c.open(name, bytes))))
        throw new DOMException('Open cancelled', 'AbortError')
    },
    loadDefinition: (file: File, includes?: Record<string, string>, offset?: number) =>
      report(c.loadDefinition(file, includes, offset)),
    getImage: () => report(c.getImage()),
    on: (event: EventName, fn: (detail: unknown) => void) => c.on(event, fn),
    destroy() {
      render(null, content)
      c.destroy()
      shell.remove()
      toolbarRoot?.remove()
    },
  }
}
