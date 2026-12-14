// SPDX-License-Identifier: AGPL-3.0-or-later
import { useRef, useEffect } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { heat } from './heat'
import { drawHeightAxis } from './height-axis'
import { DEMO_NAME } from '../../../fixtures/demo'
import torque from '../../../fixtures/torque-maps.json' with { type: 'json' }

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
      const demand = torque.axes[member.x],
        rpm = torque.axes[member.y]
      const rows = torque.surfaces[member.surface]
      const low = Math.min(...rows.flat()),
        high = Math.max(...rows.flat())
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
      const row = rpm.indexOf(1500),
        col = 6
      const [px, py] = xy(
        1 - col / (demand.length - 1),
        1 - row / (rpm.length - 1),
        height(row, col),
      )
      const labelX = w - 18,
        labelY = Math.max(24, h * 0.16)
      ctx.textAlign = 'right'
      const speed = rpm[row].toLocaleString('en-US') + ' RPM'
      const position = demand[col].toFixed(1) + '% demand'
      const leaderEnd =
        labelX - Math.max(ctx.measureText(speed).width, ctx.measureText(position).width) - 8
      line(
        [
          [px, py],
          [leaderEnd - 9, labelY],
          [leaderEnd, labelY],
        ],
        '#d5e1ef',
        1,
      )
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
function OpenBin({ onOpen }: { onOpen: () => void }) {
  return (
    <button class="primary" onClick={onOpen}>
      <svg
        aria-hidden="true"
        width="19"
        height="19"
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
  )
}

export const tourViews = {
  maps: [
    'Table',
    'The gold corners mark edited cells. Select a range and try +%, then check Diffs.',
  ],
  plot: [
    '3D plot',
    'Drag to rotate. Switch the plot type to Both, Delta or Blend to compare with stock.',
  ],
  overview: [
    'Overview',
    'Explore map coverage and changed regions. Select a thumbnail to edit that map.',
  ],
  discover: [
    'Discover',
    'Inspect the unlabelled 17 × 17 sample. Review the axes before saving a definition.',
  ],
  hex: [
    'Hex + waveform',
    'Pick a point to inspect its bytes and the matching map cell. Double-click a mapped byte to edit it.',
  ],
  changes: [
    'Diffs',
    'Compare each changed value with stock. Select a coordinate to jump to that cell.',
  ],
  constants: ['Constants', 'Edit a scalar in its display units, then review the result in Diffs.'],
} as const
export type TourView = keyof typeof tourViews
export interface TourControls {
  message: string
  view: TourView
  choose: (view: TourView) => void
  undo: () => void
  redo: () => void
  canUndo: boolean
  canRedo: boolean
  reset: () => void
  stock: () => void
  project: () => void
  changed: number
  cells: number
}
function Walkthrough({
  onDemo,
  onOpen,
  onOpenSet,
  controls: t,
  children,
}: {
  onDemo: () => void
  onOpen: () => void
  onOpenSet: () => void
  controls: TourControls
  children: ComponentChildren
}) {
  return (
    <section class="tour-stage" aria-label="Interactive TunerBro demo">
      <div class="tour-intro">
        <div class="tour-caption">
          <div class="tour-label">Open-source ECU editor</div>
          <h1>
            Tune your{' '}
            <em>
              ECU maps<span>.</span>
            </em>
          </h1>
          <p>
            A TunerPro alternative that runs in your browser. Try the live demo or open a BIN with
            your own XDF or A2L.
          </p>
        </div>
        <div class="tour-entry">
          <div class="hero-actions">
            <OpenBin onOpen={onOpen} />
            <button title="Continue this session in the full editor" onClick={onDemo}>
              Open demo <span aria-hidden="true">↗</span>
            </button>
          </div>
          <div class="drop-hint">
            <button onClick={onOpenSet}>Open BIN with definition</button> or drop files here
          </div>
        </div>
      </div>
      <div class="live-editor">
        <div class="demo-title">
          <strong>
            <i />
            Live demo
          </strong>
          <span>Tacoma · Sample calibration</span>
          <span class="demo-count" aria-live="polite">
            {t.changed
              ? t.cells +
                ' changed ' +
                (t.cells === 1 ? 'cell' : 'cells') +
                ' · ' +
                t.changed +
                ' B'
              : 'Stock values'}
          </span>
          <div class="demo-actions">
            <button title="Open an unedited sample in the full editor" onClick={t.stock}>
              Start from stock
            </button>
            <button onClick={t.reset}>Reset demo</button>
            {t.view !== 'overview' && <button onClick={t.project}>Save project</button>}
          </div>
        </div>
        <div class="demo-nav">
          <nav aria-label="Live demo views" role="tablist">
            {(Object.keys(tourViews) as TourView[]).map((key) => (
              <button
                type="button"
                key={key}
                role="tab"
                aria-selected={t.view === key}
                onClick={() => t.choose(key)}
              >
                {tourViews[key][0]}
              </button>
            ))}
          </nav>
          <div class="history">
            <button onClick={t.undo} disabled={!t.canUndo}>
              ↶ Undo
            </button>
            <button onClick={t.redo} disabled={!t.canRedo}>
              ↷ Redo
            </button>
          </div>
        </div>
        <p key={t.view} class="demo-hint">
          {tourViews[t.view][1]}
          {t.message && (
            <span role="status" class="demo-log">
              {t.message}
            </span>
          )}
        </p>
        <div class="demo-body" role="tabpanel" aria-label={tourViews[t.view][0]}>
          {children}
        </div>
      </div>
    </section>
  )
}

