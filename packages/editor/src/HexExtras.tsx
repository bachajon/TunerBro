// SPDX-License-Identifier: AGPL-3.0-or-later
import { analysisWorker } from './assets'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { MapItem } from '../../core/src'
import type { Controller } from './controller'
import {
  cellAt,
  editPattern,
  hex,
  findBytes,
  nextDifference,
  parsePattern,
  type Mark,
  type Reference,
} from './local-tools'
import { extent } from './analysis'
import { Thumbnail } from './Overview'
import type { WaveRequest } from './waveform'

interface Props {
  c: Controller
  comparison?: Reference
  at: number
  lo: number
  hi: number
  owner?: MapItem
  go: (at: number, end?: number) => void
  marks: Mark[]
  onMarks: (m: Mark[]) => void
  detail: string
  below: boolean
  paired: boolean
  pair: () => void
}
function Wave({ c, comparison, at, go }: Props) {
  const s = c.session!,
    n = s.bytes.length
  const [step, setStep] = useState(n < 2 ? 1 : 2),
    [little, le] = useState(true),
    [signed, sign] = useState(false)
  const [span, resize] = useState(c.preview ? Math.min(640, n) : n),
    [center, pan] = useState(c.preview ? at : Math.floor(n / 2)),
    [overlay, toggle] = useState(true)
  const [error, fail] = useState(''),
    [plot, setPlot] = useState<Float64Array[]>()
  const worker = useRef<Worker>(),
    seq = useRef(0),
    chart = useRef<HTMLCanvasElement>(null),
    mini = useRef<HTMLCanvasElement>(null)
  const miniValues = useRef<Float64Array[]>()
  const base = comparison?.data ?? s.original
  const start = step * Math.floor(Math.max(0, Math.min(n - span, center - span / 2)) / step),
    end = Math.min(n, start + span)
  useEffect(() => {
    if (at < start || at >= end) pan(at)
  }, [at])
  useEffect(() => {
    miniValues.current = undefined
    setPlot(undefined)
    fail('')
    const w = (worker.current = analysisWorker(c.assets))
    w.onerror = (e) => fail(e.message || 'Waveform unavailable')
    w.onmessage = ({ data }) => {
      if (data.error) {
        fail(data.error)
        return
      }
      const { seq: id, values } = data.result
      if (!id) miniValues.current = values
      if (id === seq.current) setPlot(values)
    }
    w.postMessage({
      kind: 'wave',
      seq: 0,
      start: 0,
      end: n,
      step,
      little,
      signed,
      images: [s.bytes, base],
    } satisfies WaveRequest)
    return () => w.terminate()
  }, [s, c.revision, base, step, little, signed])
  useEffect(() => {
    const id = ++seq.current
    const timer = setTimeout(() => {
      if (start === 0 && end === n && miniValues.current) {
        setPlot(miniValues.current)
        return
      }
      worker.current?.postMessage({
        kind: 'wave',
        seq: id,
        start,
        end,
        step,
        little,
        signed,
      } satisfies WaveRequest)
    }, 40)
    return () => clearTimeout(timer)
  }, [start, end, step, little, signed, s, c.revision, base])
  const regions = useMemo(
    () => c.pack.items.map((m) => [m.data.offset + c.delta, extent(m, c.delta)]),
    [c.pack.items, c.delta],
  )
  useEffect(() => {
    function draw(
      canvas: HTMLCanvasElement,
      values: Float64Array[],
      a: number,
      b: number,
      small: boolean,
    ) {
      const w = (canvas.width = 1536),
        h = (canvas.height = small ? 40 : 184),
        ctx = canvas.getContext('2d')!
      const x = (offset: number) => (w * (offset - a)) / (b - a)
      const styles = getComputedStyle(canvas)
      ctx.fillStyle = styles.getPropertyValue('--tint')
      if (!small)
        for (const [i, j] of regions)
          if (i < b && j > a) ctx.fillRect(x(i), 0, Math.max(1, x(j) - x(i)), h)
      const lines = overlay ? values : [values[0]]
      let min = Infinity,
        max = -Infinity
      for (const line of lines)
        for (const p of line)
          if (Number.isFinite(p)) {
            min = Math.min(min, p)
            max = Math.max(max, p)
          }
      const y = (v: number) => h - 4 - ((v - min) * (h - 8)) / (max - min || 1)
      lines.forEach((line, i) => {
        ctx.strokeStyle = i ? '#db9134' : styles.getPropertyValue('--accent')
        ctx.lineWidth = i ? 1.8 : 1.35
        ctx.globalAlpha = i ? 0.8 : 0.9
        ctx.beginPath()
        for (let k = 0; k < line.length; k += 2) {
          if (!Number.isFinite(line[k])) continue
          const px = (w * k) / line.length
          ctx.lineTo(px, y(line[k]))
          ctx.lineTo(px, y(line[k + 1]) - 0.5)
        }
        ctx.stroke()
      })
      ctx.globalAlpha = 1
      if (small) {
        ctx.strokeStyle = styles.getPropertyValue('--text')
        ctx.lineWidth = 3
        ctx.strokeRect(x(start), 2, Math.max(3, x(end) - x(start)), h - 4)
      }
      ctx.fillStyle = '#db5267'
      ctx.fillRect(x(at), 0, 2.5, h)
    }
    if (plot) draw(chart.current!, plot, start, end, false)
    if (miniValues.current) draw(mini.current!, miniValues.current, 0, n, true)
  }, [plot, overlay, at, c.theme, regions])
  function zoom(f: number, origin = at >= start && at < end ? at : (start + end) / 2) {
    const next = Math.min(n, Math.max(32 * step, Math.round(span * f)))
    resize(next)
    pan(origin + (0.5 - (origin - start) / (end - start)) * next)
  }
  const point = (e: MouseEvent, el: HTMLCanvasElement, a: number, b: number) =>
    Math.min(
      n - 1,
      Math.max(0, Math.floor((a + (e.offsetX / el.clientWidth) * (b - a)) / step) * step),
    )
  return (
    <div class="tb-wave">
      <div class="tb-line">
        <select
          aria-label="Sample width"
          value={step}
          onChange={(e) => setStep(+e.currentTarget.value)}
        >
          {[1, 2, 4]
            .filter((i) => i <= n)
            .map((i) => (
              <option value={i}>{i * 8} bit</option>
            ))}
        </select>
        <select
          aria-label="Byte order"
          disabled={step === 1}
          value={little ? 'le' : 'be'}
          onChange={(e) => le(e.currentTarget.value === 'le')}
        >
          <option value="le">Little endian</option>
          <option value="be">Big endian</option>
        </select>
        <label>
          <input type="checkbox" checked={signed} onChange={() => sign(!signed)} /> Signed
        </label>
        <label>
          <input type="checkbox" checked={overlay} onChange={() => toggle(!overlay)} /> Amber
          reference
        </label>
        <button onClick={() => zoom(0.5)}>Zoom in</button>
        <button onClick={() => zoom(2)}>Zoom out</button>
        <button onClick={() => resize(n)}>Fit</button>
        <code>
          {hex(start)} – {hex(end - 1)}
        </code>
      </div>
      {error && <span role="alert">{error}</span>}
      <canvas
        ref={chart}
        aria-label="Image waveform"
        onClick={(e) => go(point(e, e.currentTarget, start, end))}
        onWheel={(e) => {
          e.preventDefault()
          zoom(e.deltaY < 0 ? 0.7 : 1.4, point(e, e.currentTarget, start, end))
        }}
      />
      <canvas
        ref={mini}
        aria-label="Pan waveform"
        onClick={(e) => pan(point(e, e.currentTarget, 0, n))}
        onPointerMove={(e) => {
          if (e.buttons === 1) pan(point(e, e.currentTarget, 0, n))
        }}
      />
      <div class="tb-line">
        <input
          aria-label="Waveform position"
          type="range"
          min={Math.floor(span / 2)}
          max={n - Math.ceil(span / 2)}
          value={start + Math.floor(span / 2)}
          onInput={(e) => pan(+e.currentTarget.value)}
        />
        <span>Shaded maps · Click a sample to inspect · Scroll to zoom</span>
      </div>
    </div>
  )
}
export function HexExtras(props: Props) {
  const { c, comparison, at, lo, hi, go, owner, marks, onMarks, paired, pair } = props
  const s = c.session!,
    bytes = s.bytes,
    base = comparison?.data ?? s.original
  const [tab, show] = useState(''),
    [text, pattern] = useState(''),
    [replace, write] = useState(''),
    [ascii, format] = useState(false),
    [note, annotate] = useState(''),
    [message, tell] = useState('')
  const pos = owner && cellAt(owner, at, c.delta)
  function run(fn: () => void) {
    tell('')
    try {
      fn()
    } catch (e) {
      tell((e as Error).message)
    }
  }
  function jump(dir: 1 | -1) {
    const atNext = nextDifference(bytes, base, at, dir)
    tell(atNext < 0 ? 'No changes in the shared range.' : '')
    if (atNext >= 0) go(atNext)
  }
  function apply(fill: boolean) {
    const edit = editPattern(
      bytes,
      lo,
      hi,
      parsePattern(replace, ascii),
      fill ? undefined : parsePattern(text, ascii),
    )
    const action = fill ? 'Fill selection' : 'Replace match'
    if (
      !confirm(action + ' · ' + hex(lo) + ' – ' + hex(hi) + ' (' + edit.bytes.length + ' bytes)?')
    )
      return
    if (s.commit(action, [edit])) c.changed(action)
  }
  return (
    <div class="tb-extras">
      <div class="tb-line tb-switch">
        {[...(props.below ? [] : ['Waveform']), 'Values', 'Find / edit', 'Bookmarks'].map((t) => (
          <button
            aria-pressed={tab === t}
            onClick={() => {
              show(t === tab ? '' : t)
              tell('')
            }}
          >
            {t}
            {t === 'Bookmarks' && marks.length ? ' (' + marks.length + ')' : ''}
          </button>
        ))}
        <button aria-pressed={paired} onClick={pair}>
          Side by side
        </button>
        <button onClick={() => jump(-1)}>Previous diff</button>
        <button onClick={() => jump(1)}>Next diff</button>
        {owner && (
          <span class="tb-at">
            <Thumbnail c={c} m={owner} plane={pos?.[2]} />
            {owner.name}
            {pos ? ' · R' + (pos[0] + 1) + ' C' + (pos[1] + 1) : ''}
            {props.detail}
          </span>
        )}
      </div>
      {(paired || props.below || tab === 'Waveform') && (
        <small>
          Current · Reference at same file offsets — {comparison?.name ?? 'opened image'}
          {base.length !== bytes.length ? ' · Different lengths, shared range only' : ''}
        </small>
      )}
      {(props.below || tab === 'Waveform') && <Wave {...props} />}
      {tab === 'Values' && (
        <div class="tb-line">
          <code>
            {hex(at)} · {bytes[at].toString(2).padStart(8, '0')} · ASCII{' '}
            {bytes[at] >= 32 && bytes[at] < 127 ? String.fromCharCode(bytes[at]) : '·'} · i8{' '}
            {s.view.getInt8(at)} · u8 {bytes[at]}
          </code>
          {[true, false].map((le) => (
            <code>
              {le ? 'LE' : 'BE'}{' '}
              {at + 2 <= bytes.length
                ? 'u16 ' + s.view.getUint16(at, le) + ' · i16 ' + s.view.getInt16(at, le)
                : ''}
              {at + 4 <= bytes.length
                ? ' · u32 ' +
                  s.view.getUint32(at, le) +
                  ' · i32 ' +
                  s.view.getInt32(at, le) +
                  ' · f32 ' +
                  s.view.getFloat32(at, le).toPrecision(6)
                : ''}
            </code>
          ))}
        </div>
      )}
      {tab === 'Find / edit' && (
        <div class="tb-line">
          <select
            value={ascii ? 'ascii' : 'hex'}
            aria-label="Pattern type"
            onChange={(e) => format(e.currentTarget.value === 'ascii')}
          >
            <option value="hex">Hex</option>
            <option value="ascii">ASCII</option>
          </select>
          <input
            aria-label="Find bytes"
            value={text}
            placeholder={ascii ? 'Text' : '0A FF'}
            onInput={(e) => pattern(e.currentTarget.value)}
          />
          <button
            onClick={() =>
              run(() => {
                const p = parsePattern(text, ascii),
                  where = findBytes(bytes, p, lo < 0 ? 0 : lo + 1)
                if (where < 0) throw Error('No matches.')
                go(where, where + p.length - 1)
              })
            }
          >
            Find next
          </button>
          <input
            aria-label="Replacement bytes"
            placeholder="Replacement / fill"
            value={replace}
            onInput={(e) => write(e.currentTarget.value)}
          />
          <button onClick={() => run(() => apply(false))}>Replace match</button>
          <button onClick={() => run(() => apply(true))}>Fill selection</button>
        </div>
      )}
      {tab === 'Bookmarks' && (
        <>
          <div class="tb-line">
            <input
              aria-label="Bookmark note"
              value={note}
              placeholder="Note at cursor"
              maxLength={512}
              onInput={(e) => annotate(e.currentTarget.value)}
            />
            <button
              onClick={() => {
                onMarks(
                  [...marks.filter((m) => m.at !== at), { at, note: note.trim() }].sort(
                    (a, b) => a.at - b.at,
                  ),
                )
                annotate('')
              }}
            >
              Mark {hex(at)}
            </button>
            <span>Save project to keep notes.</span>
          </div>
          <div class="tb-zones">
            {marks.map((m) => (
              <div class="tb-line" key={m.at}>
                <button onClick={() => go(m.at)}>{hex(m.at)}</button>
                {m.note}
                <button onClick={() => onMarks(marks.filter((x) => x !== m))}>Remove</button>
              </div>
            ))}
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  )
}
