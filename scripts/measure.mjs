// SPDX-License-Identifier: GPL-3.0-or-later
// Use node --import tsx scripts/measure.mjs after the production build.
import { gzipSync } from 'node:zlib'
import { readFile, readdir } from 'node:fs/promises'
import { cpus } from 'node:os'
import { chromium } from '@playwright/test'
import { serve } from '../tests/e2e/serve.mjs'
import { parseXdf } from '../packages/core/src/xdf/index.ts'

const packFile = new URL('../packages/core/packs/89663-04B31-04B33.xdf', import.meta.url)
const xdf = await readFile(packFile)
const pack = parseXdf(xdf)
const bytes = new Uint8Array(pack.regionSize)
const view = new DataView(bytes.buffer)
bytes.set(Buffer.from('89663-04B31-'.padEnd(17)), 0x100c)
bytes.set(bytes.subarray(0x1000,0x1024), bytes.length-36)
for (const m of pack.items) if (!m.x.labels && m.x.bits === 16) {
  view.setUint16(m.x.offset-4, m.x.count,!m.x.big)
  if (!m.y.labels) view.setUint16(m.x.offset-2,m.y.count,!m.x.big)
}
const base = new URL('../apps/site/dist/embed/', import.meta.url)
const bundles = {}
for (const name of (await readdir(base)).filter(n => /\.(?:js|css)$/.test(n))) {
  const input = await readFile(new URL(name, base))
  bundles[name] = { bytes: input.length, gzip: gzipSync(input).length }
}
const report = { hardware: cpus()[0]?.model, inputBytes: bytes.length, xdfBytes: xdf.length, maps: pack.items.length, bundles, openMs: [], repaintMs: [], editMs: [], browser: '', a2l: undefined }
const server = await serve()
const browser = await chromium.launch()
report.browser = browser.version()
try {
  for (let i = 0; i < 7; i++) {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, serviceWorkers: 'block' })
    const page = await context.newPage()
    await page.goto(server.base + '/')
    // Use a browser-local File and the normal file input change event. Read
    // the model's first drawn cell, then wait two RAFs to include layout/paint.
    const ms = await page.getByLabel('Open calibration image').evaluate(async (input, data) => {
      const decoded = Uint8Array.from(atob(data), char => char.charCodeAt(0))
      const file = new File([decoded], 'synthetic-2m.bin')
      const dt = new DataTransfer()
      dt.items.add(file); input.files = dt.files
      const shadow = input.getRootNode()
      const start = performance.now()
      input.dispatchEvent(new Event('change', { bubbles: true }))
      const timeout = start + 5000
      while (!shadow.querySelector('td[role=gridcell]')) {
        if (performance.now() > timeout) throw Error('Timed out waiting for the first rendered cell')
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return performance.now() - start
    }, Buffer.from(bytes).toString('base64'))
    report.openMs.push(ms)
    if (i === 0) {
      // Import a 30×30 map with generated data into the same image.
      const axis = { bits: 16, count:30, labels: Array.from({length:30},(_,i)=>i*10), offset:0, stride:0 }
      const data = { version:1, name:'Paint benchmark', items: [{ id:'paint', name:'Paint benchmark', kind:'table', origin:'user', address:0x120000,x:axis,y:axis,data:{bits:16,offset:0x120000,rowStride:60,colStride:2} }] }
      await page.getByLabel('Load definition files').setInputFiles({ name:'paint.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data)) })
      const grid = page.getByRole('grid',{name:'Paint benchmark'})
      await grid.waitFor()
      report.repaintMs = await grid.evaluate(async element => {
        const times=[]
        const buttons=element.querySelectorAll('thead button')
        for(let i=0;i<41;i++){
          const column = i%2+1
          await new Promise(resolve=>requestAnimationFrame(resolve))
          const started = performance.now()
          const painted = new Promise(resolve => {
            const observer = new MutationObserver(() => {
              observer.disconnect()
              element.getBoundingClientRect()
              resolve(performance.now() - started)
            })
            observer.observe(element, {attributes:true,attributeFilter:['aria-selected'],subtree:true})
          })
          buttons[column].click()
          const ms = await painted
          if (i) times.push(ms)
        }
        return times
      })
      const edits = await grid.evaluate(async element => {
        element.querySelector('button[title="Select all cells"]').click()
        await new Promise(resolve => requestAnimationFrame(resolve))
        const count = element.querySelectorAll('td[aria-selected="true"]').length
        if (count !== 900) throw Error('Whole-grid benchmark requires exactly 900 selected cells')
        const times = []
        for (let i = 0; i < 31; i++) {
          await new Promise(resolve => requestAnimationFrame(resolve))
          const start = performance.now()
          let inputDone
          const rendered = new Promise(resolve => {
            const observer = new MutationObserver(() => {
              observer.disconnect()
              const domDone = performance.now()
              element.getBoundingClientRect()
              const end = performance.now()
              resolve({ total:end - start, input:inputDone - start, dom:domDone - inputDone, layout:end - domDone })
            })
            observer.observe(element, { childList: true, characterData: true, subtree: true })
          })
          element.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 ? '-' : '+', bubbles: true, cancelable: true }))
          inputDone = performance.now()
          const elapsed = await rendered
          if (i) times.push(elapsed)
        }
        return times
      })
      report.editMs = edits.map(edit => edit.total)
      report.editStages = Object.fromEntries(['input','dom','layout'].map(stage => [stage, edits.map(edit => edit[stage])]))
      report.a2l = await page.getByLabel('Load definition files').evaluate(async input => {
        const text = 'Synthetic test record. '.repeat(85), parts = ['/begin PROJECT P "" /begin MODULE M "" /begin RECORD_LAYOUT L FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT ']
        let records=0, size=0
        while(size < 50*1024*1024){
          let chunk=''
          while(chunk.length<65536)chunk+='/begin CHARACTERISTIC C'+records+' "'+text+'" VALUE '+records+++' L 0 NO_COMPU_METHOD 0 255 /end CHARACTERISTIC\n'
          parts.push(chunk);size+=chunk.length
        }
        parts.push('/end MODULE /end PROJECT')
        const file = new File(parts,'large.a2l')
        const delays = []
        const longTasks = new PerformanceObserver(list => delays.push(...list.getEntries()))
        longTasks.observe({type:'longtask'})
        const t = performance.now()
        const worker = new Worker(new URL('embed/worker.js',document.baseURI),{type:'module'})
        let frames=0, progressReports=0, itemChunks=0, last=performance.now(), longestFrame=0
        const gathered = []
        let frameId
        function tick() {
          const now=performance.now()
          longestFrame=Math.max(longestFrame,now-last);last=now;frames++
          frameId=requestAnimationFrame(tick)
        }
        tick()
        try {
          const items=await new Promise((ok,fail)=>{
            worker.onerror=e=>fail(Error(e.message))
            worker.onmessage=({data})=>{
              if('progress' in data){progressReports++;return}
              if (data.items) { gathered.push(...data.items); itemChunks++; return }
              if (data.error) { fail(Error(data.error)); return }
              ok(data.chunked ? gathered.length : data.result.items.length)
            }
            worker.postMessage({kind:'parse',file,bytes:new Uint8Array(records),delta:0,streamResult:true})
          })
          if(items!==records)throw Error('Worker dropped A2L records')
          const ms = performance.now()-t
          // Include the animation interval containing structured-clone delivery.
          await new Promise(resolve=>requestAnimationFrame(resolve))
          delays.push(...longTasks.takeRecords())
          const workerTasks = delays.filter(entry => entry.startTime >= t)
          const workerResult = { bytes:file.size, records, ms, frames, longestFrameMs:longestFrame, progressReports, itemChunks,
            longTasks:workerTasks.length, longestTaskMs:Math.max(0,...workerTasks.map(entry => entry.duration)) }
          gathered.length=0
          worker.terminate()
          cancelAnimationFrame(frameId)
          frames=0;longestFrame=0;last=performance.now();tick()
          const inputStarted=performance.now(), dt=new DataTransfer()
          dt.items.add(file);input.files=dt.files
          input.dispatchEvent(new Event('change',{bubbles:true}))
          const root=input.getRootNode()
          while (!root.querySelector('.cells[aria-label="C0"]')) {
            if (performance.now()-inputStarted > 30000) throw Error('The UI did not draw the large A2L')
            await new Promise(resolve=>requestAnimationFrame(resolve))
          }
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
          delays.push(...longTasks.takeRecords())
          const uiTasks = delays.filter(entry => entry.startTime >= inputStarted)
          return { ...workerResult, uiLongTasks:uiTasks.length, uiLongestTaskMs:Math.max(0,...uiTasks.map(entry => entry.duration)), uiMs:performance.now()-inputStarted, uiFrames:frames, uiLongestFrameMs:longestFrame,
            visibleListButtons:root.querySelectorAll('.map-list button').length }
        } finally {longTasks.disconnect();worker.terminate();cancelAnimationFrame(frameId)}
      })
    }
    await context.close()
  }
  console.log(JSON.stringify(report,null,2))
} finally { await browser.close(); await server.close() }
