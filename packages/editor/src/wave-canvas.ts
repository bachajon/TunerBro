// SPDX-License-Identifier: AGPL-3.0-or-later
import { hex } from './local-tools'
import type { WindowRange } from './wave-viewport'
import type { Traces } from './waveform'

export const gutter = (width: number) => (width < 490 ? 42 : 60)

export function drawWave(
  canvas: HTMLCanvasElement,
  traces: Traces,
  overlay: boolean,
  range: WindowRange,
  cursor: number,
  detail?: {
    regions: WindowRange[]
    selection: WindowRange
    hover?: number
    tooltip?: string
    value?: number
  },
  viewport?: WindowRange & { regions: WindowRange[] },
) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  const styles = getComputedStyle(canvas)
  const color = (name: string) => styles.getPropertyValue('--' + name).trim()
  const accent = color('accent'),
    amber = color('wave-ref'),
    text = color('text')
  const { start, end } = range
  const lines = overlay && !viewport ? traces.values : [traces.values[0]]
  const left = detail ? gutter(w) : 0,
    top = detail ? 14 : 4,
    bottom = h - (detail ? 25 : 4)
  const width = w - left
  const x = (at: number) => left + ((at - start) / (end - start)) * width
  let min = Infinity,
    max = -Infinity
  for (const line of lines)
    for (const p of line)
      if (Number.isFinite(p)) {
        min = Math.min(min, p)
        max = Math.max(max, p)
      }
  if (!Number.isFinite(min)) return
  const y = (v: number) =>
    min === max ? (top + bottom) / 2 : bottom - ((v - min) * (bottom - top)) / (max - min)
  if (viewport) {
    ctx.fillStyle = accent
    ctx.globalAlpha = 0.35
    for (const region of viewport.regions)
      ctx.fillRect(x(region.start), 0, Math.max(1, x(region.end) - x(region.start)), h)
    ctx.globalAlpha = 1
  }
  if (detail) {
    ctx.fillStyle = color('tint')
    ctx.globalAlpha = 0.52
    for (const region of detail.regions) {
      if (region.start >= end || region.end <= start) continue
      const a = x(Math.max(region.start, start))
      ctx.fillRect(a, top, Math.max(1, x(Math.min(end, region.end)) - a), bottom - top)
    }
    ctx.globalAlpha = 1
    ctx.font = '11px ' + color('mono')
    ctx.fillStyle = color('muted')
    ctx.strokeStyle = color('line')
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.beginPath()
    const compact = new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 1,
    })
    for (let i = 0; i <= 4; i++) {
      const py = top + ((bottom - top) * i) / 4
      ctx.moveTo(left, py)
      ctx.lineTo(w, py)
      const v = max - ((max - min) * i) / 4
      if (i === 2 || (max !== min && (i % 2 === 0 || max - min >= 4))) {
        const label = String(Number(v.toFixed(max - min < 4 ? 2 : 0)))
        ctx.fillText(
          ctx.measureText(label).width <= left - 6 ? label : compact.format(v),
          left - 6,
          py,
          left - 8,
        )
      }
    }
    const ticks = Math.max(1, Math.min(8, Math.floor(width / 120)))
    for (let i = 0; i <= ticks; i++) {
      const at =
        start + Math.round(((end - start - traces.step) * i) / (ticks * traces.step)) * traces.step
      const px = x(at + traces.step / 2)
      ctx.moveTo(px, top)
      ctx.lineTo(px, bottom)
      ctx.textAlign = !i ? 'left' : i === ticks ? 'right' : 'center'
      ctx.fillText(hex(at), !i ? left : i === ticks ? w - 4 : px, h - 11)
    }
    ctx.stroke()
  }
  ctx.save()
  ctx.beginPath()
  ctx.rect(left, 0, width, bottom + (detail ? 5 : 3))
  ctx.clip()
  const column = (k: number, line: Float64Array) => left + ((k + 1) * width) / line.length
  const dot = (px: number, py: number, r: number) => {
    ctx.beginPath()
    ctx.arc(px, py, r, 0, Math.PI * 2)
    ctx.fill()
  }
  // Keep narrow peaks at file scale. At sample scale the min and max coincide.
  const [current, reference] = lines
  const trace = (line: Float64Array, ref: boolean) => {
    ctx.beginPath()
    let last = -1
    for (let k = 0; k < line.length; k += 2) {
      if (!Number.isFinite(line[k])) continue
      const px = column(k, line)
      ctx.lineTo(px, y(line[k]))
      if (line[k] !== line[k + 1]) ctx.lineTo(px, y(line[k + 1]))
      last = k
    }
    if (last < 0) return
    ctx.strokeStyle = ref ? amber : accent
    ctx.lineWidth = detail ? 1.7 : 1.1
    ctx.lineJoin = 'round'
    if (ref) ctx.setLineDash([4, 3])
    ctx.stroke()
    ctx.setLineDash([])
    if (!ref) {
      const fill = ctx.createLinearGradient(0, top, 0, bottom)
      fill.addColorStop(0, accent)
      fill.addColorStop(1, 'transparent')
      ctx.lineTo(column(last, line), bottom)
      ctx.lineTo(column(0, line), bottom)
      ctx.globalAlpha = 0.23
      ctx.fillStyle = fill
      ctx.fill()
      ctx.globalAlpha = 1
    }
    if (detail && !ref && line.length * 4 <= width) {
      ctx.fillStyle = accent
      for (let k = 0; k < line.length; k += 2) dot(column(k, line), y(line[k]), 2)
    }
  }
  if (reference) trace(reference, true)
  trace(current, false)
  if (overlay) {
    ctx.fillStyle = amber
    for (let k = 0; k < current.length; k += 2) {
      if (traces.differences[k / 2]) {
        const px = column(k, current)
        // Highlight small edits even if both lines land on the same pixel.
        ctx.fillRect(px - 1, detail ? top - 7 : 2, 2, 4)
        if (detail && reference.length === (2 * (end - start)) / traces.step)
          dot(px, y(reference[k]), 2.3)
      }
    }
  }
  if (viewport) {
    const size = Math.max(12, x(viewport.end) - x(viewport.start))
    const a = Math.max(0, Math.min(w - size, x((viewport.start + viewport.end) / 2) - size / 2))
    ctx.fillStyle = color('control')
    ctx.globalAlpha = 0.55
    ctx.fillRect(0, 0, a, h)
    ctx.fillRect(a + size, 0, w - a - size, h)
    ctx.globalAlpha = 1
    ctx.strokeStyle = accent
    ctx.lineWidth = 1.5
    ctx.strokeRect(a + 1, 1, size - 2, h - 2)
    ctx.fillStyle = accent
    for (const px of [a, a + size - 3]) ctx.fillRect(px, h * 0.27, 3, h * 0.46)
  }
  if (detail && detail.selection.end - detail.selection.start > 1) {
    ctx.fillStyle = accent
    ctx.globalAlpha = 0.22
    ctx.fillRect(
      x(detail.selection.start),
      top,
      x(detail.selection.end) - x(detail.selection.start),
      bottom - top,
    )
    ctx.globalAlpha = 1
  }
  if (cursor >= start && cursor < end) {
    const px = x(cursor + traces.step / 2)
    ctx.fillStyle = text
    ctx.fillRect(px - 0.75, 0, 1.5, h)
    if (detail?.value !== undefined) {
      dot(px, y(detail.value), 5)
      ctx.fillStyle = accent
      dot(px, y(detail.value), 3.2)
    }
  }
  if (detail?.hover !== undefined && detail.hover >= start && detail.hover < end) {
    const px = x(detail.hover + traces.step / 2)
    ctx.setLineDash([3, 3])
    ctx.strokeStyle = text
    ctx.beginPath()
    ctx.moveTo(px, top)
    ctx.lineTo(px, bottom)
    ctx.stroke()
    if (detail.tooltip) {
      const box = Math.min(width, ctx.measureText(detail.tooltip).width + 16)
      const ax = px + box + 9 < w ? px + 9 : Math.max(left, px - box - 9)
      ctx.fillStyle = text
      ctx.beginPath()
      ctx.roundRect(ax, top + 4, box, 24, 5)
      ctx.fill()
      ctx.textAlign = 'left'
      ctx.fillStyle = color('panel')
      ctx.fillText(detail.tooltip, ax + 8, top + 16, box - 16)
    }
  }
  ctx.restore()
}
