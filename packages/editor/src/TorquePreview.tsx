// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'preact/hooks'
import { demand, rpm, values, selected, delta } from './torque-sample'
import { drawHeightAxis } from './height-axis'

const low = Math.min(...values.flat())
const span = Math.max(...values.flat()) - low
const clamp = (n: number) => Math.max(0, Math.min(1, n))
const reference = { row: 6, col: 9 }
const stock = values[reference.row][reference.col]

type Point = [number, number]
type Probe = { row: number; col: number }
type Scene = { angle: number; lift: number; flat: number; change: number }

function draw(canvas: HTMLCanvasElement, scene: Scene, probe: Probe) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight
  if (!w || !h) return
  const dpr = Math.min(devicePixelRatio, 2)
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  const { angle, lift, flat, change } = scene
  const cos = Math.cos(angle),
    sin = Math.sin(angle)
  const width = Math.min((w * 0.9) / (cos + sin), h * 0.99)
  const depth = 0.35 + flat * 0.48
  const rise = Math.min(h * 0.45, width * 0.52) * lift
  const floor = h / 2 + rise * 0.47
  const last = values.length - 1
  const z = (r: number, c: number) => (values[r][c] + delta(r, c, change) - low) / span
  const xy = (r: number, c: number, value = 0): Point => {
    const x = c / last - 0.5,
      y = r / last - 0.5
    return [
      w / 2 + width * (cos * x + sin * y),
      floor + width * depth * (cos * y - sin * x) - value * rise,
    ]
  }
  const path = (points: Point[], color: string, weight: number, fill?: string | CanvasGradient) => {
    ctx.beginPath()
    for (const [x, y] of points) ctx.lineTo(x, y)
    if (fill) {
      ctx.closePath()
      ctx.fillStyle = fill
      ctx.fill()
    }
    ctx.lineWidth = weight
    ctx.strokeStyle = color
    ctx.stroke()
  }
  const dot = ([x, y]: Point, radius: number, color: string) => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }
  const grid = values.map((row, r) => row.map((_, c) => xy(r, c, z(r, c))))
  const font = w < 450 ? 9 : 11
  ctx.font = font + 'px ui-monospace, monospace'
  ctx.textAlign = 'center'
  for (let i = 0; i <= last; i++) {
    const color = i % 4 ? '#679cff25' : '#81b3ff55'
    path([xy(i, 0), xy(i, last)], color, 0.8)
    path([xy(0, i), xy(last, i)], color, 0.8)
    if (i % 4 === 0) {
      dot(xy(i, 0), 1.6, '#87bfff')
      dot(xy(last, i), 1.6, '#87bfff')
    }
  }
  const axis = '#a1badb'
  const [left, bottom] = xy(0, 0)
  drawHeightAxis(ctx, left, bottom, bottom - rise, 'Z · Torque (Nm)', axis, '#709acf99')
  ctx.fillStyle = axis
  const label = (point: Point, text: string, rotation: number) => {
    ctx.save()
    ctx.translate(point[0], point[1] + 18)
    ctx.rotate(rotation)
    ctx.fillText(text, 0, 0)
    ctx.restore()
  }
  label(xy(8, 0), 'RPM', Math.atan2(cos * depth, sin))
  label(xy(last, 8), 'Demand %', -Math.atan2(sin * depth, cos))

  // Back to front. The camera stays in one quadrant, so the draw order is fixed.
  for (let r = 0; r < last; r++) {
    for (let c = last; c > 0; c--) {
      const t = clamp((z(r, c) + z(r + 1, c) + z(r + 1, c - 1) + z(r, c - 1)) / 4)
      const hue = 243 - t * 59
      const edited = change && selected(r, c)
      const color = edited ? (change > 0 ? '#ffb34f' : '#7194ff') : 'hsl(' + hue + ' 98% 70% / .88)'
      const fill = edited
        ? change > 0
          ? '#ce761c'
          : '#4736cf'
        : 'hsl(' + hue + ' 96% ' + (19 + t * 25) + '% / .89)'
      path([grid[r][c], grid[r + 1][c], grid[r + 1][c - 1], grid[r][c - 1]], color, 0.85, fill)
    }
  }
  const skirt = (r: number, c: number, nextR: number, nextC: number) => {
    const p = grid[r][c],
      q = grid[nextR][nextC]
    const end = xy(r, c)
    const shade = ctx.createLinearGradient(0, p[1], 0, end[1])
    shade.addColorStop(0, '#1268f888')
    shade.addColorStop(1, '#1268f803')
    path([p, q, xy(nextR, nextC), end], '#439dff35', 0.7, shade)
    path([p, q], '#66cfff', 1.3)
  }
  for (let i = 0; i < last; i++) {
    skirt(i, 0, i + 1, 0)
    skirt(last, i, last, i + 1)
  }
  for (let r = 0; r <= last; r += 2)
    for (let c = 0; c <= last; c += 2) dot(grid[r][c], 1.25, '#d3f9ffbb')

  const { row, col } = probe
  const [px, py] = grid[row][col]
  const boxW = w < 450 ? 128 : 163,
    boxH = w < 450 ? 44 : 54
  const bx = px > w * 0.55 ? Math.max(4, px - boxW - 30) : Math.min(w - boxW - 4, px + 30)
  const by = Math.max(4, py - boxH - h * 0.13)
  ctx.setLineDash([4, 4])
  path([xy(row, col), [px, py]], '#d2efff99', 1)
  ctx.setLineDash([])
  path(
    [
      [px, py],
      [px, by + boxH / 2],
      [bx + boxW / 2, by + boxH / 2],
    ],
    '#dcf7ff',
    1,
  )
  dot([px, py], 10, '#fff4')
  dot([px, py], 5, '#fff')
  dot([px, py], 2.7, '#006aff')
  ctx.beginPath()
  ctx.roundRect(bx, by, boxW, boxH, 8)
  ctx.fillStyle = '#071526f7'
  ctx.fill()
  ctx.strokeStyle = '#5386bc'
  ctx.stroke()
  ctx.fillStyle = '#effaff'
  ctx.font = '600 ' + (font + 5) + 'px ui-monospace, monospace'
  ctx.fillText(
    (values[row][col] + delta(row, col, change)).toFixed(1) + ' Nm',
    bx + boxW / 2,
    by + boxH * 0.43,
  )
  ctx.fillStyle = '#9fc6f3'
  ctx.font = font + 'px ui-monospace, monospace'
  ctx.fillText(
    rpm[row].toLocaleString('en-US') + ' RPM · ' + demand[col].toFixed(1) + '%',
    bx + boxW / 2,
    by + boxH * 0.78,
  )
  return grid
}

