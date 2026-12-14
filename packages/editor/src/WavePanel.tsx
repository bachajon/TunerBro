// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { RefObject } from 'preact'
import { cellOffset, dataView, formatCellValue, readRaw, type MapItem } from '../../core/src'
import { extent } from './analysis'
import { analysisWorker } from './assets'
import type { Controller } from './controller'
import { cellAt, hex, type Reference } from './local-tools'
import { drawWave, gutter } from './wave-canvas'
import { fitMap, sampleOffset, waveWindow, zoomWindow, type WindowRange } from './wave-viewport'
import { traces, type Traces, type WaveFormat, type WaveRequest } from './waveform'

export interface WaveMemory {
  view?: { format: WaveFormat; range: WindowRange; overlay: boolean; at: number }
}

interface Props {
  c: Controller
  comparison?: Reference
  at: number
  lo: number
  hi: number
  owner?: MapItem
  wave: WaveMemory
  go: (at: number) => void
}

// Keep the complete image in the worker. Panning only needs a new pair of offsets.
function useTraces(
  c: Controller,
  base: Uint8Array,
  format: WaveFormat,
  range: WindowRange,
  previewOnly = false,
) {
  const s = c.session!
  const worker = useRef<Worker>()
  const seq = useRef(0)
  const [error, fail] = useState('')
  const [overview, setOverview] = useState<Traces>()
  const [plot, setPlot] = useState<{ range: WindowRange; data: Traces }>()
  const { start, end } = range
  const full = start === 0 && end + format.step > s.bytes.length
  // Small windows can follow the pointer without a round trip through the image worker.
  const local = useMemo(
    () =>
      (previewOnly || !full) && end - start <= 16384
        ? traces([s.bytes, base], { kind: 'wave', seq: 0, start, end, ...format })
        : undefined,
    [s, c.revision, base, format, start, end, full, previewOnly],
  )
  // A map thumbnail needs only its fitted window, never a second scan of the file.
  const thumbnail = previewOnly ? range : undefined
  const skipWorker = previewOnly && !!local
  const pending = useRef<WindowRange>()
  useEffect(() => {
    fail('')
    setOverview(undefined)
    setPlot(undefined)
    if (skipWorker) return
    const w = (worker.current = analysisWorker(c.assets))
    w.onerror = (e) => fail(e.message || 'Waveform unavailable')
    w.onmessage = ({ data }) => {
      if (data.error) return fail(data.error)
      const id = data.result.seq
      if (!id) setOverview(data.result)
      else if (id === seq.current && pending.current)
        setPlot({ range: pending.current, data: data.result })
    }
    const images = [s.bytes, base]
    w.postMessage({
      kind: 'wave',
      seq: 0,
      start: 0,
      end: thumbnail ? thumbnail.end - thumbnail.start : s.bytes.length,
      ...format,
      images: thumbnail ? images.map((b) => b.slice(thumbnail.start, thumbnail.end)) : images,
    } satisfies WaveRequest)
    return () => w.terminate()
  }, [s, c.revision, base, format, thumbnail, skipWorker])
  useEffect(() => {
    const id = ++seq.current
    if (full || local || previewOnly) return
    pending.current = range
    const frame = requestAnimationFrame(() => {
      worker.current?.postMessage({
        kind: 'wave',
        seq: id,
        start,
        end,
        ...format,
      } satisfies WaveRequest)
    })
    return () => cancelAnimationFrame(frame)
  }, [s, c.revision, base, format, range, full, local, previewOnly])
  return {
    overview,
    plot: local ?? (full || previewOnly ? overview : plot?.range === range ? plot.data : undefined),
    error,
  }
}

function useWaveRedraw(chart: RefObject<HTMLCanvasElement>, mini?: RefObject<HTMLCanvasElement>) {
  const draw = useRef<() => void>()
  useLayoutEffect(() => {
    const main = chart.current!
    const redraw = () => draw.current?.()
    const observer = new ResizeObserver(redraw)
    observer.observe(main)
    if (mini?.current) observer.observe(mini.current)
    const theme = new MutationObserver(redraw)
    theme.observe(main.closest('.tb')!, { attributes: true, attributeFilter: ['class'] })
    return () => {
      observer.disconnect()
      theme.disconnect()
    }
  }, [])
  return draw
}

