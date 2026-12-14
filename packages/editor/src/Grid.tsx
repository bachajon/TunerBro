// SPDX-License-Identifier: AGPL-3.0-or-later
import { useMemo, useRef, useState, useEffect, useLayoutEffect } from 'preact/hooks'
import type { Controller } from './controller'
import type { MapItem, Position } from '../../core/src'
import {
  axisValue,
  cellOffset,
  formatValue,
  formatCellValue,
  parseDisplayInput,
  parseTsv,
  readCell,
  readOnlyReason,
} from '../../core/src'
import { heat, tableHeat } from './heat'

const rowHeight = 26
const cellWidth = 76

export interface Cursor {
  r: number
  c: number
  serial: number
}
interface Props {
  obscured: boolean
  c: Controller
  m: MapItem
  plane: number
  palette: number
  cursor: Cursor
  compare?: DataView
  other?: MapItem
  otherDelta?: number
  onOffset?: (n: number) => void
  onCursor?: (row: number, col: number) => void
  onAxis: (axis: 'x' | 'y', i: number) => void
}
export function Grid({
  obscured,
  c,
  m,
  plane,
  palette,
  cursor,
  compare,
  other = m,
  otherDelta = c.delta,
  onAxis,
  onOffset,
  onCursor,
}: Props) {
  const s = c.session!,
    cols = m.x.count,
    rows = m.y.count
  const table = useRef<HTMLTableElement>(null),
    input = useRef<HTMLInputElement>(null)
  const [sel, setSel] = useState<Set<number>>(() => new Set([0])),
    [entry, setEntry] = useState(''),
    [windowStart, setWindow] = useState(0),
    [columnStart, setColumnStart] = useState(0),
    [viewport, setViewport] = useState({ width: 1200, height: 800 }),
    [stepInput, setStepInput] = useState(''),
    [percent, setPercent] = useState('5')
  const anchor = useRef([0, 0]),
    end = useRef([0, 0]),
    drag = useRef(false),
    extra = useRef(new Set<number>())
  const scroll = useRef<HTMLDivElement>(null)
  const axisTitle = (key: 'x' | 'y') =>
    m[key].unsupportedEquation
      ? (m[key].name || key.toUpperCase() + ' axis') + ' (raw)'
      : m[key].name || m[key].unit || key.toUpperCase() + ' axis'
  const reason = readOnlyReason(m)
  const axisNotes = (['x', 'y', 'z'] as const).flatMap((k) =>
    m[k]?.readOnly ? [k.toUpperCase() + ' axis: ' + m[k]!.readOnly] : [],
  )
  const at = (r: number, k: number) => cellOffset(m, r, k, plane, c.delta)
  const read = (r: number, k: number) => readCell(s.view, m, at(r, k))
  const selection = (r: number, k: number, extend = false, multi = false) => {
    r = Math.min(rows - 1, Math.max(0, r))
    k = Math.min(cols - 1, Math.max(0, k))
    if (!extend) {
      anchor.current = [r, k]
      extra.current = multi ? new Set(sel) : new Set()
    }
    end.current = [r, k]
    onOffset?.(at(r, k))
    onCursor?.(r, k)
    const [ar, ac] = anchor.current,
      next = new Set(extra.current)
    for (let a = Math.min(ar, r); a <= Math.max(ar, r); a++)
      for (let b = Math.min(ac, k); b <= Math.max(ac, k); b++) {
        const id = a * cols + b
        if (multi && next.has(id) && !extend) next.delete(id)
        else next.add(id)
      }
    setSel(next)
  }
  useLayoutEffect(() => {
    const r = Math.min(rows - 1, cursor.r),
      k = Math.min(cols - 1, cursor.c)
    anchor.current = [r, k]
    end.current = [r, k]
    onOffset?.(at(r, k))
    extra.current = new Set()
    setSel(new Set([r * cols + k]))
    setEntry('')
    if (scroll.current) {
      scroll.current.scrollTop = Math.max(0, (r - 3) * rowHeight)
      const selected = table.current?.querySelector<HTMLElement>(
        'td[data-r="' + r + '"][data-c="' + k + '"]',
      )
      scroll.current.scrollLeft =
        cols > 80
          ? Math.max(0, (k - 3) * cellWidth)
          : selected
            ? Math.max(
                0,
                selected.offsetLeft - (scroll.current.clientWidth - selected.offsetWidth) / 2,
              )
            : 0
    }
  }, [m.id, plane, cursor.serial, s])
  const positions = () => [...sel].map((n): Position => [Math.floor(n / cols), n % cols])
  const apply = (label: string, fn: (v: number, o: number, r: number, k: number) => number) => {
    try {
      let exceedsLimits = false
      const changed = s.edit(
        label,
        m,
        positions(),
        (v, o, r, k) => {
          const value = fn(v, o, r, k)
          if (m.extendedLimits && (value < m.extendedLimits[0] || value > m.extendedLimits[1]))
            exceedsLimits = true
          return value
        },
        plane,
        c.delta,
      )
      if (changed) c.changed(label)
      if (exceedsLimits)
        c.log('Requested value exceeds the extended limits. Applied the calibration limits.')
    } catch (e) {
      c.fail(e)
    }
  }

  const copy = () => {
    if (!sel.size) return
    let r0 = rows,
      c0 = cols,
      r1 = 0,
      c1 = 0
    for (const id of sel) {
      const r = Math.floor(id / cols),
        k = id % cols
      r0 = Math.min(r0, r)
      r1 = Math.max(r1, r)
      c0 = Math.min(c0, k)
      c1 = Math.max(c1, k)
    }
    c.clipboard = Array.from({ length: r1 - r0 + 1 }, (_, r) =>
      Array.from({ length: c1 - c0 + 1 }, (_, k) => read(r0 + r, c0 + k)),
    )
    const text = c.clipboard.map((row) => row.join('\t')).join('\n')
    void navigator.clipboard?.writeText(text).catch(() => {})
    c.log('Copied ' + (r1 - r0 + 1) + ' × ' + (c1 - c0 + 1) + ' cells')
    return text
  }
  const paste = async (data?: string) => {
    try {
      const values =
        data !== undefined
          ? parseTsv(data)
          : (c.clipboard ?? parseTsv(await navigator.clipboard.readText()))
      const [r, k] = anchor.current
      if (s.paste(m, values, r, k, plane, c.delta)) c.changed('Paste')
    } catch (e) {
      c.fail(e)
    }
  }
  const manual = (text: string) => {
    if (!text.trim()) return
    let v: number
    try {
      v = parseDisplayInput(m.data, text)
    } catch (e) {
      c.fail(e)
      return
    }
    apply('Set value', () => v)
    setEntry('')
  }
  const bounds = useMemo(() => {
    let lo = Infinity,
      hi = -Infinity
    const count = rows * cols,
      stride = Math.max(1, Math.floor(count / 20000))
    for (let n = 0; n < count; n += stride) {
      const v = read(Math.floor(n / cols), n % cols)
      if (Number.isFinite(v)) {
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
    return [lo, hi]
  }, [m, s, c.revision, plane, c.delta])
  const span = (bounds[1] - bounds[0]) / 100 || 1,
    mag = 10 ** Math.floor(Math.log10(span))
  const automaticStep =
    m.data.unit === 'rpm'
      ? 25
      : Math.max(10 ** -(m.data.digits ?? 0), (span / mag >= 5 ? 5 : span / mag >= 2 ? 2 : 1) * mag)
  const step = Number(stepInput) > 0 ? Number(stepInput) : automaticStep
  const percentage = () => {
    if (!percent.trim() || !Number.isFinite(Number(percent)))
      throw Error('Enter a finite percentage')
    return Number(percent) / 100
  }
  useEffect(() => setStepInput(''), [m.id])
  const limit = rows > 100,
    first = limit ? Math.max(0, windowStart - 4) : 0,
    last = limit ? Math.min(rows, first + Math.ceil(viewport.height / rowHeight) + 8) : rows
  const wide = cols > 80
  useEffect(() => {
    if ((!wide && !limit) || !scroll.current) return
    const box = scroll.current,
      measure = () => setViewport({ width: box.clientWidth, height: box.clientHeight })
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    measure()
    return () => observer.disconnect()
  }, [wide, limit])
  const left = wide ? Math.max(0, Math.min(cols - 1, columnStart) - 3) : 0
  const right = wide ? Math.min(cols, left + Math.ceil(viewport.width / cellWidth) + 7) : cols
  const columns = Array.from({ length: right - left }, (_, i) => left + i)
  const originalCells = useMemo(
    () =>
      Array.from({ length: last - first }, (_, i) =>
        Array.from({ length: right - left }, (_, j) => {
          const offset = cellOffset(m, first + i, left + j, plane, c.delta)
          return {
            offset,
            title:
              'Original ' + formatCellValue(s.opened, m, offset) + ' · 0x' + offset.toString(16),
          }
        }),
      ),
    [m, s, first, last, left, right, plane, c.delta],
  )
  const spacer = (count: number) =>
    count > 0 ? (
      <td aria-hidden="true" class="grid-spacer" style={{ width: count * cellWidth }} />
    ) : null

  const headSelect = (row: number | null, k: number | null, multi: boolean) => {
    const next = multi ? new Set(sel) : new Set<number>()
    for (let r = row ?? 0; r <= (row ?? rows - 1); r++)
      for (let i = k ?? 0; i <= (k ?? cols - 1); i++) next.add(r * cols + i)
    anchor.current = [row ?? 0, k ?? 0]
    end.current = anchor.current
    setSel(next)
    table.current?.focus()
  }
  const label = (a: 'x' | 'y', i: number) =>
    m[a].labelText?.[i] ?? formatValue(m[a], axisValue(s.view, m[a], i, c.delta))
  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey) {
      if (e.key.toLowerCase() === 'a') {
        e.preventDefault()
        headSelect(null, null, false)
      }
      return
    }
    const [r, k] = end.current,
      move: Record<string, number[]> = {
        ArrowUp: [r - 1, k],
        ArrowDown: [r + 1, k],
        ArrowLeft: [r, k - 1],
        ArrowRight: [r, k + 1],
      }
    if (move[e.key]) {
      e.preventDefault()
      const [nr, nc] = move[e.key]
      selection(nr, nc, e.shiftKey)
      if (scroll.current) {
        if (limit) scroll.current.scrollTop = Math.max(0, (nr - 3) * rowHeight)
        if (
          wide &&
          (nc < columnStart || nc > columnStart + Math.floor(viewport.width / cellWidth) - 2)
        )
          scroll.current.scrollLeft = Math.max(0, (nc - 2) * cellWidth)
      }
      return
    }
    if (e.key === 'Escape') {
      setSel(new Set())
      setEntry('')
      return
    }
    if (e.key === '+' || e.key === '-' || e.key === '=') {
      e.preventDefault()
      apply('Step', (v) => v + (e.key === '-' ? -1 : 1) * step)
      return
    }
    if (/^[\d.]$/.test(e.key)) {
      e.preventDefault()
      setEntry(e.key)
      input.current?.focus()
    } else if (e.key === 'Enter') {
      e.preventDefault()
      input.current?.focus()
    }
  }
  return (
    <section class="pane grid-pane" inert={obscured} aria-hidden={obscured || undefined}>
      <div class="grid-head">
        <header class="pane-title">
          <div>
            <h2>Calibration table</h2>
            <span>
              {axisTitle('x')} × {axisTitle('y')}
            </span>
          </div>
          <span class="chip">
            {cols} × {rows}
          </span>
        </header>
        <div class="tools" role="group" aria-label="Modify selected cells">
          <input
            ref={input}
            aria-label="Cell value"
            placeholder="Value"
            value={entry}
            onInput={(e) => setEntry(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                manual(entry)
                table.current?.focus()
              }
            }}
          />
          <button disabled={!!reason} onClick={() => manual(entry)}>
            Set
          </button>
          {m.kind === 'table' && (
            <>
              <button
                disabled={!!reason || !entry.trim() || !Number.isFinite(Number(entry))}
                title="Add the entered amount to the selection"
                onClick={() => apply('Add ' + entry, (v) => v + Number(entry))}
              >
                Add
              </button>
              <button
                disabled={!!reason || !entry.trim() || !Number.isFinite(Number(entry))}
                title="Multiply selected values by the entered factor"
                onClick={() => apply('Multiply by ' + entry, (v) => v * Number(entry))}
              >
                Multiply
              </button>
            </>
          )}
          {m.kind === 'flag' && (
            <button disabled={!!reason} onClick={() => apply('Toggle flag', (v) => +!v)}>
              Toggle
            </button>
          )}
          <label class="step-field">
            Step{' '}
            <input
              aria-label="Step size"
              value={stepInput}
              placeholder={String(automaticStep)}
              onInput={(e) => setStepInput(e.currentTarget.value)}
            />
          </label>
          <button disabled={!!reason} onClick={() => apply('Step down', (v) => v - step)}>
            −
          </button>
          <button disabled={!!reason} onClick={() => apply('Step up', (v) => v + step)}>
            +
          </button>
          <label class="step-field">
            %{' '}
            <input
              aria-label="Percentage"
              value={percent}
              onInput={(e) => setPercent(e.currentTarget.value)}
            />
          </label>
          <button
            title="Decrease by percentage"
            disabled={!!reason}
            onClick={() => apply('Decrease ' + percent + '%', (v) => v * (1 - percentage()))}
          >
            −%
          </button>
          <button
            title="Increase by percentage"
            disabled={!!reason}
            onClick={() => apply('Increase ' + percent + '%', (v) => v * (1 + percentage()))}
          >
            +%
          </button>
          <button
            disabled={!!reason}
            onClick={() => {
              try {
                if (s.smooth(m, positions(), plane, c.delta)) c.changed('Smooth')
              } catch (e) {
                c.fail(e)
              }
            }}
          >
            Smooth
          </button>
          <button disabled={!!reason} onClick={() => apply('Revert cells', (_, o) => o)}>
            Revert
          </button>
          <button onClick={copy}>Copy</button>
          <button disabled={!!reason} onClick={() => void paste()}>
            Paste
          </button>
        </div>
        {reason && <div class="notice">{reason}</div>}
        {axisNotes.map((note) => (
          <p key={note} class="notice">
            {note}
          </p>
        ))}
      </div>
      <div
        class="grid-scroll"
        ref={scroll}
        onScroll={(e) => {
          if (limit) setWindow(Math.floor(e.currentTarget.scrollTop / rowHeight))
          if (wide) setColumnStart(Math.floor(e.currentTarget.scrollLeft / cellWidth))
        }}
      >
        <table
          tabIndex={0}
          ref={table}
          class={'cells' + (wide ? ' wide-grid' : '')}
          style={{
            '--grid-row-height': rowHeight + 'px',
            width: wide ? (cols + 1) * cellWidth : undefined,
          }}
          role="grid"
          aria-label={m.name}
          aria-rowcount={rows + 1}
          aria-colcount={cols + 1}
          onKeyDown={key}
          onDblClick={(e) => {
            const cell = (e.target as HTMLElement).closest<HTMLTableCellElement>('td[data-r]')
            if (!cell) return
            if (m.kind === 'flag') return apply('Toggle flag', (v) => +!v)
            const field = input.current
            if (!field) return
            const current = String(read(Number(cell.dataset.r), Number(cell.dataset.c)))
            setEntry(current)
            // Populate the input before selecting, so the first typed digit replaces its value.
            field.value = current
            field.focus()
            field.select()
          }}
          onCopy={(e) => {
            const t = copy()
            if (t) {
              e.clipboardData?.setData('text/plain', t)
              e.preventDefault()
            }
          }}
          onPaste={(e) => {
            e.preventDefault()
            void paste(e.clipboardData?.getData('text/plain'))
          }}
          onPointerDown={(e) => {
            const el = (e.target as HTMLElement).closest<HTMLTableCellElement>('td[data-r]')
            if (!el) return
            e.preventDefault()
            table.current?.focus({ preventScroll: true })
            // Keep the cell as the click target while its pointer events bubble to the grid.
            el.setPointerCapture(e.pointerId)
            drag.current = true
            selection(+el.dataset.r!, +el.dataset.c!, e.shiftKey, e.metaKey || e.ctrlKey)
          }}
          onPointerMove={(e) => {
            if (!drag.current) return
            const root = e.currentTarget.getRootNode() as ShadowRoot
            const el = root
              .elementFromPoint(e.clientX, e.clientY)
              ?.closest<HTMLElement>('td[data-r]')
            if (el && (end.current[0] !== +el.dataset.r! || end.current[1] !== +el.dataset.c!))
              selection(+el.dataset.r!, +el.dataset.c!, true)
          }}
          onPointerUp={() => {
            drag.current = false
          }}
          onPointerCancel={() => {
            drag.current = false
          }}
          onLostPointerCapture={() => {
            drag.current = false
          }}
        >
          {wide && (
            <colgroup>
              <col style={{ width: cellWidth }} />
              {left > 0 && <col style={{ width: left * cellWidth }} />}
              {columns.map((k) => (
                <col key={k} style={{ width: cellWidth }} />
              ))}
              {right < cols && <col style={{ width: (cols - right) * cellWidth }} />}
            </colgroup>
          )}
          <thead>
            <tr>
              <th>
                <button title="Select all cells" onClick={() => headSelect(null, null, false)}>
                  ▦
                </button>
              </th>
              {spacer(left)}
              {columns.map((k) => (
                <th key={k} aria-colindex={k + 2}>
                  <button
                    onClick={(e) => headSelect(null, k, e.metaKey || e.ctrlKey)}
                    onDblClick={() => {
                      if (!m.x.readOnly) onAxis('x', k)
                    }}
                    title={m.x.readOnly || 'Select column. Double-click to edit breakpoint.'}
                  >
                    {label('x', k)}
                  </button>
                </th>
              ))}
              {spacer(cols - right)}
            </tr>
          </thead>
          <tbody>
            {first > 0 && (
              <tr aria-hidden="true">
                <th class="grid-spacer" style={{ height: first * rowHeight }} />
              </tr>
            )}
            {Array.from({ length: last - first }, (_, i) => {
              const r = i + first
              return (
                <tr key={r}>
                  <th>
                    <button
                      onClick={(e) => headSelect(r, null, e.metaKey || e.ctrlKey)}
                      onDblClick={() => {
                        if (!m.y.readOnly) onAxis('y', r)
                      }}
                      title={m.y.readOnly || 'Select row. Double-click to edit breakpoint.'}
                    >
                      {label('y', r)}
                    </button>
                  </th>
                  {spacer(left)}
                  {columns.map((k) => {
                    const { offset, title } = originalCells[r - first][k - left],
                      v = readCell(s.view, m, offset),
                      edited = s.cellChanged(m, offset)
                    const valid =
                      compare &&
                      other &&
                      r < other.y.count &&
                      k < other.x.count &&
                      plane < (other.z?.count ?? 1)
                    const diff = valid
                      ? v - readCell(compare!, other, cellOffset(other, r, k, plane, otherDelta))
                      : NaN
                    const style = valid
                      ? {
                          backgroundColor:
                            diff > 0 ? '#f0b065' : diff < 0 ? '#84b9d5' : 'var(--panel)',
                          color: diff ? '#142432' : 'var(--muted)',
                        }
                      : tableHeat(v, bounds[0], bounds[1], palette, m.kind === 'flag')
                    const value =
                      m.kind === 'flag'
                        ? v
                          ? 'On'
                          : 'Off'
                        : valid
                          ? formatValue(m.data, diff)
                          : m.data.statusRanges
                            ? formatCellValue(s.view, m, offset)
                            : formatValue(m.data, v)
                    return (
                      <td
                        key={k}
                        data-r={r}
                        data-c={k}
                        aria-rowindex={r + 2}
                        aria-colindex={k + 2}
                        role="gridcell"
                        aria-selected={sel.has(r * cols + k)}
                        class={edited ? 'edited' : ''}
                        style={style}
                        title={title}
                      >
                        {value}
                      </td>
                    )
                  })}
                  {spacer(cols - right)}
                </tr>
              )
            })}
            {limit && last < rows && (
              <tr aria-hidden="true">
                <th class="grid-spacer" style={{ height: (rows - last) * rowHeight }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div class="cell-bar">
        <span>{sel.size} selected</span>
        <span class="heat-key">
          Low{' '}
          <i
            style={{
              backgroundImage:
                'linear-gradient(90deg,' +
                [0, 0.25, 0.5, 0.75, 1].map((t) => heat(t, palette).backgroundColor).join(',') +
                ')',
            }}
          />{' '}
          High
        </span>
      </div>
    </section>
  )
}