export function TorquePreview({
  step,
  percent,
  progress,
}: {
  step: number
  percent: number
  progress: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [probe, setProbe] = useState(reference)
  const grid = useRef<Point[][]>()
  const scene = useRef<Scene>({ angle: 1.06, lift: 0, flat: 0, change: 0 })
  const [turn, setTurn] = useState(0)
  const position = step === 2 ? reference : probe
  const point = useRef(position)
  const yaw =
    step === 1
      ? 0.04
      : Math.max(0.24, Math.min(1.14, (step === 2 ? 0.52 : 0.81) + turn - (progress - step) * 0.48))
  const adjustment = step === 2 ? percent : 0
  const current = values[position.row][position.col] + delta(position.row, position.col, adjustment)

  // Keep inspecting a point independent of the camera animation.
  useEffect(() => {
    const canvas = ref.current!
    const observer = new ResizeObserver(() => {
      grid.current = draw(canvas, scene.current, point.current)
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    point.current = position
    grid.current = draw(ref.current!, scene.current, position)
  }, [position])

  useEffect(() => {
    const canvas = ref.current!
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const from = { ...scene.current }
    const target = {
      angle: yaw,
      lift: step === 1 ? 0 : 1,
      flat: step === 1 ? 1 : 0,
      change: adjustment,
    }
    const duration = Math.abs(from.lift - target.lift) > 0.1 ? 650 : 130
    const start = performance.now()
    let frame = 0
    const keys = Object.keys(target) as (keyof Scene)[]
    const animate = (now: number) => {
      const elapsed = media.matches ? 1 : clamp((now - start) / duration)
      const mix = 1 - (1 - elapsed) ** 3
      for (const key of keys) scene.current[key] = from[key] + (target[key] - from[key]) * mix
      grid.current = draw(canvas, scene.current, point.current)
      if (elapsed < 1) frame = requestAnimationFrame(animate)
    }
    if (media.matches) animate(start)
    else if (keys.some((key) => from[key] !== target[key])) frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [yaw, step, adjustment])

  function inspect(x: number, y: number) {
    let best = 42
    let pick = probe
    grid.current?.forEach((row, r) =>
      row.forEach(([px, py], c) => {
        const distance = Math.hypot(px - x, py - y)
        if (distance < best) {
          best = distance
          pick = { row: r, col: c }
        }
      }),
    )
    if (probe.row !== pick.row || probe.col !== pick.col) setProbe(pick)
  }
  const diff = current - stock
  return (
    <div class="torque-preview" data-step={step}>
      <canvas
        ref={ref}
        tabIndex={step === 0 ? 0 : -1}
        aria-hidden={step === 1}
        aria-label={
          'Torque request, second gear. ' +
          rpm[position.row] +
          ' RPM, ' +
          demand[position.col].toFixed(1) +
          '% demand, ' +
          current.toFixed(1) +
          ' Nm.' +
          (step === 0 ? ' Use arrow keys to inspect values.' : '')
        }
        onPointerMove={(e) => {
          if (step !== 0) return
          const rect = e.currentTarget.getBoundingClientRect()
          inspect(e.clientX - rect.left, e.clientY - rect.top)
        }}
        onPointerDown={(e) => {
          if (step === 0) inspect(e.offsetX, e.offsetY)
        }}
        onKeyDown={(e) => {
          if (step !== 0) return
          let { row, col } = probe
          switch (e.key) {
            case 'ArrowLeft':
              col--
              break
            case 'ArrowRight':
              col++
              break
            case 'ArrowDown':
              row++
              break
            case 'ArrowUp':
              row--
              break
            default:
              return
          }
          e.preventDefault()
          setProbe({
            row: Math.max(0, Math.min(row, rpm.length - 1)),
            col: Math.max(0, Math.min(col, demand.length - 1)),
          })
        }}
      />
      {step === 1 && (
        <div class="sample-table">
          <table aria-label="Torque preview in Nm">
            <thead>
              <tr>
                <th>RPM / %</th>
                {demand.slice(6, 13).map((v) => (
                  <th key={v}>{v.toFixed(1)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {values.slice(3, 11).map((row, i) => (
                <tr key={rpm[i + 3]}>
                  <th>{rpm[i + 3]}</th>
                  {row.slice(6, 13).map((v, j) => {
                    const d = delta(i + 3, j + 6, percent)
                    return (
                      <td
                        key={j}
                        class={selected(i + 3, j + 6) ? 'sample-selection' : ''}
                        style={{
                          backgroundColor:
                            'hsl(' +
                            (235 - (48 * (v - low)) / span) +
                            ' 84% ' +
                            (15 + (22 * (v - low)) / span) +
                            '%)',
                        }}
                      >
                        {(v + d).toFixed(1)}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div class="map-tools">
        {step === 0 ? (
          <>
            <span>Tacoma · 2nd gear</span>
            <label>
              Rotate
              <input
                type="range"
                min="-30"
                max="30"
                value={Math.round(turn * 100)}
                aria-label="Rotate torque map"
                onInput={(e) => setTurn(+e.currentTarget.value / 100)}
              />
            </label>
          </>
        ) : step === 1 ? (
          <span>12 cells selected · Torque (Nm)</span>
        ) : (
          <span>
            Stock {stock.toFixed(1)} Nm &nbsp; → &nbsp; {current.toFixed(1)} Nm (
            {diff > 0 ? '+' : ''}
            {diff.toFixed(1)})
          </span>
        )}
      </div>
    </div>
  )
}
