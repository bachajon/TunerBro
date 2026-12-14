// SPDX-License-Identifier: AGPL-3.0-or-later
import { assetUrl, offline } from './assets'
import { h, render } from 'preact'
import { startTour } from './live-demo'
import { App } from './App'
import { Controller, type TuneOptions, type EventName } from './controller'
export { PRODUCT_NAME } from './controller'
export type { TuneOptions, Theme, EventName, HostPatch, HostImage } from './controller'
declare const TUNERBRO_ASSET_BASE: string
const bundledBase =
  typeof TUNERBRO_ASSET_BASE === 'string'
    ? TUNERBRO_ASSET_BASE
    : new URL('./', import.meta.url).href
export function mountTuneEditor(el: HTMLElement, options: TuneOptions = {}) {
  const base = new URL(options.assetsUrl ?? bundledBase, document.baseURI).href.replace(/\/?$/, '/')
  const shell = document.createElement('div'),
    root = shell.attachShadow({ mode: 'open' }),
    content = document.createElement('div')
  if (offline) {
    const style = document.createElement('style')
    style.textContent = offline.css
    root.append(style)
  } else {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = assetUrl('editor.css', base).href
    root.append(link)
  }
  root.append(content)
  const toolbarRoot = options.flashShell ? document.createElement('div') : undefined
  if (toolbarRoot) {
    const sheet = document.createElement('link')
    sheet.rel = 'stylesheet'
    sheet.href = assetUrl('flash-shell.css', base).href
    toolbarRoot.append(sheet)
    el.append(toolbarRoot)
  }
  el.append(shell)
  const c = new Controller(options, base)
  if (options.standalone && !toolbarRoot) startTour(c)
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