export function Landing({
  controls,
  children,
  embedded,
  licenseUrl,
  onOpen,
  onOpenSet,
  onDemo,
}: {
  controls?: TourControls
  children?: ComponentChildren
  embedded?: boolean
  licenseUrl: string
  onOpen: () => void
  onOpenSet: () => void
  onDemo: () => void
}) {
  return (
    <main class={embedded ? 'landing' : 'tour'}>
      {embedded ? (
        <div class="intro">
          <div class="intro-copy">
            <div class="eyebrow">
              <i /> ECU tuning
            </div>
            <h1>
              Open a calibration
              <span>.</span>
            </h1>
            <p>
              Open a BIN to edit its maps. Matching definitions load automatically, or you can
              import your own.
            </p>
            <div class="hero-actions">
              <OpenBin onOpen={onOpen} />
            </div>
            <div class="drop-hint">or drop a BIN, HEX, S-record or .tbr project here</div>
            <p class="scope-note">
              Export your edited BIN when the tune is ready. Your flashing tool handles checksum
              correction and writes the BIN to the ECU.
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
      ) : (
        <>
          {controls && (
            <Walkthrough controls={controls} onOpen={onOpen} onOpenSet={onOpenSet} onDemo={onDemo}>
              {children}
            </Walkthrough>
          )}
          <div class="tour-info">
            <section class="landing-section tour-features" aria-labelledby="editor-features">
              <div>
                <div class="tour-label">Tuning features</div>
                <h2 id="editor-features">Inside the editor</h2>
                <p class="scope-note">
                  Export your edited BIN when the tune is ready. Your flashing tool handles checksum
                  correction and writes the BIN to the ECU.
                </p>
              </div>
              <div class="feature-guide">
                {[
                  [
                    'Maps and tables',
                    'Float a 3D surface over the table or expand it to spot steps between cells. Paste a spreadsheet range, smooth a selection or adjust it by a percentage.',
                  ],
                  [
                    'Constants',
                    'Find scalar parameters by name and edit them in the units specified by your definition.',
                  ],
                  [
                    'Map families',
                    'Preview matching gears or modes and copy a map across the family in one edit.',
                  ],
                  [
                    'Stock comparison',
                    'Compare values in map units, even when the two BINs use different definitions.',
                  ],
                  [
                    'Hex view',
                    'Inspect bytes, a linked 3D map and the waveform together. Search, replace or bookmark a range.',
                  ],
                  [
                    'Overview and discovery',
                    'See changed regions, export a comparison report or review suggested tables before adding them to your definition.',
                  ],
                  [
                    'Offline projects',
                    'Save the original, your edits, definitions, reference and notes in a single .tbr file. Open it here to continue.',
                  ],
                  [
                    'Change history',
                    'Undo or redo edits and review changed byte ranges before saving.',
                  ],
                ].map(([name, description], index) => (
                  <details key={name} open={index === 0}>
                    <summary>{name}</summary>
                    <p>{description}</p>
                  </details>
                ))}
              </div>
            </section>
            <section class="landing-section embed-section" aria-labelledby="embed-heading">
              <div>
                <div class="tour-label">For developers</div>
                <h2 id="embed-heading">Add tuning to your flashing tool</h2>
                <p>
                  Ship the editor with your app and load your own XDF, A2L or JSON definitions. The
                  tables, floating plots, constants and diffs all work offline.
                </p>
                <p>
                  Wire <strong>Send to Write</strong> to your own handler. After the user reviews
                  their edits, it receives the filename, original bytes and edited bytes.
                </p>
                <a href="./examples/plain-host/index.html">Try the JavaScript example</a>
              </div>
              <pre>
                <code>{`import * as TunerBro from './embed/editor.js'

const editor = TunerBro.mountTuneEditor(tunePanel, {
  actions: [{
    id: 'write',
    label: 'Send to Write',
    run: stageForWrite,
  }],
})

await editor.open(fileName, binBytes)`}</code>
              </pre>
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
              <a href={licenseUrl} rel="license">
                AGPL-3.0-or-later
              </a>
              <a
                class="repo-link"
                href="https://github.com/bachajon/tunerbro"
                target="_blank"
                rel="noopener noreferrer"
              >
                <svg
                  aria-hidden="true"
                  width="16"
                  height="16"
                  viewBox="0 0 16 16"
                  fill="currentColor"
                >
                  <path d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656" />
                </svg>
                GitHub <span aria-hidden="true">↗</span>
              </a>
            </footer>
          </div>
        </>
      )}
    </main>
  )
}
