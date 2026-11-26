// SPDX-License-Identifier: GPL-3.0-or-later
import { useRef, useEffect } from 'preact/hooks'
import { heat } from './Plot'
import { DEMO_NAME } from '../../../fixtures/demo'
import { responsePercent } from '../../../fixtures/response-shape'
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
      const value = (x: number, y: number) => responsePercent((1 - y) * 29, (1 - x) * 29) / 100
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
      const n = 24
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
      ctx.font = '11px "TB Mono", monospace'
      const [x, y] = xy(0.48, 1.18, 0)
      ctx.fillText('TPS %', x - 12, y + 4)
      const [u, v] = xy(1.16, 0.36, 0)
      ctx.fillText('RPM', u - 3, v + 11)
    }
    const obs = new ResizeObserver(draw)
    obs.observe(canvas)
    document.fonts.addEventListener('loadingdone', draw)
    draw()
    return () => {
      document.fonts.removeEventListener('loadingdone', draw)
      obs.disconnect()
    }
  }, [])
  return (
    <canvas
      ref={ref}
      aria-label="Preview of the demo response map at 30 engine speeds and 30 throttle positions"
    />
  )
}
export function Landing({ onOpen, onDemo }: { onOpen: () => void; onDemo: () => void }) {
  return (
    <main class="landing">
      <div class="intro">
        <div class="intro-copy">
          <div class="eyebrow">
            <i /> Calibration editor
          </div>
          <h1>
            Your calibration
            <br />
            workbench<span>.</span>
          </h1>
          <p>Open a BIN, edit its maps and save your changes on this device.</p>
          <div class="hero-actions">
            <button class="primary" onClick={onOpen}>
              Open BIN file
            </button>
            <a
              href="https://github.com/bachajon/tunerbro"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub <span aria-hidden="true">↗</span>
            </a>
          </div>
          <div class="drop-hint">or drop a BIN anywhere here</div>
          <p class="scope-note">
            TunerBro saves only the bytes you edit. Your flashing tool handles checksum correction
            and writes the BIN to the ECU.
          </p>
        </div>
        <button
          class="study"
          aria-label="Open demo"
          title="Open the demo BIN at its response map"
          onClick={onDemo}
        >
          <span class="study-head">
            <span>Demo BIN</span>
            <span class="study-sample">Synthetic data</span>
          </span>
          <SurfaceStudy />
          <span class="study-footer">
            <span class="study-file">
              <strong>{DEMO_NAME}</strong>
              <small>Response map · 30 × 30</small>
            </span>
            <span class="demo-open">Open demo</span>
          </span>
        </button>
      </div>
      <section class="landing-section" aria-labelledby="editor-features">
        <h2 id="editor-features">Features</h2>
        <ul class="feature-list">
          <li>
            <strong>Explore maps</strong> Search by name, plot curves and rotate 3D surfaces in
            fullscreen.
          </li>
          <li>
            <strong>Edit constants</strong> Find scalar parameters by name and edit them in their
            defined units.
          </li>
          <li>
            <strong>Edit tables</strong> Paste cells from a spreadsheet, smooth a selection or
            adjust it by a percentage.
          </li>
          <li>
            <strong>Copy across a map family</strong> Preview the matching gears or modes and apply
            the whole copy in one edit.
          </li>
          <li>
            <strong>Compare two BINs</strong> See differences in map units, even when the two files
            use different definitions.
          </li>
          <li>
            <strong>Inspect the bytes</strong> Jump between a map and its location in the hex view.
          </li>
          <li>
            <strong>Review your changes</strong> Undo or redo edits and inspect the changed byte
            ranges before saving.
          </li>
        </ul>
      </section>
      <section class="landing-section">
        <h2>Supported definitions</h2>
        <div class="format-row">
          <article>
            <h3>XDF</h3>
            <p>Open TunerPro definitions or use a matching built-in pack.</p>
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
        Local processing <i /> Offline capable <i /> GPL-3.0-or-later
      </footer>
    </main>
  )
}
