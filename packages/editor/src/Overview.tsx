// SPDX-License-Identifier: AGPL-3.0-or-later
import { analysisWorker } from './assets'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { cellOffset, readCell, type MapItem } from '../../core/src'
import type { Controller } from './controller'
import { type Summary } from './analysis'
import { candidateItem, type Candidate, type discover } from './discovery'
import {
  hex,
  download,
  identityNote,
  transferPlan,
  transferCopy,
  type Reference,
} from './local-tools'
import { heat } from './heat'
import { scanStart, scanEnd } from './live-demo'
import { readImage } from './image-formats'

export function Thumbnail({ c, m, plane = 0 }: { c: Controller; m: MapItem; plane?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext('2d')!
    const width = (canvas.width = Math.min(48, m.x.count)),
      height = (canvas.height = Math.min(36, m.y.count))
    const vals: number[] = []
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const r = Math.round((y * (m.y.count - 1)) / Math.max(1, height - 1)),
          col = Math.round((x * (m.x.count - 1)) / Math.max(1, width - 1))
        vals.push(readCell(c.session!.view, m, cellOffset(m, r, col, plane, c.delta)))
      }
    const lo = Math.min(...vals),
      hi = Math.max(...vals)
    vals.forEach((v, i) => {
      ctx.fillStyle = heat((v - lo) / (hi - lo || 1), 2).backgroundColor
      ctx.fillRect(i % width, Math.floor(i / width), 1, 1)
    })
  }, [c.session, c.revision, c.delta, m, plane])
  return <canvas class="tb-thumb" aria-hidden="true" ref={ref} />
}

function MemoryStrip({
  summary: q,
  size,
  jump,
}: {
  summary: Summary
  size: number
  jump: (at: number) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [at, setAt] = useState(0)
  useEffect(() => {
    const canvas = ref.current!,
      ctx = canvas.getContext('2d')!
    const n = (canvas.width = q.coverage.length)
    canvas.height = 56
    for (let i = 0; i < n; i++) {
      const h = Math.min(38, Math.ceil((q.coverage[i] * 38 * n) / size))
      ctx.fillStyle = '#359d88'
      ctx.fillRect(i, 56 - h, 1, h)
      if (q.changes[i]) {
        ctx.fillStyle = '#e69b33'
        ctx.fillRect(i, 0, 1, 14)
      }
    }
  }, [q, size])
  return (
    <div class="tb-strip">
      <div class="tb-line">
        <strong>File coverage</strong>
        <span>Defined regions in green · Changed bytes in amber</span>
        <code>{hex(at)}</code>
      </div>
      <canvas
        ref={ref}
        tabIndex={0}
        role="slider"
        aria-label="File offset preview"
        aria-valuemin={0}
        aria-valuemax={size - 1}
        aria-valuenow={at}
        onPointerMove={(e) =>
          setAt(Math.min(size - 1, Math.floor((size * e.offsetX) / e.currentTarget.clientWidth)))
        }
        onClick={(e) =>
          jump(
            Math.min(
              size - 1,
              Math.max(0, Math.floor((size * e.offsetX) / e.currentTarget.clientWidth)),
            ),
          )
        }
        onKeyDown={(e) => {
          if (e.key === 'Enter') jump(at)
          if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
            e.preventDefault()
            setAt(
              Math.max(
                0,
                Math.min(size - 1, at + (e.key === 'ArrowLeft' ? -1 : 1) * Math.ceil(size / 1024)),
              ),
            )
          }
        }}
      />
      <div class="tb-line">
        <code>0x000000</code>
        <span>Choose a location to inspect its bytes</span>
        <code>{hex(size - 1)}</code>
      </div>
    </div>
  )
}

