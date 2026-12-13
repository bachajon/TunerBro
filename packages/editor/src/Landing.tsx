// SPDX-License-Identifier: AGPL-3.0-or-later
import { useRef, useEffect } from 'preact/hooks'
import { heat } from './heat'
import { drawHeightAxis } from './height-axis'
import { DEMO_NAME } from '../../../fixtures/demo'
import torque from '../../../fixtures/torque-maps.json'

export function SurfaceStudy() {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!
    const draw = () => {
      const bounds = canvas.getBoundingClientRect(),
        w = bounds.width,
        h = bounds.height
      if (!w || !h) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = w * dpr
      canvas.height = h * dpr
      const ctx = canvas.getContext('2d')!
      ctx.scale(dpr, dpr)
      const scale = Math.min(w / 2.05, h / 1.6)
      const xy = (x: number, y: number, z: number) => [
        w * 0.48 + (x * 0.93 - y * 0.8) * scale,
        h * 0.4 + (x * 0.38 + y * 0.48 - z * 0.63) * scale,
      ]
      // A half-turn about the vertical axis puts the last row and column at the far corner.
      const member = torque.members[0]
      const demand = torque.axes[member.x], rpm = torque.axes[member.y]
      const rows = torque.surfaces[member.surface]
      const low = Math.min(...rows.flat()), high = Math.max(...rows.flat())
      const height = (row: number, col: number) => (rows[row][col] - low) / (high - low)
      const value = (x: number, y: number) =>
        height(Math.round((1 - y) * (rpm.length - 1)), Math.round((1 - x) * (demand.length - 1)))
      const line = (ps: number[][], stroke: string, width: number, fill?: string) => {
        ctx.beginPath()
        ps.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
        if (fill) {
          ctx.closePath()
          ctx.fillStyle = fill
          ctx.fill()
        }
        ctx.strokeStyle = stroke
        ctx.lineWidth = width
        ctx.stroke()
      }
      for (let i = 0; i <= 10; i++) {
        line([xy(i / 10, -0.06, 0), xy(i / 10, 1.1, 0)], '#3b465a', 0.7)
        line([xy(-0.08, i / 10, 0), xy(1.1, i / 10, 0)], '#3b465a', 0.7)
      }
      const n = rows.length - 1
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const x = i / n,
            y = j / n,
            step = 1 / n
          const pts = [
            [x, y],
            [x + step, y],
            [x + step, y + step],
            [x, y + step],
          ]
          line(
            pts.map(([a, b]) => xy(a, b, value(a, b))),
            'rgba(16,22,37,.5)',
            0.6,
            heat(value(x + step / 2, y + step / 2), 2).backgroundColor,
          )
        }
      ctx.fillStyle = '#b1bed1'
      ctx.font = '11px ' + getComputedStyle(canvas).getPropertyValue('--mono').trim()
      const [axisX, axisBottom] = xy(0, 1.1, 0)
      const [, axisTop] = xy(0, 1.1, 1)
      drawHeightAxis(ctx, axisX, axisBottom, axisTop, 'Z · Torque (Nm)', '#b1bed1')
      const [x, y] = xy(0.48, 1.18, 0)
      ctx.fillText('Demand %', x - 12, y + 4)
      const [u, v] = xy(1.16, 0.36, 0)
      ctx.fillText('RPM', u - 3, v + 11)

      // Label one actual breakpoint on the same surface that opens in the editor.
      const row = rpm.indexOf(1500), col = 6
      const [px, py] = xy(1 - col / (demand.length - 1), 1 - row / (rpm.length - 1), height(row, col))
      const labelX = w - 18, labelY = Math.max(24, h * 0.16)
      ctx.textAlign = 'right'
      const speed = rpm[row].toLocaleString('en-US') + ' RPM'
      const position = demand[col].toFixed(1) + '% demand'
      const leaderEnd = labelX - Math.max(ctx.measureText(speed).width, ctx.measureText(position).width) - 8
      line([[px, py], [leaderEnd - 9, labelY], [leaderEnd, labelY]], '#d5e1ef', 1)
      ctx.beginPath()
      ctx.arc(px, py, 3.5, 0, Math.PI * 2)
      ctx.fillStyle = '#18202b'
      ctx.fill()
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      ctx.fillStyle = '#eef4fa'
      ctx.fillText(speed, labelX, labelY)
      ctx.fillStyle = '#b1bed1'
      ctx.fillText(position, labelX, labelY + 15)
    }
    const obs = new ResizeObserver(draw)
    obs.observe(canvas)
    draw()
    return () => obs.disconnect()
  }, [])
  return (
    <canvas
      ref={ref}
      aria-label="Torque request in second gear with lock-up engaged. Height shows torque in newton-metres. Highlighted at 1,500 RPM and 11.5% demand."
    />
  )
}
export function Landing({
  embedded,
  licenseUrl,
  onOpen,
  onDemo,
}: {
  embedded?: boolean
  licenseUrl: string
  onOpen: () => void
  onDemo: () => void
}) {
  return (
    <main class="landing">
      <div class="intro">
        <div class="intro-copy">
          <div class="eyebrow">
            <i /> ECU tuning
            {!embedded && (
              <a class="intro-license" href={licenseUrl} rel="license">AGPL-3.0-or-later</a>
            )}
          </div>
          <h1>
            {embedded ? 'Open a calibration' : <>Tune your <em>ECU maps</em></>}
            <span>.</span>
          </h1>
          <p>
            {embedded
              ? 'Open a BIN to edit its maps. Matching definitions load automatically, or you can import your own.'
              : 'A TunerPro alternative that runs in your browser on Windows, macOS and Linux. Open a BIN with its XDF or A2L, tune fuel, ignition or throttle maps, then compare your changes with stock.'}
          </p>
          <div class="hero-actions">
            <button class="primary" onClick={onOpen}>
              <svg
                aria-hidden="true"
                focusable="false"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M3 18V6a2 2 0 0 1 2-2h4l2 3h6a2 2 0 0 1 2 2v2M3 18l3-7h16l-3 8a1.5 1.5 0 0 1-1.4 1H5a2 2 0 0 1-2-2Z" />
              </svg>
              Open BIN file
            </button>
            {!embedded && (
              <>
                <a href="./docs/integration.html">
                  Integration guide <span aria-hidden="true">→</span>
                </a>
                <a
                  href="https://github.com/bachajon/tunerbro"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="TunerBro on GitHub"
                >
                  GitHub <span aria-hidden="true">↗</span>
                </a>
              </>
            )}
          </div>
          <div class="drop-hint">or drop a BIN anywhere here</div>
          <p class="scope-note">
            Export your edited BIN when the tune is ready. Your flashing tool handles checksum correction
            and writes the BIN to the ECU.
          </p>
        </div>
        <button
          class="study"
          aria-label="Open demo"
          title="Open the demo BIN at its second-gear torque map"
          onClick={onDemo}
        >
          <span class="study-head">
            <span>Torque request</span>
            <span class="study-sample">Tacoma · 2nd gear</span>
          </span>
          <SurfaceStudy />
          <span class="study-footer">
            <span class="study-file">
              <strong>{DEMO_NAME}</strong>
              <small>Torque map A · 17 × 17</small>
            </span>
            <span class="demo-open">Open demo</span>
          </span>
        </button>
      </div>
      {!embedded && (
        <>
          <section class="landing-section" aria-labelledby="editor-features">
            <h2 id="editor-features">Tuning features</h2>
            <ul class="feature-list">
              <li>
                <strong>Read the shape of a map</strong> Float a 3D surface over the table or expand
                it to spot steps between adjacent cells.
              </li>
              <li>
                <strong>Edit constants</strong> Find scalar parameters by name and edit them in
                their defined units.
              </li>
              <li>
                <strong>Edit tables</strong> Paste cells from a spreadsheet, smooth a selection or
                adjust it by a percentage.
              </li>
              <li>
                <strong>Copy across a map family</strong> Preview the matching gears or modes and
                apply the whole copy in one edit.
              </li>
              <li>
                <strong>Compare a tune with stock</strong> See which values changed in map units,
                even when the two BINs use different definitions.
              </li>
              <li>
                <strong>Inspect the bytes</strong> Jump between a map and its location in the hex
                view.
              </li>
              <li>
                <strong>Review your changes</strong> Undo or redo edits and inspect the changed byte
                ranges before saving.
              </li>
            </ul>
          </section>
          <section class="landing-section embed-section" aria-labelledby="embed-heading">
            <div>
              <h2 id="embed-heading">Add tuning to your flashing tool</h2>
              <p>
                Ship the editor with your app and load your own XDF, A2L or JSON definitions.
                The tables, floating plots, constants and diffs all work offline.
              </p>
              <p>
                Wire <strong>Send to Write</strong> to your own handler. After the user reviews
                their edits, it receives the filename, original bytes and edited bytes.
              </p>
              <a href="./examples/plain-host/index.html">Try the JavaScript example</a>
            </div>
            <pre><code>{`const editor = Tunerbro.mountTuneEditor(tunePanel, {
  actions: [{
    id: 'write',
    label: 'Send to Write',
    run: stageForWrite,
  }],
})

await editor.open(fileName, binBytes)`}</code></pre>
          </section>
          <section class="landing-section">
            <h2>Supported definitions</h2>
            <div class="format-row">
              <article>
                <h3>XDF</h3>
                <p>Load a TunerPro definition from your device.</p>
              </article>
              <article>
                <h3>A2L</h3>
                <p>Import ASAP2 maps and axes, or convert an XDF to A2L.</p>
              </article>
              <article>
                <h3>Native JSON</h3>
                <p>Keep your custom map layouts and display settings in an editable file.</p>
              </article>
            </div>
          </section>
          <footer class="landing-foot">
            Local processing <i /> Offline capable
            <a class="repo-link" href="https://github.com/bachajon/tunerbro" target="_blank" rel="noopener noreferrer">
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
              </svg>
              GitHub <span aria-hidden="true">↗</span>
            </a>
          </footer>
        </>
      )}
    </main>
  )
}