function defaultFormat(n: number, owner?: MapItem): WaveFormat {
  const data = owner?.data
  return {
    step: data && !data.float && data.bits <= 32 ? data.bits / 8 : n < 2 ? 1 : 2,
    little: !data?.big,
    signed: !!data?.signed,
  }
}

export function MapWaveform({
  c,
  comparison,
  owner,
  at,
  open,
}: {
  c: Controller
  comparison?: Reference
  owner: MapItem
  at: number
  open: (view: NonNullable<WaveMemory['view']>) => void
}) {
  const s = c.session!
  const format = useMemo(() => defaultFormat(s.bytes.length, owner), [s, owner])
  const range = useMemo(
    () => fitMap(s.bytes.length, format.step, owner, c.delta),
    [s, format, owner, c.delta],
  )
  const { plot, error } = useTraces(c, comparison?.data ?? s.original, format, range, true)
  const chart = useRef<HTMLCanvasElement>(null)
  const draw = useWaveRedraw(chart)
  useLayoutEffect(() => {
    draw.current = () => {
      const canvas = chart.current!
      if (plot) drawWave(canvas, plot, true, range, at - (at % format.step))
      else canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    }
    draw.current()
  }, [plot, range, at, format])
  const samples = (range.end - range.start) / format.step
  return (
    <button
      type="button"
      class="map-wave"
      aria-label="Open map waveform"
      title={'Inspect ' + owner.name + ' in Hex at ' + hex(at)}
      onClick={() => open({ at, format, range, overlay: true })}
    >
      <span>
        Waveform
        <small>
          {error
            ? 'Unavailable'
            : samples.toLocaleString('en-US') + (samples === 1 ? ' sample' : ' samples')}
        </small>
      </span>
      <canvas ref={chart} aria-hidden="true" />
      <svg
        width="16"
        height="16"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <path d="M9 2h5v5M14 2 9 7M7 14H2V9m0 5 5-5" />
      </svg>
    </button>
  )
}

