// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { MapItem } from '../../core/src/model'
import {
  cellOffset,
  formatCellValue,
  parseDisplayInput,
  readCell,
  readOnlyReason,
} from '../../core/src/values'
import type { Controller } from './controller'
import { Paging } from './Changes'

function ConstantRow({ c, item }: { c: Controller; item: MapItem }) {
  const session = c.session!
  const offset = cellOffset(item, 0, 0, 0, c.delta)
  let reason = readOnlyReason(item)
  let unit = item.data.unsupportedEquation ? '' : item.data.unit
  let value: string
  try {
    if (item.data.bits === 64 && !item.data.float) {
      const raw = item.data.signed
        ? session.view.getBigInt64(offset, !item.data.big)
        : session.view.getBigUint64(offset, !item.data.big)
      value = raw.toString() + ' raw'
      unit = ''
    } else value = formatCellValue(session.view, item, offset)
  } catch (err) {
    reason ??= err instanceof Error ? err.message : String(err)
    value = 'Unavailable'
    unit = ''
  }
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const editing = draft !== null
  const initial = useRef('')
  const restoreFocus = useRef(false)
  useLayoutEffect(() => {
    setDraft(null)
    setError('')
  }, [item, session, c.delta])
  useLayoutEffect(() => {
    if (editing) input.current?.select()
    else if (restoreFocus.current) {
      trigger.current?.focus()
      restoreFocus.current = false
    }
  }, [editing])
  function close() {
    restoreFocus.current = true
    setDraft(null)
    setError('')
  }
  function apply() {
    if (draft === null || reason) return
    try {
      if (draft !== initial.current) {
        const next = parseDisplayInput(item.data, draft)
        const label = 'Set ' + item.name
        if (session.edit(label, item, [[0, 0]], () => next, 0, c.delta)) c.changed(label)
      }
      close()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }
  return (
    <li class="constant-row">
      <div class="constant-info">
        <strong>{item.name}</strong>
        {session.cellChanged(item, offset) && <small class="chip">Edited</small>}
        {item.note && <p>{item.note}</p>}
        {reason && <p>Read only · {reason}</p>}
      </div>
      {editing ? (
        <form
          class="constant-value"
          onSubmit={(e) => {
            e.preventDefault()
            apply()
          }}
        >
          <input
            ref={input}
            aria-label={item.name}
            value={draft ?? ''}
            aria-invalid={!!error}
            onInput={(e) => {
              setDraft(e.currentTarget.value)
              setError('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                close()
              }
            }}
          />
          {unit && <span>{unit}</span>}
          <button type="submit" aria-label={'Apply ' + item.name}>
            Apply
          </button>
          <button type="button" aria-label={'Cancel ' + item.name} onClick={close}>
            Cancel
          </button>
          {error && <small role="alert">{error}</small>}
        </form>
      ) : (
        <div class="constant-value">
          <button
            ref={trigger}
            class="constant-number"
            disabled={!!reason}
            aria-label={'Edit ' + item.name + ', ' + [value, unit].filter(Boolean).join(' ')}
            onClick={() => {
              initial.current =
                item.data.conversion?.kind === 'verbal'
                  ? value
                  : String(readCell(session.view, item, offset))
              setDraft(initial.current)
            }}
          >
            {value}
          </button>
          {unit && <span>{unit}</span>}
        </div>
      )}
    </li>
  )
}

const pageSize = 40
export function Constants({ c }: { c: Controller }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const constants = useMemo(
    () =>
      c.pack.items.filter(
        (m) => m.kind === 'value' && m.x.count === 1 && m.y.count === 1 && (m.z?.count ?? 1) === 1,
      ),
    [c.pack.items],
  )
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return constants.filter(
      (m) => !query || [m.name, m.note, m.category].some((v) => v?.toLowerCase().includes(query)),
    )
  }, [constants, search])
  const current = Math.min(page, Math.max(0, Math.ceil(filtered.length / pageSize) - 1))
  return (
    <section class="pane constants-pane" aria-label="Calibration constants">
      <header class="pane-title">
        <h2>Constants</h2>
        {constants.length > 0 && (
          <input
            type="search"
            aria-label="Filter constants"
            placeholder="Filter constants"
            value={search}
            onInput={(e) => {
              setSearch(e.currentTarget.value)
              setPage(0)
            }}
          />
        )}
      </header>
      {filtered.length ? (
        <ul class="constant-list">
          {filtered.slice(current * pageSize, (current + 1) * pageSize).map((m) => (
            <ConstantRow key={m.id + '/' + c.delta + '/' + m.data.offset} item={m} c={c} />
          ))}
        </ul>
      ) : (
        <p class="constant-empty">
          {constants.length
            ? 'No constants match your filter.'
            : 'This definition contains no scalar constants.'}
        </p>
      )}
      <Paging
        scope="constants"
        page={current}
        count={Math.ceil(filtered.length / pageSize)}
        setPage={setPage}
      />
    </section>
  )
}
