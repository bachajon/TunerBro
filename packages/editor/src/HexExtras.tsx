// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'preact/hooks'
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
import { Thumbnail } from './Overview'
import { Waveform, type WaveMemory } from './WavePanel'

interface Props {
  wave: WaveMemory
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
  showWaveform: () => void
  paired: boolean
  pair: () => void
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
        {!props.below && <button onClick={props.showWaveform}>Waveform</button>}
        {['Values', 'Find / edit', 'Bookmarks'].map((t) => (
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
      {paired && (
        <small>
          Current · Reference at same file offsets — {comparison?.name ?? 'opened image'}
          {base.length !== bytes.length ? ' · Different lengths, shared range only' : ''}
        </small>
      )}
      {props.below && <Waveform {...props} />}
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