export function Waveform({ c, comparison, at, lo, hi, owner, go, wave }: Props) {
  const s = c.session!,
    n = s.bytes.length,
    base = comparison?.data ?? s.original
  const saved = wave.view?.at === at ? wave.view : undefined
  const [format, setFormat] = useState<WaveFormat>(() => saved?.format ?? defaultFormat(n, owner))
  const { step, little, signed } = format
  const [range, setRange] = useState(
    () =>
      saved?.range ??
      (owner && at >= owner.data.offset + c.delta && at < extent(owner, c.delta)
        ? fitMap(n, step, owner, c.delta)
        : at
          ? waveWindow(n, step, at - step * 160, step * 320)
          : waveWindow(n, step, 0, n)),
  )
  const [overlay, toggle] = useState(saved?.overlay ?? true)
  useLayoutEffect(() => {
    wave.view = { format, range, overlay, at }
  }, [wave, format, range, overlay, at])
  const [hover, preview] = useState<number>()
  const chart = useRef<HTMLCanvasElement>(null),
    mini = useRef<HTMLCanvasElement>(null)
  const drag = useRef<{ x: number; start: number; moved: boolean }>()
  const hint = useId()
  const { start, end } = range,
    span = end - start
  const size = n - (n % step)
  const aligned = at - (at % step)
  const cursor = lo < 0 ? -1 : aligned
  const visible = cursor >= start && cursor < end
  const { overview, plot, error } = useTraces(c, base, format, range)
  const regions = useMemo(
    () =>
      c.pack.items.map((m) => ({
        start: m.data.offset + c.delta,
        end: extent(m, c.delta),
      })),
    [c.pack.items, c.delta],
  )
  const peer = useMemo(() => dataView(base), [base])
  const raw = (v: DataView, pos: number) =>
    pos >= 0 && pos + step <= v.byteLength
      ? readRaw(v, { bits: (step * 8) as 8 | 16 | 32, signed, big: !little }, pos)
      : undefined
  const pos = hover ?? cursor
  const current = raw(s.view, pos),
    reference = raw(peer, pos)
  const delta = current !== undefined && reference !== undefined ? current - reference : undefined
  const cell =
    hover !== undefined && owner && owner.kind !== 'ascii' && cellAt(owner, hover, c.delta)
  const tooltip =
    cell && owner
      ? 'R' +
        (cell[0] + 1) +
        ' C' +
        (cell[1] + 1) +
        ' · ' +
        formatCellValue(s.view, owner, cellOffset(owner, ...cell, c.delta)) +
        ' ' +
        (owner.data.unsupportedEquation ? 'raw' : (owner.data.unit ?? ''))
      : hex(pos) + ' · ' + current
  function move(next: WindowRange) {
    preview(undefined)
    setRange(next)
  }
  function pan(center: number) {
    move(waveWindow(n, step, center - span / 2, span))
  }
  function zoom(factor: number, origin = visible ? cursor + step / 2 : start + span / 2) {
    move(zoomWindow(n, step, range, factor, origin))
  }
  function changeWidth(width: number) {
    setFormat({ ...format, step: width })
    move(waveWindow(n, width, start, span === size ? n : span))
  }
  useEffect(() => {
    if (cursor >= 0 && !visible) pan(cursor)
  }, [cursor, step])
  const draw = useWaveRedraw(chart, mini)
  useLayoutEffect(() => {
    const main = chart.current!,
      overviewCanvas = mini.current!
    draw.current = () => {
      if (plot)
        drawWave(main, plot, overlay, range, cursor, {
          regions,
          selection: { start: lo, end: hi + 1 },
          hover,
          tooltip,
          value: raw(s.view, cursor),
        })
      else main.getContext('2d')?.clearRect(0, 0, main.width, main.height)
      if (overview)
        drawWave(overviewCanvas, overview, overlay, { start: 0, end: size }, cursor, undefined, {
          ...range,
          regions,
        })
      else
        overviewCanvas
          .getContext('2d')
          ?.clearRect(0, 0, overviewCanvas.width, overviewCanvas.height)
    }
    draw.current()
  }, [plot, overview, overlay, range, cursor, lo, hi, hover, tooltip, format, regions, size])
  const fraction = (clientX: number) => {
    const rect = chart.current!.getBoundingClientRect()
    const left = gutter(chart.current!.clientWidth)
    return (clientX - rect.left - left) / (rect.width - left)
  }
  const point = (clientX: number) => sampleOffset(range, step, fraction(clientX))
  const navigate = (clientX: number) => {
    const rect = mini.current!.getBoundingClientRect()
    pan(((clientX - rect.left) / rect.width) * size)
  }
  const samples = span / step
  return (
    <section class="tb-wave" aria-label="Waveform inspector">
      <div class="wave-toolbar">
        <div class="wave-format">
          <h3>Waveform</h3>
          <select
            aria-label="Sample width"
            value={step}
            onChange={(e) => changeWidth(+e.currentTarget.value)}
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
            onChange={(e) => setFormat({ ...format, little: e.currentTarget.value === 'le' })}
          >
            <option value="le">Little endian</option>
            <option value="be">Big endian</option>
          </select>
          <label>
            <input
              type="checkbox"
              checked={signed}
              onChange={() => setFormat({ ...format, signed: !signed })}
            />{' '}
            Signed
          </label>
        </div>
        <div class="wave-zoom">
          <div class="wave-scale">
            <button
              aria-label="Zoom out"
              title="Zoom out"
              disabled={span === size}
              onClick={() => zoom(2)}
            >
              −
            </button>
            <span>
              {samples.toLocaleString('en-US')} {samples === 1 ? 'sample' : 'samples'}
            </span>
            <button
              aria-label="Zoom in"
              title="Zoom in"
              disabled={samples <= 16}
              onClick={() => zoom(0.5)}
            >
              +
            </button>
          </div>
          {owner ? (
            <button title={owner.name} onClick={() => move(fitMap(n, step, owner, c.delta))}>
              Fit map
            </button>
          ) : (
            <button
              disabled={cursor < 0}
              onClick={() => move(waveWindow(n, step, cursor - step * 160, step * 320))}
            >
              Focus here
            </button>
          )}
          <button disabled={span === size} onClick={() => move(waveWindow(n, step, 0, n))}>
            Fit file
          </button>
        </div>
      </div>
      <div class="wave-readout">
        <span class="wave-offset">
          {hover !== undefined ? 'Preview' : 'Selected'} <b>{pos < 0 ? '—' : hex(pos)}</b>
        </span>
        <span class="wave-current">
          Current <b>{current ?? '—'}</b>
        </span>
        <label title={'Compare raw samples with ' + (comparison?.name ?? 'the opened image')}>
          <input
            type="checkbox"
            aria-label="Show reference"
            checked={overlay}
            onChange={() => toggle(!overlay)}
          />
          <span class="wave-reference">Reference</span>
          {overlay && <b>{reference ?? '—'}</b>}
        </label>
        {overlay && delta !== undefined && (
          <span class="wave-delta">
            Δ {delta > 0 ? '+' : ''}
            {delta}
          </span>
        )}
        {!visible && cursor >= 0 && cursor < size && (
          <button onClick={() => pan(cursor)}>Center selection</button>
        )}
        {cursor >= size && <span>Partial word · choose 8 bit</span>}
        <span class="wave-bounds">
          {hex(start)} – {hex(end - 1)}
        </span>
      </div>
      {error && <span role="alert">{error}</span>}
      <canvas
        ref={chart}
        class="wave-chart"
        tabIndex={0}
        role="slider"
        aria-label="Image waveform"
        aria-describedby={hint}
        aria-valuemin={0}
        aria-valuemax={size - step}
        aria-valuenow={Math.max(0, Math.min(cursor, size - step))}
        aria-valuetext={
          cursor < 0
            ? 'No sample selected'
            : hex(cursor) + ' · ' + (raw(s.view, cursor) ?? 'partial word')
        }
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary || fraction(e.clientX) < 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, start, moved: false }
          preview(undefined)
        }}
        onPointerMove={(e) => {
          if (!e.isPrimary) return
          const d = drag.current
          if (!d) {
            if (e.pointerType !== 'touch')
              preview(fraction(e.clientX) < 0 ? undefined : point(e.clientX))
            return
          }
          if (Math.abs(d.x - e.clientX) > 4) d.moved = true
          if (d.moved)
            move(waveWindow(n, step, d.start + (fraction(d.x) - fraction(e.clientX)) * span, span))
        }}
        onPointerLeave={() => preview(undefined)}
        onLostPointerCapture={() => {
          drag.current = undefined
        }}
        onPointerUp={(e) => {
          if (!e.isPrimary || !drag.current) return
          if (!drag.current.moved) go(point(e.clientX))
          drag.current = undefined
        }}
        onWheel={(e) => {
          if (!e.deltaY || fraction(e.clientX) < 0) return
          e.preventDefault()
          zoom(e.deltaY < 0 ? 0.75 : 4 / 3, point(e.clientX) + step / 2)
        }}
        onKeyDown={(e) => {
          const key = e.key
          if (key === '+' || key === '=') zoom(0.5)
          else if (key === '-') zoom(2)
          else if (key === 'Home') go(start)
          else if (key === 'End') go(end - step)
          else if (key === 'ArrowRight' || key === 'ArrowUp')
            go(visible ? Math.min(size - step, cursor + step) : start)
          else if (key === 'ArrowLeft' || key === 'ArrowDown')
            go(visible ? Math.max(0, cursor - step) : end - step)
          else return
          preview(undefined)
          e.preventDefault()
        }}
      />
      <div class="wave-file">
        <span>File</span>
        <canvas
          ref={mini}
          class="wave-mini"
          title="Drag across the full file to move the visible range"
          aria-label="Pan waveform"
          tabIndex={0}
          role="slider"
          aria-valuemin={0}
          aria-valuemax={size - span}
          aria-valuenow={start}
          aria-valuetext={hex(start) + ' to ' + hex(end - 1)}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            navigate(e.clientX)
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) navigate(e.clientX)
          }}
          onKeyDown={(e) => {
            const page = Math.max(step, span / 4)
            if (e.key === 'Home') pan(0)
            else if (e.key === 'End') pan(size)
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') pan(start + span / 2 - page)
            else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') pan(start + span / 2 + page)
            else return
            e.preventDefault()
          }}
        />
      </div>
      <div id={hint} class="wave-help">
        <span>Pick a sample · Drag to pan · Scroll to zoom</span>
        <span>Raw values{overlay ? ' · Amber ticks mark differences' : ''}</span>
      </div>
    </section>
  )
}