type Props = {
  c: Controller
  comparison?: Reference
  jump: (n: number, candidate?: MapItem) => void
  open: (m: MapItem) => void
  review: (m: MapItem) => void
  compare: () => void
  project: () => void
}
export function Discover({
  c,
  comparison,
  jump,
  review,
  guided,
}: Pick<Props, 'c' | 'comparison' | 'jump' | 'review'> & { guided?: boolean }) {
  const [shape, setShape] = useState(''),
    [start, from] = useState(guided ? hex(scanStart) : '0'),
    [end, to] = useState(hex(guided ? scanEnd : c.session!.bytes.length))
  const [result, setResult] = useState<ReturnType<typeof discover>>(),
    [error, fail] = useState(''),
    [busy, working] = useState(false)
  const [page, show] = useState(0)
  const worker = useRef<Worker>()
  useEffect(() => () => worker.current?.terminate(), [])
  function scan() {
    if (
      !/^(?:0x)?[0-9a-f]+$/i.test(start) ||
      !/^(?:0x)?[0-9a-f]+$/i.test(end) ||
      (shape && !/^\d+\s*[x×]\s*\d+$/i.test(shape))
    ) {
      fail('Enter hex offsets and a size such as 17×17.')
      return
    }
    worker.current?.terminate()
    const w = (worker.current = analysisWorker(c.assets))
    working(true)
    fail('')
    show(0)
    setResult(undefined)
    w.onmessage = ({ data }) => {
      working(false)
      w.terminate()
      if (data.error) fail(data.error)
      else setResult(data.result)
    }
    w.onerror = (e) => {
      working(false)
      fail(e.message || 'Scan failed')
      w.terminate()
    }
    w.postMessage({
      kind: 'discover',
      bytes: c.session!.bytes,
      start: parseInt(start, 16),
      end: parseInt(end, 16),
      shape: shape ? shape.split(/[x×]/i).map(Number) : undefined,
    })
  }
  useEffect(() => {
    if (guided) scan()
  }, [guided, c.session, c.revision])
  return (
    <section class="tb-discover">
      <p>
        Search 16-bit tables in both byte orders. Results are read-only guesses. Review dimensions,
        axes, scaling and units before creating a definition.
      </p>
      <div class="tb-line">
        <label>
          Start (hex)
          <input value={start} onInput={(e) => from(e.currentTarget.value)} />
        </label>
        <label>
          End (exclusive)
          <input value={end} onInput={(e) => to(e.currentTarget.value)} />
        </label>
        <label>
          Columns × rows
          <input
            value={shape}
            placeholder="Auto"
            onInput={(e) => setShape(e.currentTarget.value)}
          />
        </label>
        <button class="primary" disabled={busy} onClick={scan}>
          Scan tables
        </button>
        {busy && (
          <button
            onClick={() => {
              worker.current?.terminate()
              working(false)
            }}
          >
            Cancel
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <div class="tb-line">
            <strong>
              {result.candidates.length}{' '}
              {result.candidates.length === 1 ? 'candidate' : 'candidates'}
            </strong>
            <span>
              {result.evaluated} windows checked
              {result.limited ? ' · Search limit reached. Narrow the range to inspect more.' : ''}
            </span>
            {result.candidates.length > 12 && (
              <>
                <button disabled={!page} onClick={() => show(page - 1)}>
                  Previous
                </button>
                <button
                  disabled={(page + 1) * 12 >= result.candidates.length}
                  onClick={() => show(page + 1)}
                >
                  Next
                </button>
              </>
            )}
          </div>
          <div class="tb-gallery">
            {result.candidates.slice(page * 12, page * 12 + 12).map((hit: Candidate) => {
              const m = candidateItem(hit, c.delta)
              const ref = comparison?.data ?? c.session!.original
              const stop = hit.offset + hit.cols * hit.rows * 2
              let count = 0
              if (stop <= ref.length)
                for (let i = hit.offset; i < stop; i += 2) {
                  if (ref[i] !== c.session!.bytes[i] || ref[i + 1] !== c.session!.bytes[i + 1])
                    count++
                }
              return (
                <article key={hit.offset}>
                  <Thumbnail c={c} m={m} />
                  <strong>
                    {hit.cols} × {hit.rows} · {hit.signed ? 'i' : 'u'}16 {hit.big ? 'BE' : 'LE'}
                  </strong>
                  <span>
                    {hit.header
                      ? 'Header + rising axes'
                      : hit.score >= 85
                        ? 'Regular surface'
                        : 'Potential surface'}{' '}
                    · Score {hit.score}/100
                  </span>
                  {stop <= ref.length && (
                    <span>
                      {count} differing {count === 1 ? 'cell' : 'cells'} at these offsets
                    </span>
                  )}
                  <div class="tb-line">
                    <button onClick={() => jump(hit.offset, m)}>
                      View waveform · {hex(hit.offset)}
                    </button>
                    <button onClick={() => review(m)}>Review definition</button>
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
function Transfer({ c, comparison }: Props) {
  const s = c.session!,
    source = comparison?.data ?? s.original
  const [plan, setPlan] = useState<{
    name: string
    bytes: Uint8Array
    zones: ReturnType<typeof transferPlan>
  }>()
  const [error, fail] = useState(''),
    [confirmed, confirm] = useState(false)
  const ticket = useRef(0)
  useEffect(() => {
    ticket.current++
    setPlan(undefined)
    confirm(false)
  }, [source, s])
  const ready = plan?.zones.filter((z) => z.state === 'ready').length
  return (
    <section>
      <p>
        Use <b>{comparison?.name ?? 'the original BIN'}</b> as the baseline. Copy differences in{' '}
        <b>{c.name} (current)</b> onto a separate matching target. The output is a new BIN.
        Conflicting regions stay untouched.
      </p>
      <div class="tb-line">
        <label>
          Target BIN{' '}
          <input
            type="file"
            accept=".bin,.rom,.ori,.mod"
            onChange={async (e) => {
              const f = e.currentTarget.files?.[0]
              if (!f) return
              e.currentTarget.value = ''
              setPlan(undefined)
              fail('')
              confirm(false)
              try {
                const token = ++ticket.current
                const { bytes } = await readImage(f)
                if (token !== ticket.current) return
                const zones = transferPlan(source, s.bytes, bytes)
                setPlan({ name: f.name, bytes, zones })
              } catch (err) {
                fail((err as Error).message)
              }
            }}
          />
        </label>
      </div>
      {error && <p role="alert">{error}</p>}
      {plan && (
        <>
          <h3>{plan.name}</h3>
          <p>
            {ready} ready · {plan.zones.filter((z) => z.state === 'already applied').length} already
            applied · {plan.zones.filter((z) => z.state === 'conflict').length} conflicts
          </p>
          <div class="tb-zones">
            {plan.zones.map((z) => (
              <div key={z.start}>
                <code>
                  {hex(z.start)} – {hex(z.end - 1)}
                </code>{' '}
                {z.state}
              </div>
            ))}
          </div>
          <div class="tb-line">
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => confirm(e.currentTarget.checked)}
              />{' '}
              I reviewed the target and regions. My flashing tool handles checksums.
            </label>
            <button
              class="primary"
              disabled={!ready || !confirmed}
              onClick={() =>
                download(
                  transferCopy(source, s.bytes, plan.bytes),
                  plan.name.replace(/\.[^.]+$/, '') + '-merged.bin',
                )
              }
            >
              Download merged copy
            </button>
          </div>
        </>
      )}
    </section>
  )
}
export function Overview(props: Props) {
  const { c, comparison, jump, open } = props,
    s = c.session!,
    items = c.pack.items
  const [panel, setPanel] = useState('Maps'),
    [sort, setSort] = useState('Changes'),
    [only, setOnly] = useState(false)
  const [summary, setSummary] = useState<Summary>(),
    [error, fail] = useState(''),
    [page, show] = useState(0)
  const [query, setQuery] = useState(''),
    [refresh, reload] = useState(0)
  useEffect(() => {
    const w = analysisWorker(c.assets)
    setSummary(undefined)
    fail('')
    show(0)
    w.onmessage = ({ data }) => {
      if (data.error) fail(data.error)
      else setSummary(data.result)
      w.terminate()
    }
    w.onerror = (e) => {
      fail(e.message || 'Analysis failed')
      w.terminate()
    }
    w.postMessage({
      kind: 'overview',
      current: s.bytes,
      reference: comparison?.data ?? s.original,
      items,
      delta: c.delta,
      external: !!comparison,
      referenceItems: comparison?.items,
      referenceDelta: comparison?.delta ?? c.delta,
    })
    return () => w.terminate()
  }, [s, c.revision, items, c.delta, comparison, refresh])
  const stats = useMemo(() => new Map(summary?.stats.map((m) => [m.index, m])), [summary])
  const shown = useMemo(
    () =>
      items
        .map((m, i) => ({ m, info: stats.get(i) }))
        .filter(
          ({ m, info }) => (!only || info) && m.name.toLowerCase().includes(query.toLowerCase()),
        )
        .sort((a, b) =>
          sort === 'Address'
            ? a.m.data.offset - b.m.data.offset
            : sort === 'Size'
              ? b.m.x.count * b.m.y.count - a.m.x.count * a.m.y.count
              : sort === 'Peak change'
                ? (b.info?.peak ?? 0) - (a.info?.peak ?? 0)
                : (b.info?.count ?? 0) - (a.info?.count ?? 0),
        ),
    [items, stats, sort, query, only],
  )
  const q = summary,
    n = s.bytes.length
  function report() {
    if (!q) return
    const lines = [
      'TunerBro · ' + c.name,
      'Reference: ' + (comparison?.name ?? 'Opened image'),
      c.isDemo ? 'Synthetic demo' : (q.identity.platform ?? 'Unknown ECU'),
      ...q.identity.references.map((v) => v.label + ' @ ' + hex(v.at)),
      comparison ? identityNote(c.d, comparison.d) : '',
      ...(q.peerHints?.references ?? []).map((v) => 'Reference ' + v.label + ' @ ' + hex(v.at)),
      q.comparable
        ? q.changed +
          ' changed bytes in ' +
          q.regions +
          ' ranges, ' +
          q.unknown +
          ' outside definitions, ' +
          (100 - (100 * q.changed) / n).toFixed(3) +
          '% similar'
        : 'Byte comparison unavailable',
      q.covered + ' of ' + n + ' bytes defined',
      ...q.stats.map((v) => {
        const m = items[v.index]
        return [
          m.name,
          hex(m.data.offset + c.delta),
          v.up + ' up',
          v.down + ' down',
          v.axes + ' axis changes',
          'Mean absolute change ' + v.mean.toFixed(3),
          'Peak ' + v.peak.toFixed(3),
          m.data.unit ?? '',
        ].join(' · ')
      }),
      ...q.issues.map((i) => i.name + ' · ' + i.reason),
    ]
    download(lines.join('\n'), c.name + '-comparison.txt')
  }
  return (
    <section class="tb-overview" aria-label="Calibration overview">
      <div class="tb-line">
        <h2>
          {c.isDemo
            ? 'Demo calibration'
            : (q?.identity.platform ?? c.d?.platformId ?? 'Calibration overview')}
        </h2>
        <button onClick={() => reload(refresh + 1)}>Re-analyze</button>
        <button onClick={props.compare}>Choose reference</button>
        <button onClick={report} disabled={!q}>
          Export report
        </button>
        <button class="primary" onClick={props.project}>
          Save project
        </button>
      </div>
      {comparison && (
        <p class="notice">
          {comparison.name} · {identityNote(c.d, comparison.d)} · Byte statistics compare file
          offsets.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!q && !error && <p role="status">Analyzing local image…</p>}
      {q && (
        <>
          <div class="tb-line">
            {q.identity.references.length > 0 && <span>Identifier hints</span>}
            {q.identity.references.map((v) => (
              <button key={v.at} onClick={() => jump(v.at)}>
                {v.label} · {hex(v.at)}
              </button>
            ))}
          </div>
          {q.peerHints && (
            <details>
              <summary>Reference identifiers · {q.peerHints.platform ?? 'Unconfirmed ECU'}</summary>
              {q.peerHints.references.map((hint) => (
                <p>
                  {hint.label} · <code>{hex(hint.at)}</code>
                </p>
              ))}
              {!q.peerHints.references.length && <p>No recognizable identifiers.</p>}
            </details>
          )}
          <div class="tb-metrics">
            <div>
              Definition coverage<strong>{((100 * q.covered) / n).toFixed(2)}%</strong>
              {q.known} defined · {items.length - q.known} scanned
            </div>
            <div>
              Changed bytes<strong>{q.comparable ? q.changed.toLocaleString() : '—'}</strong>
              {q.comparable
                ? q.unknown.toLocaleString() + ' outside definitions'
                : 'Different file lengths'}
            </div>
            <div>
              Changed items<strong>{q.stats.length}</strong>
              {q.stats.filter((x) => x.up).length} with increases ·{' '}
              {q.stats.filter((x) => x.down).length} with decreases
            </div>
            <div>
              Byte similarity
              <strong>{q.comparable ? (100 - (100 * q.changed) / n).toFixed(3) + '%' : '—'}</strong>
              vs. {comparison?.name ?? 'opened image'}
            </div>
          </div>
          <MemoryStrip summary={q} size={n} jump={jump} />
          {q.regions > 0 && (
            <details>
              <summary>
                {q.regions} changed byte ranges
                {q.mean
                  ? ' · Mean absolute cell change ' + q.mean.value.toFixed(3) + ' ' + q.mean.unit
                  : ''}
              </summary>
              <div class="tb-line tb-zones">
                {q.ranges.map((r) => (
                  <button onClick={() => jump(r.start)}>
                    {hex(r.start)} – {hex(r.end - 1)} · {r.end - r.start} bytes
                  </button>
                ))}
              </div>
              {q.regions > q.ranges.length && (
                <p>Showing the first 40 ranges. Use Next diff in Hex to visit every change.</p>
              )}
            </details>
          )}
          {q.issues.length > 0 && (
            <details>
              <summary>{q.issues.length} comparison notes</summary>
              {q.issues.slice(0, 20).map((i) => (
                <p>
                  {i.name} · {i.reason}
                </p>
              ))}
              <p>Export the report for all notes.</p>
            </details>
          )}
        </>
      )}
      <div class="tb-line tb-switch">
        {['Maps', 'Discover', 'Transfer edits'].map((t) => (
          <button aria-pressed={panel === t} onClick={() => setPanel(t)}>
            {t}
          </button>
        ))}
      </div>
      {panel === 'Discover' ? (
        <Discover key={c.revision + '-' + refresh} {...props} />
      ) : panel === 'Transfer edits' ? (
        <Transfer key={c.revision + '-' + refresh + '-' + comparison?.name} {...props} />
      ) : (
        <>
          <div class="tb-line">
            <input
              type="search"
              aria-label="Search map previews"
              placeholder="Filter maps…"
              value={query}
              onInput={(e) => {
                setQuery(e.currentTarget.value)
                show(0)
              }}
            />
            <select
              aria-label="Sort map previews"
              value={sort}
              onChange={(e) => {
                setSort(e.currentTarget.value)
                show(0)
              }}
            >
              {['Changes', 'Peak change', 'Size', 'Address'].map((t) => (
                <option>{t}</option>
              ))}
            </select>
            <label>
              <input
                type="checkbox"
                checked={only}
                onChange={(e) => {
                  setOnly(e.currentTarget.checked)
                  show(0)
                }}
              />{' '}
              Changed only
            </label>
            <span>{shown.length} items</span>
            <button disabled={!page} onClick={() => show(page - 1)}>
              Previous
            </button>
            <button disabled={(page + 1) * 24 >= shown.length} onClick={() => show(page + 1)}>
              Next
            </button>
          </div>
          {!shown.length && (
            <p>
              {items.length
                ? 'No matches.'
                : 'Load a definition or use Discover to inspect possible tables.'}
            </p>
          )}
          <div class="tb-gallery">
            {shown.slice(page * 24, page * 24 + 24).map(({ m, info }) => (
              <button key={m.id} onClick={() => open(m)}>
                <Thumbnail c={c} m={m} />
                <strong>{m.name}</strong>
                <code>
                  {hex(m.data.offset + c.delta)} · {m.x.count} × {m.y.count}
                </code>
                {info && (
                  <span>
                    ↑ {info.up} &nbsp; ↓ {info.down} · Mean |Δ| {+info.mean.toFixed(3)} · Peak |Δ|{' '}
                    {+info.peak.toFixed(3)} {m.data.unit}
                  </span>
                )}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
