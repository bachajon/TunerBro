// SPDX-License-Identifier: AGPL-3.0-or-later
import { aligned, comparisonValue, type Mode, type Layer } from './comparison-plot'
import { useMemo, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import type { Family, MapItem } from '../../core/src'
import { axisValue, cellOffset, readCell, formatValue } from '../../core/src'
import type { Controller } from './controller'
import { drawHeightAxis } from './height-axis'
import { heat, YOTAFLASH_CLASSIC, yotaSeriesColor, yotaSurfaceColor } from './heat'

const corners = {
  'top-left': 'Top left',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-right': 'Bottom right',
} as const
export type PlotCorner = keyof typeof corners
export interface PlotProps {
  highlight?: [number, number, number]
  docked?: boolean
  reference?: Layer | null
  corner: PlotCorner
  onCorner: (corner: PlotCorner) => void
  expanded: boolean
  onExpand: (expanded: boolean) => void
  c: Controller
  item: MapItem
  plane: number
  family?: Family
  palette: number
  onPick: (m: MapItem, r: number, col: number) => void
}
type Hit = { x: number; y: number; r: number; col: number; m: MapItem; v: number }
export function Plot({
  reference,
  docked,
  highlight,
  c,
  item,
  plane,
  family,
  palette,
  onPick,
  expanded,
  onExpand,
  corner,
  onCorner,
}: PlotProps) {
  const ref = useRef<HTMLCanvasElement>(null),
    points = useRef<Hit[]>([]),
    drag = useRef<{ x: number; y: number; az: number; el: number; moved: boolean }>()
  const [requestedMode, setMode] = useState<Mode>('surface'),
    [angle, setAngle] = useState([-0.68, 0.72])
  const [mix, blend] = useState(50),
    [labels, setLabels] = useState(false)
  const s = c.session!
  const layer = reference === undefined ? { view: s.opened, item, delta: c.delta } : reference
  const canCompare = useMemo(
    () => !!layer && aligned({ view: s.view, item, delta: c.delta }, layer),
    [item, s, c.delta, c.revision, layer?.view, layer?.item, layer?.delta],
  )
  const comparing = !['surface', 'curves', 'overlay'].includes(requestedMode)
  const mode: Mode =
    (requestedMode === 'overlay' && !family?.overlay) || (comparing && !canCompare)
      ? 'surface'
      : requestedMode
  const surface = mode !== 'curves' && mode !== 'overlay'
  const [zoom, setZoom] = useState(1),
    contacts = useRef(new Map<number, [number, number]>()),
    pinch = useRef<{ distance: number; zoom: number }>()
  const [hover, setHover] = useState<Hit | null>(null)
  const [minimized, setMinimized] = useState<boolean>()
  const compact = !docked && !expanded && (minimized ?? item.y.count < 3)
  const presentation = expanded ? 'expanded' : compact ? 'minimized' : 'preview'
  const panel = useRef<HTMLElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const fold = useRef<HTMLButtonElement>(null)
  const transition = useRef<{ box: DOMRect; trigger: HTMLElement }>()
  const motion = useRef<Animation>()
  function captureBox(trigger: HTMLElement | null) {
    const node = panel.current
    if (!node || !trigger) return
    // Capture the visible geometry so reversing a transition starts at the current size.
    transition.current = { box: node.getBoundingClientRect(), trigger }
    motion.current?.cancel()
  }
  function toggleExpansion() {
    captureBox(toggle.current)
    onExpand(!expanded)
  }
  function togglePreview() {
    captureBox(fold.current)
    setMinimized(!compact)
    if (expanded) onExpand(false)
  }
  function chooseCorner(select: HTMLSelectElement) {
    captureBox(select)
    onCorner(select.value as PlotCorner)
    if (expanded) {
      setMinimized(false)
      onExpand(false)
    }
  }
  useLayoutEffect(() => {
    const next = transition.current,
      node = panel.current
    transition.current = undefined
    if (!next || !node) return
    next.trigger.focus({ preventScroll: true })
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const start = next.box
    const end = node.getBoundingClientRect()
    if (!end.width || !end.height) return
    // Lay the canvas out at its destination resolution, then animate only the panel transform.
    const from = `translate(${start.right - end.right}px, ${start.bottom - end.bottom}px) scale(${start.width / end.width}, ${start.height / end.height})`
    const animation = node.animate([{ transform: from }, { transform: 'none' }], {
      duration: presentation === 'expanded' ? 520 : 260,
      easing: 'cubic-bezier(.22,.78,.23,1)',
    })
    motion.current = animation
    return () => animation.cancel()
  }, [presentation, corner])
  useLayoutEffect(() => {
    if (!expanded) return
    const workspace = panel.current?.closest<HTMLElement>('.layout')
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      e.stopPropagation()
      captureBox(toggle.current)
      onExpand(false)
    }
    workspace?.addEventListener('keydown', escape)
    return () => workspace?.removeEventListener('keydown', escape)
  }, [expanded, onExpand])

  const heightUnit =
    mode === 'percent' ? '%' : item.data.unsupportedEquation ? 'raw' : item.data.unit
  const heightName =
    mode === 'percent' || mode === 'delta' || mode === 'magnitude'
      ? 'Z · Δ'
      : item.data.name
        ? 'Z · ' + item.data.name
        : 'Z'
  const numberLabel = (value: number) =>
    mode === 'percent' ? Number(value.toFixed(2)).toString() : formatValue(item.data, value)
  const heightLabel = heightUnit ? heightName + ' (' + heightUnit + ')' : heightName
  useEffect(() => setHover(null), [item, plane, mode, s, mix, c.revision, layer?.view])
  const reading =
    hover &&
    (hover.m === item || (mode === 'overlay' && family?.members.some((m) => m.item === hover.m)))
      ? hover
      : null
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || compact) return
    const draw = () => {
      const w = canvas.clientWidth,
        h = canvas.clientHeight
      if (!w || !h) return
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      const ctx = canvas.getContext('2d')!
      ctx.scale(dpr, dpr)
      const styles = getComputedStyle(canvas),
        grid = styles.getPropertyValue('--grid').trim(),
        ink = styles.getPropertyValue('--muted').trim()
      const nx = item.x.count,
        ny = item.y.count
      const samples = (n: number) =>
        Array.from({ length: Math.min(n, 45) }, (_, i) =>
          n < 2 ? 0 : Math.round((i * (n - 1)) / (Math.min(n, 45) - 1)),
        )
      const xs = samples(nx),
        ys = samples(ny)
      const baseline = (r: number, k: number) =>
        readCell(layer!.view, layer!.item, cellOffset(layer!.item, r, k, plane, layer!.delta))
      const val = (m: MapItem, r: number, k: number) => {
        const current = readCell(
          s.view,
          m,
          cellOffset(m, r, k, Math.min(plane, (m.z?.count ?? 1) - 1), c.delta),
        )
        return comparing && canCompare
          ? comparisonValue(mode, current, baseline(r, k), mix)
          : current
      }
      const members =
        mode === 'overlay' && family
          ? family.members
              .filter((member) => {
                const selected = family.members.find((t) => t.item.id === item.id)
                return member.coords.every(
                  (v, i) => family.overlay?.includes(i) || v === selected?.coords[i],
                )
              })
              .map((m) => m.item)
          : [item]
      let low = Infinity,
        high = -Infinity
      for (const m of members)
        for (const r of samples(m.y.count))
          for (const k of samples(m.x.count)) {
            const v = val(m, r, k)
            if (mode === 'mesh') {
              const base = baseline(r, k)
              if (Number.isFinite(base)) {
                low = Math.min(low, base)
                high = Math.max(high, base)
              }
            }
            if (Number.isFinite(v)) {
              low = Math.min(low, v)
              high = Math.max(high, v)
            }
          }
      const classic = palette === YOTAFLASH_CLASSIC
      const norm = (v: number) => {
        if (!Number.isFinite(v)) return 0
        if (classic && high === low) return 0.5
        return (v - low) / (high - low || 1)
      }
      const line = (xy: number[][], color: string, width = 1, fill?: string) => {
        ctx.beginPath()
        xy.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
        if (fill) {
          ctx.closePath()
          ctx.fillStyle = fill
          ctx.fill()
        }
        ctx.strokeStyle = color
        ctx.lineWidth = width
        ctx.stroke()
      }
      points.current = []
      ctx.font = '11px ' + styles.getPropertyValue('--mono').trim()
      ctx.fillStyle = ink
      if (!Number.isFinite(low)) {
        ctx.fillText('No finite values for this view', 10, 22)
        return
      }
      const axisLabelHeight = w >= 300 ? 20 : 0
      if (surface && nx > 1 && ny > 1) {
        const [az, el] = angle,
          sin = Math.sin(az),
          cos = Math.cos(az)
        const project = (x: number, y: number, z: number): [number, number] => {
          const a = x * 2 - 1,
            b = y * 2 - 1
          return [a * cos - b * sin, (a * sin + b * cos) * el * 0.6 - z * 0.96]
        }
        // Start with the rotated floor, then include every peak the renderer draws.
        const halfWidth = Math.abs(cos) + Math.abs(sin)
        const maxY = halfWidth * el * 0.6
        const axisX = cos < 0 ? 1 : 0,
          axisY = sin > 0 ? 1 : 0
        const axisBase = project(axisX, axisY, 0),
          axisPeak = project(axisX, axisY, 1)
        let minY = Math.min(-maxY, axisPeak[1])
        const gridPoints = ys.map((r) =>
          xs.map((col) => {
            const v = val(item, r, col),
              t = norm(v),
              xy = project(col / (nx - 1), r / (ny - 1), t)
            minY = Math.min(minY, xy[1])
            if (mode === 'mesh')
              minY = Math.min(
                minY,
                project(col / (nx - 1), r / (ny - 1), norm(baseline(r, col)))[1],
              )
            return { xy, t, r, col, v }
          }),
        )
        const inset = Math.max(4, Math.min(12, h * 0.04))
        const top = 18 + inset,
          bottom = h - axisLabelHeight - inset
        const scale =
          zoom *
          Math.min(
            Math.max(1, w - 2 * inset) / (2 * halfWidth),
            Math.max(1, bottom - top) / (maxY - minY),
          )
        const centerY = (minY + maxY) / 2
        const toCanvas = ([x, y]: [number, number]): [number, number] => [
          w / 2 + x * scale,
          (top + bottom) / 2 + (y - centerY) * scale,
        ]
        for (let t = 0; t <= 8; t++) {
          line([toCanvas(project(t / 8, 0, 0)), toCanvas(project(t / 8, 1, 0))], grid)
          line([toCanvas(project(0, t / 8, 0)), toCanvas(project(1, t / 8, 0))], grid)
        }
        for (const row of gridPoints) {
          for (const p of row) {
            p.xy = toCanvas(p.xy)
            if (Number.isFinite(p.v))
              points.current.push({ x: p.xy[0], y: p.xy[1], r: p.r, col: p.col, m: item, v: p.v })
          }
        }
        const strips: { depth: number; pts: number[][]; fill: string }[] = []
        for (let r = 1; r < ys.length; r++)
          for (let k = 1; k < xs.length; k++) {
            const corners = [
              gridPoints[r - 1][k - 1],
              gridPoints[r - 1][k],
              gridPoints[r][k],
              gridPoints[r][k - 1],
            ]
            if (corners.some((p) => !Number.isFinite(p.v))) continue
            const mean = corners.reduce((sum, p) => sum + p.t, 0) / 4
            const fill = classic
              ? yotaSurfaceColor(
                  mean,
                  ((corners[1].t - corners[0].t) * (nx - 1)) / (xs[k] - xs[k - 1]),
                  ((corners[3].t - corners[0].t) * (ny - 1)) / (ys[r] - ys[r - 1]),
                )
              : heat(mean, palette).backgroundColor
            strips.push({
              depth: (xs[k] / (nx - 1)) * sin + (ys[r] / (ny - 1)) * cos,
              pts: corners.map((p) => p.xy),
              fill,
            })
          }
        for (const face of strips.sort((a, b) => a.depth - b.depth))
          line(
            face.pts,
            classic ? 'rgba(0,0,0,.45)' : 'rgba(16,22,37,.42)',
            classic ? 0.75 : 0.7,
            face.fill,
          )
        if (mode === 'mesh') {
          const mesh = ys.map((r) =>
            xs.map((k) => {
              const v = baseline(r, k)
              return Number.isFinite(v)
                ? toCanvas(project(k / (nx - 1), r / (ny - 1), norm(v)))
                : undefined
            }),
          )
          ctx.setLineDash([3, 2])
          mesh.forEach((row, i) =>
            row.forEach((pt, j) => {
              if (!pt) return
              const prev = row[j - 1],
                above = mesh[i - 1]?.[j]
              if (prev) line([prev, pt], ink, 1)
              if (above) line([above, pt], ink, 1)
            }),
          )
          ctx.setLineDash([])
        }
        const [axisLeft, axisBottom] = toCanvas(axisBase)
        const [, axisTop] = toCanvas(axisPeak)
        drawHeightAxis(
          ctx,
          axisLeft,
          axisBottom,
          axisTop,
          heightLabel,
          ink,
          styles.getPropertyValue('--text').trim(),
        )
        ctx.textAlign = 'right'
        ctx.fillStyle = ink
        ctx.fillText(
          [numberLabel(low) + '–' + numberLabel(high), heightUnit].filter(Boolean).join(' '),
          w - 10,
          16,
        )
      } else {
        const left = 42,
          right = w - 18,
          top = 10,
          bottom = h - 10 - axisLabelHeight
        for (let i = 0; i < 5; i++) {
          const y = bottom - ((bottom - top) * i) / 4
          line(
            [
              [left, y],
              [right, y],
            ],
            grid,
          )
          ctx.fillText(numberLabel(low + ((high - low) * i) / 4), 3, y + 3)
        }
        const overlayStyles = new Map(
          mode === 'overlay' ? family?.members.map((m) => [m.item.id, m]) : [],
        )
        const maxGroup = Math.max(0, ...members.map((m) => overlayStyles.get(m.id)?.group ?? 0))
        for (const m of members) {
          for (const [idx, r] of samples(m.y.count).entries()) {
            const pts = samples(m.x.count).map((k) => {
              const x = left + (k / Math.max(1, m.x.count - 1)) * (right - left),
                v = val(m, r, k),
                y = bottom - norm(v) * (bottom - top)
              if (!Number.isFinite(v)) return []
              points.current.push({ x, y, r, col: k, m, v })
              return [x, y]
            })
            const style = overlayStyles.get(m.id)
            ctx.setLineDash(style?.dashed ? [5, 3] : [])
            const tone = style
              ? style.group / Math.max(1, maxGroup)
              : idx / Math.max(1, m.y.count - 1)
            const stroke = classic
              ? yotaSeriesColor(style?.group ?? r, style ? maxGroup + 1 : m.y.count, !!style)
              : heat(tone * 0.75 + 0.15, palette).backgroundColor
            for (let i = 1; i < pts.length; i++)
              if (pts[i - 1].length && pts[i].length)
                line([pts[i - 1], pts[i]], stroke, m === item ? 2 : 1.5)
            if (mode === 'mesh') {
              ctx.setLineDash([4, 3])
              const refPts = samples(m.x.count).map((k) => [
                left + (k / Math.max(1, m.x.count - 1)) * (right - left),
                bottom - norm(baseline(r, k)) * (bottom - top),
              ])
              line(refPts, ink)
            }
          }
        }
      }
      ctx.setLineDash([])
      if (labels && expanded) {
        ctx.font = '10px ' + styles.getPropertyValue('--mono')
        ctx.textAlign = 'center'
        ctx.lineWidth = 3
        ctx.strokeStyle = styles.getPropertyValue('--panel')
        ctx.fillStyle = styles.getPropertyValue('--text')
        for (const p of points.current) {
          const label = numberLabel(p.v)
          ctx.strokeText(label, p.x, p.y - 3)
          ctx.fillText(label, p.x, p.y - 3)
        }
      }
      if (highlight) {
        const p = points.current.find((p) => p.r === highlight[0] && p.col === highlight[1])
        if (p) {
          ctx.beginPath()
          ctx.arc(p.x, p.y, 5, 0, Math.PI * 2)
          ctx.fillStyle = '#fff'
          ctx.fill()
          ctx.strokeStyle = '#132a4c'
          ctx.lineWidth = 2
          ctx.stroke()
        }
      }
      ctx.fillStyle = ink
      ctx.textAlign = 'center'
      if (w >= 300) {
        const axisLabel = (a: 'x' | 'y') =>
          [item[a].name || a.toUpperCase(), item[a].unsupportedEquation ? 'raw' : item[a].unit]
            .filter(Boolean)
            .join(' · ')
        const x = axisLabel('x')
        if (surface && nx > 1 && ny > 1) {
          const y = axisLabel('y')
          const room = (w - 32) / 2
          ctx.textAlign = 'right'
          ctx.fillText(y, w - 10, h - 9, room)
          ctx.textAlign = 'left'
          ctx.fillText(x, 10, h - 9, room)
        } else ctx.fillText(x, w / 2, h - 9, w - 20)
      }
    }
    const ro = new ResizeObserver(draw)
    ro.observe(canvas)
    draw()
    return () => ro.disconnect()
  }, [
    item,
    c.delta,
    c.revision,
    plane,
    mode,
    angle,
    zoom,
    palette,
    c.theme,
    family,
    s,
    compact,
    heightLabel,
    mix,
    layer?.view,
    layer?.item,
    layer?.delta,
    canCompare,
    labels,
    expanded,
    highlight?.[0],
    highlight?.[1],
  ])
  const closest = (e: PointerEvent) => {
    const canvas = ref.current!,
      rect = canvas.getBoundingClientRect(),
      x = ((e.clientX - rect.left) * canvas.clientWidth) / rect.width,
      y = ((e.clientY - rect.top) * canvas.clientHeight) / rect.height
    return points.current.reduce<{ p: Hit | null; d: number }>(
      (a, p) => {
        const d = (p.x - x) ** 2 + (p.y - y) ** 2
        return d < a.d ? { p, d } : a
      },
      { p: null, d: 650 },
    ).p
  }
  function distance() {
    const [a, b] = contacts.current.values()
    return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0
  }
  function start(e: PointerEvent) {
    const canvas = e.currentTarget as HTMLCanvasElement
    e.preventDefault()
    canvas.focus({ preventScroll: true })
    contacts.current.set(e.pointerId, [e.clientX, e.clientY])
    canvas.setPointerCapture(e.pointerId)
    if (contacts.current.size === 1)
      drag.current = { x: e.clientX, y: e.clientY, az: angle[0], el: angle[1], moved: false }
    else if (contacts.current.size === 2) {
      pinch.current = { distance: Math.max(1, distance()), zoom }
      if (drag.current) drag.current.moved = true
    }
  }
  function move(e: PointerEvent) {
    if (contacts.current.has(e.pointerId)) contacts.current.set(e.pointerId, [e.clientX, e.clientY])
    if (pinch.current && surface) {
      setZoom(
        Math.max(0.55, Math.min(1.8, (pinch.current.zoom * distance()) / pinch.current.distance)),
      )
      return
    }
    const d = drag.current
    if (d && surface && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 3) {
      d.moved = true
      setAngle([
        d.az + (e.clientX - d.x) * 0.012,
        Math.max(0.2, Math.min(1.4, d.el + (e.clientY - d.y) * 0.009)),
      ])
    } else setHover(closest(e))
  }
  function release(e: PointerEvent) {
    contacts.current.delete(e.pointerId)
    const p = closest(e)
    if (e.type === 'pointerup' && drag.current && !drag.current.moved && p) onPick(p.m, p.r, p.col)
    drag.current = undefined
    pinch.current = undefined
  }
  return (
    <section class="plot pane" ref={panel} data-view={presentation} aria-label="Map plot">
      <header class="plot-bar">
        {expanded && <h2>Map plot</h2>}
        {!compact && (
          <select
            aria-label="Plot type"
            value={mode}
            onChange={(e) => setMode(e.currentTarget.value as typeof mode)}
          >
            <option value="surface">Surface</option>
            <option value="curves">Curves</option>
            <optgroup
              label={
                canCompare
                  ? reference
                    ? 'Comparison image'
                    : 'Opened image'
                  : 'Matching axes and units required'
              }
              disabled={!canCompare}
            >
              <option value="reference">Reference</option>
              <option value="mesh">Both</option>
              <option value="delta">Delta</option>
              <option value="magnitude">Absolute Δ</option>
              <option value="percent">Delta %</option>
              <option value="blend">Blend</option>
            </optgroup>
            {family?.overlay && <option value="overlay">Overlay</option>}
          </select>
        )}
        {expanded && (
          <button
            aria-pressed={labels}
            title="Show values on sampled points"
            onClick={() => setLabels(!labels)}
          >
            Values
          </button>
        )}
        {!docked && (
          <>
            <label
              key="corner"
              class="plot-corner"
              title={expanded ? 'Float plot in a corner' : 'Move plot · ' + corners[corner]}
            >
              <svg aria-hidden="true" width="20" height="16" viewBox="0 0 20 16" fill="none">
                <rect
                  x="1"
                  y="2"
                  width="13"
                  height="12"
                  rx="2"
                  stroke="currentColor"
                  stroke-width="1.25"
                />
                <rect
                  x={corner.endsWith('left') ? 3 : 8}
                  y={corner.startsWith('top') ? 4 : 8}
                  width="4"
                  height="4"
                  rx=".6"
                  fill="currentColor"
                />
                <path
                  d="m16 7 1.5 2 1.5-2"
                  stroke="currentColor"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <select
                aria-label="Plot corner"
                value={expanded ? '' : corner}
                onChange={(e) => chooseCorner(e.currentTarget)}
              >
                {expanded && (
                  <option value="" disabled>
                    Float in corner
                  </option>
                )}
                {Object.entries(corners).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <button
              key="fold"
              ref={fold}
              type="button"
              class="plot-fold"
              aria-label={compact ? 'Show plot preview' : 'Minimize plot preview'}
              title={compact ? 'Show plot preview' : 'Minimize plot preview'}
              onClick={togglePreview}
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
              >
                <path d={compact ? 'M1.5 12.5h13M2 10l3.4-4 3 2.1L14 2.5' : 'M3 8h10'} />
              </svg>
              {compact && 'Map plot'}
            </button>
            <button
              key="expand"
              ref={toggle}
              type="button"
              class="plot-toggle"
              aria-expanded={expanded}
              aria-label={expanded ? 'Back to table' : 'Expand map plot'}
              title={expanded ? 'Back to table' : 'Expand map plot'}
              onClick={toggleExpansion}
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
              >
                <path
                  d={
                    expanded
                      ? 'M1.5 5.5h4v-4m9 9h-4v4M5 5 1.5 1.5m9.5 9.5 3.5 3.5'
                      : 'M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4'
                  }
                />
              </svg>
              {expanded && 'Back to table'}
            </button>
          </>
        )}
      </header>
      <canvas
        ref={ref}
        tabIndex={-1}
        hidden={compact}
        aria-label={`Calibration plot. Value axis: ${heightLabel}. Drag to rotate, pinch to zoom or select a point.`}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={release}
        onPointerLeave={() => {
          if (!contacts.current.size) setHover(null)
        }}
        onPointerCancel={release}
        onDblClick={() => {
          setZoom(1)
          setAngle([-0.68, 0.72])
        }}
      />
      <div class="plot-readout">
        {mode === 'blend' && (
          <label class="tb-blend">
            Reference{' '}
            <input
              aria-label="Current weight"
              type="range"
              value={mix}
              min={0}
              max={100}
              onInput={(e) => blend(+e.currentTarget.value)}
            />{' '}
            {mix}% current
          </label>
        )}
        {reading
          ? (mode === 'percent' ? numberLabel(reading.v) : formatValue(reading.m.data, reading.v)) +
            ' ' +
            (mode === 'percent'
              ? '%'
              : reading.m.data.unsupportedEquation
                ? ''
                : (reading.m.data.unit ?? '')) +
            ' · X ' +
            formatValue(reading.m.x, axisValue(s.view, reading.m.x, reading.col, c.delta)) +
            ' · Y ' +
            formatValue(reading.m.y, axisValue(s.view, reading.m.y, reading.r, c.delta))
          : mode === 'percent'
            ? 'Zero reference values omitted'
            : mode === 'mesh'
              ? 'Dashed reference · Solid current'
              : surface
                ? 'Drag to rotate · Pinch-zoom'
                : 'Click to select a cell'}
      </div>
    </section>
  )
}
