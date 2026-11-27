// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { JSX } from 'preact'
import type { Axis, Format, MapItem } from '../../core/src/model'
import { checkItem } from '../../core/src/values'
import { hexRegions, visibleOwners } from './hex-regions'
import type { Controller } from './controller'

const hex = (n: number) => '0x' + n.toString(16).toUpperCase()
const digits = Array.from({ length: 256 }, (_, n) => n.toString(16).toUpperCase().padStart(2, '0'))
const rowHeight = 28

interface HexProps {
  c: Controller
  item?: MapItem
  onSelect: (m: MapItem) => void
  onMap: (offset: number, length: number) => void
}

export function HexInspector({ c, item, onSelect, onMap }: HexProps) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const anchor = useRef(0)
  const dragging = useRef(false)
  const [bounds, setBounds] = useState({ width: 800, height: 400 })
  const [scroll, setScroll] = useState(0)
  const [selection, setSelection] = useState<[number, number] | null>(null)
  const [goto, setGoto] = useState('')
  const [error, setError] = useState('')
  const session = c.session
  const length = session?.bytes.length ?? 0
  const cols = bounds.width < 590 ? 8 : 16
  const total = Math.ceil(length / cols)
  // Browsers cap the pixel height of a single element. Scale its scrollbar
  // while keeping every rendered byte row its natural height.
  const spacerHeight = Math.min(total * rowHeight, 8_000_000)
  const scrollScale = Math.max(
    1,
    (total * rowHeight - bounds.height) / Math.max(1, spacerHeight - bounds.height),
  )
  const logicalScroll = scroll * scrollScale
  const first = Math.max(0, Math.floor(logicalScroll / rowHeight) - 3)
  const last = Math.min(total, first + Math.ceil(bounds.height / rowHeight) + 7)
  const start = first * cols
  const end = Math.min(length, last * cols)
  const regions = useMemo(() => hexRegions(c.pack.items, c.delta), [c.pack.items, c.delta])
  const owners = useMemo(() => visibleOwners(regions, start, end), [regions, start, end])
  const lo = selection ? Math.min(...selection) : -1
  const hi = selection ? Math.max(...selection) : -1
  const selectedOwner = useMemo(
    () => (lo < 0 ? undefined : visibleOwners(regions, lo, lo + 1)[0]),
    [regions, lo],
  )

  useLayoutEffect(() => {
    const scroller = box.current
    if (!scroller) return
    const size = () => setBounds({ width: scroller.clientWidth, height: scroller.clientHeight })
    size()
    const observer = new ResizeObserver(size)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [session])
  function reveal(offset: number) {
    const el = box.current
    if (!el) return
    const top = Math.floor(offset / cols) * rowHeight
    const logicalTop = el.scrollTop * scrollScale
    if (top < logicalTop || top + rowHeight > logicalTop + el.clientHeight)
      el.scrollTop = Math.max(0, (top - rowHeight * 2) / scrollScale)
    setScroll(el.scrollTop)
  }
  function select(offset: number, extend = false) {
    const n = Math.min(length - 1, Math.max(offset, 0))
    if (n < 0) return
    if (!extend) anchor.current = n
    setSelection([anchor.current, n])
    setError('')
  }
  useLayoutEffect(() => {
    const address = item ? item.data.offset + c.delta : 0
    select(address)
    reveal(address)
  }, [session, item?.id, item?.data.offset, c.delta, cols])
  useEffect(() => {
    const up = () => {
      dragging.current = false
    }
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [])
  if (!session) return null

  function go(e: Event) {
    e.preventDefault()
    const text = goto.trim().replace(/^0x/i, '')
    const n = Number.parseInt(text, 16)
    if (!/^[a-f0-9]+$/i.test(text) || !Number.isSafeInteger(n) || n >= length) {
      setError('Enter a hex file offset from 0 through ' + hex(length - 1) + '.')
      return
    }
    select(n)
    reveal(n)
    box.current?.focus()
  }
  function key(e: JSX.TargetedKeyboardEvent<HTMLDivElement>) {
    const current = selection?.[1] ?? start
    const page = cols * Math.max(1, Math.floor(bounds.height / rowHeight) - 1)
    const move: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: cols,
      ArrowUp: -cols,
      PageDown: page,
      PageUp: -page,
    }
    let next = current
    if (Object.hasOwn(move, e.key)) next += move[e.key]
    else if (e.key === 'Home') next = e.ctrlKey || e.metaKey ? 0 : current - (current % cols)
    else if (e.key === 'End')
      next = e.ctrlKey || e.metaKey ? length - 1 : current - (current % cols) + cols - 1
    else if (e.key === 'Escape') {
      setSelection(null)
      return
    } else if (e.key === 'Enter' && selectedOwner) {
      onSelect(selectedOwner.item)
      return
    } else return
    e.preventDefault()
    next = Math.max(0, Math.min(length - 1, next))
    select(next, e.shiftKey)
    reveal(next)
  }
  const cursor = selection?.[1]
  const mouseOffset = (target: EventTarget | null) =>
    target instanceof Element ? target.closest<HTMLElement>('[data-byte]')?.dataset.byte : undefined
  const bytes = session.bytes
  const v = session.view
  return (
    <section class="tb-inspector" aria-label="Hex inspector">
      <div class="tb-inspect-tools">
        <form onSubmit={go}>
          <label>
            File offset
            <input
              spellcheck={false}
              aria-label="Go to file offset"
              placeholder="0x000000"
              value={goto}
              onInput={(e) => setGoto(e.currentTarget.value)}
            />
          </label>
          <button type="submit">Go</button>
        </form>
        <button type="button" disabled={lo < 0} onClick={() => onMap(lo, hi - lo + 1)}>
          Map selection
        </button>
        {selectedOwner && (
          <button type="button" onClick={() => onSelect(selectedOwner.item)}>
            Open map
          </button>
        )}
      </div>
      {error && (
        <div role="alert" class="tb-inspect-error">
          {error}
        </div>
      )}
      <div class="tb-hex-legend">
        <span data-role="header">Header</span>
        <span data-role="axis">Axis</span>
        <span data-role="data">Values</span>
        <span data-role="edit">Edited</span>
      </div>
      <div
        class="tb-hex-scroll"
        ref={box}
        role="grid"
        tabIndex={0}
        aria-label="Image bytes"
        aria-rowcount={total}
        aria-colcount={cols}
        aria-multiselectable="true"
        aria-activedescendant={
          cursor !== undefined && cursor >= start && cursor < end ? id + '-' + cursor : undefined
        }
        onScroll={(e) => setScroll(e.currentTarget.scrollTop)}
        onKeyDown={key}
        onPointerDown={(e) => {
          const at = mouseOffset(e.target)
          if (e.button !== 0 || at === undefined) return
          dragging.current = true
          select(Number(at), e.shiftKey)
          box.current?.focus({ preventScroll: true })
          if (e.pointerType === 'mouse') e.preventDefault()
        }}
        onPointerMove={(e) => {
          const at = mouseOffset(e.target)
          if (dragging.current && at !== undefined && Number(at) !== selection?.[1])
            select(Number(at), true)
        }}
        onDblClick={(e) => {
          const at = mouseOffset(e.target)
          const owner = at === undefined ? undefined : owners[Number(at) - start]
          if (owner) onSelect(owner.item)
        }}
      >
        <div class="tb-hex-spacer" style={{ height: spacerHeight }}>
          <div
            class="tb-hex-rows"
            style={{ top: scroll + first * rowHeight - logicalScroll, '--hx-cols': cols }}
          >
            {Array.from({ length: Math.max(0, last - first) }, (_, i) => {
              const address = (first + i) * cols
              const row = bytes.subarray(address, Math.min(address + cols, length))
              return (
                <div role="row" aria-rowindex={first + i + 1} class="tb-hex-row" key={address}>
                  <span aria-hidden="true" class="tb-hex-address">
                    {address.toString(16).toUpperCase().padStart(6, '0')}
                  </span>
                  {Array.from(row, (value, k) => {
                    const at = address + k,
                      owner = owners[at - start]
                    return (
                      <span
                        role="gridcell"
                        aria-colindex={k + 1}
                        aria-selected={at >= lo && at <= hi}
                        id={id + '-' + at}
                        key={at}
                        data-byte={at}
                        title={
                          hex(at) + (owner ? ' · ' + owner.item.name + ' · ' + owner.role : '')
                        }
                        data-role={owner?.role}
                        data-edited={bytes[at] !== session.original[at] || undefined}
                        data-current={(!!item && owner?.item.id === item.id) || undefined}
                      >
                        {digits[value]}
                      </span>
                    )
                  })}
                  <span class="tb-hex-ascii" aria-hidden="true">
                    {Array.from(row, (n) =>
                      n >= 32 && n <= 126 ? String.fromCharCode(n) : '·',
                    ).join('')}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div class="tb-hex-status" aria-live="polite">
        {lo >= 0 ? (
          <>
            <strong>
              {hex(lo)}
              {hi > lo ? ' – ' + hex(hi) : ''}
            </strong>
            <span>
              {hi - lo + 1} {lo === hi ? 'byte' : 'bytes'}
            </span>
            <span>u8 {v.getUint8(lo)}</span>
            {lo + 2 <= length && <span>u16 LE {v.getUint16(lo, true)}</span>}
            {lo + 4 <= length && <span>i32 LE {v.getInt32(lo, true)}</span>}
            {selectedOwner && (
              <span>
                {selectedOwner.item.name} · {selectedOwner.role}
              </span>
            )}
          </>
        ) : (
          'Select a byte'
        )}
      </div>
    </section>
  )
}

interface FormProps {
  c: Controller
  item?: MapItem
  offset: number
  length: number
  onSubmit: (m: MapItem) => void
  onCancel: () => void
}

type DraftKind = MapItem['kind']
const formats = ['u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'f32', 'f64'] as const
const formatKey = (f: Format) => (f.float ? 'f' : f.signed ? 'i' : 'u') + f.bits
const formText = (form: FormData, key: string) => String(form.get(key) ?? '').trim()
const fieldHex = (form: FormData, key: string, label: string) => {
  const raw = formText(form, key).replace(/^0x/i, '')
  if (!/^[\da-f]+$/i.test(raw)) throw new Error(label + ' needs a hexadecimal number.')
  const result = Number.parseInt(raw, 16)
  if (!Number.isSafeInteger(result)) throw new Error(label + ' is too large.')
  return result
}

function numeric(form: FormData, key: string, label: string, fallback?: number): number {
  const s = formText(form, key)
  if (!s && fallback !== undefined) return fallback
  const n = s ? Number(s) : NaN
  if (!Number.isFinite(n)) throw new Error('Enter a finite number for ' + label + '.')
  return n
}
function whole(
  form: FormData,
  key: string,
  label: string,
  min: number,
  max: number,
  fallback?: number,
) {
  const n = numeric(form, key, label, fallback)
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw new Error(`${label} must be a whole number between ${min} and ${max}.`)
  return n
}

function FormatInputs({ prefix, format }: { prefix: string; format: Format }) {
  return (
    <>
      <label>
        Storage
        <select name={prefix + 'type'}>
          {formats.map((type) => (
            <option key={type} value={type} selected={type === formatKey(format)}>
              {type}
            </option>
          ))}
        </select>
      </label>
      <label>
        Byte order
        <select name={prefix + 'order'}>
          <option value="little" selected={!format.big}>
            Little-endian
          </option>
          <option value="big" selected={format.big}>
            Big-endian
          </option>
        </select>
      </label>
      <label>
        Scale
        <input type="number" step="any" name={prefix + 'scale'} defaultValue={format.scale ?? 1} />
      </label>
      <label>
        Offset in units
        <input type="number" step="any" name={prefix + 'add'} defaultValue={format.add ?? 0} />
      </label>
    </>
  )
}

function DisplayInputs({ prefix, format }: { prefix: string; format: Format }) {
  return (
    <>
      <label>
        Quantity
        <input name={prefix + 'name'} defaultValue={format.name ?? ''} />
      </label>
      <label>
        Unit
        <input name={prefix + 'unit'} defaultValue={format.unit ?? ''} />
      </label>
      <label>
        Decimal places
        <input
          type="number"
          name={prefix + 'digits'}
          min={0}
          max={15}
          defaultValue={format.digits ?? 0}
        />
      </label>
    </>
  )
}

function getFormat(form: FormData, prefix: string, old: Format, stored: boolean): Format {
  const f: Format = {
    bits: old.bits,
    unit: formText(form, prefix + 'unit'),
    name: formText(form, prefix + 'name'),
    digits: whole(form, prefix + 'digits', 'Decimal places', 0, 15, 0),
  }
  if (!stored) return f
  const type = formText(form, prefix + 'type') as (typeof formats)[number]
  if (!formats.includes(type)) throw new Error('Choose a supported numeric storage type.')
  const scale = numeric(form, prefix + 'scale', 'Scale', 1)
  if (!scale) throw new Error('The display scale must be nonzero.')
  return {
    ...f,
    bits: Number(type.slice(1)) as Format['bits'],
    float: type[0] === 'f',
    signed: type[0] === 'i',
    big: type !== 'i8' && type !== 'u8' && formText(form, prefix + 'order') === 'big',
    scale,
    add: numeric(form, prefix + 'add', 'Offset in units', 0),
  }
}

const indexAxis = (count: number): Axis => ({
  count,
  offset: 0,
  stride: 2,
  bits: 16,
  labels: Array.from({ length: count }, (_, i) => i),
})

function AxisFields({ prefix, axis, delta }: { prefix: 'x' | 'y'; axis: Axis; delta: number }) {
  const custom =
    axis.labels && (axis.labelText?.some((s) => s !== null) || axis.labels.some((v, i) => v !== i))
  const [source, setSource] = useState(axis.labels ? (custom ? 'fixed' : 'index') : 'stored')
  return (
    <details class="tb-def-details">
      <summary>{prefix.toUpperCase()} axis</summary>
      <div class="tb-def-fields">
        <label>
          Breakpoints
          <select
            name={prefix + 'source'}
            value={source}
            onChange={(e) => setSource(e.currentTarget.value)}
          >
            <option value="index">Index numbers</option>
            <option value="fixed">Fixed labels</option>
            <option value="stored">Stored in image</option>
          </select>
        </label>
        {source === 'fixed' && (
          <label class="tb-def-wide">
            Labels, one per line
            <textarea
              rows={3}
              name={prefix + 'labels'}
              defaultValue={
                axis.labels?.map((n, i) => axis.labelText?.[i] ?? String(n)).join('\n') ?? ''
              }
            />
          </label>
        )}
        {source === 'stored' && (
          <>
            <label>
              File offset (hex)
              <input
                required
                name={prefix + 'address'}
                defaultValue={hex(axis.labels ? delta : axis.offset + delta)}
                spellcheck={false}
              />
            </label>
            <label>
              Stride (bytes)
              <input
                type="number"
                min={1}
                name={prefix + 'stride'}
                defaultValue={axis.labels ? '' : axis.stride}
                placeholder="Packed"
              />
            </label>
            <FormatInputs prefix={prefix} format={axis} />
          </>
        )}
        <DisplayInputs prefix={prefix} format={axis} />
      </div>
    </details>
  )
}

function getAxis(form: FormData, prefix: 'x' | 'y', count: number, old: Axis, delta: number): Axis {
  const source = formText(form, prefix + 'source')
  const f = getFormat(form, prefix, old, source === 'stored')
  if (source === 'stored') {
    const offset = fieldHex(form, prefix + 'address', prefix.toUpperCase() + ' file offset') - delta
    const stride = whole(form, prefix + 'stride', 'Axis stride', f.bits / 8, 0xffffffff, f.bits / 8)
    return { ...f, offset, stride, count }
  }
  const a = { ...indexAxis(count), ...f }
  if (source === 'fixed') {
    const rows = formText(form, prefix + 'labels').split(/\r?\n/)
    if (rows.length !== count)
      throw new Error(`${prefix.toUpperCase()} needs ${count} labels, one per line.`)
    const names = rows.map((s) => (s.trim() && Number.isFinite(Number(s)) ? null : s))
    a.labels = rows.map((s, i) => (names[i] === null ? Number(s) : i))
    if (names.some((s) => s !== null)) a.labelText = names
  }
  return a
}

function initialDraft(fileOffset: number, length: number, delta: number): MapItem {
  const bits = length % 2 === 0 ? 16 : 8
  const count = Math.max(1, Math.floor(length / (bits / 8)))
  let cols = Math.min(4096, count)
  if (count > 40) {
    cols = Math.min(32, count)
    while (cols > 1 && count % cols) cols--
  }
  const rows = Math.min(4096, Math.ceil(count / cols))
  const offset = fileOffset - delta
  return {
    id: '',
    name: '',
    origin: 'user',
    kind: length <= 2 ? 'value' : 'table',
    address: offset,
    x: indexAxis(cols),
    y: indexAxis(rows),
    data: { bits, offset, colStride: bits / 8, rowStride: (cols * bits) / 8 },
  }
}

function DefinitionFields({ c, item, offset, length, onSubmit, onCancel }: FormProps) {
  const original = useMemo(
    () => item ?? initialDraft(offset, length, c.delta),
    [item, offset, length, c.delta],
  )
  const [kind, setKind] = useState<DraftKind>(original.kind)
  const [error, setError] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const locked =
    !!original.z ||
    original.kind === 'measurement' ||
    original.kind === 'ascii' ||
    !!original.data.statusRanges ||
    !!original.x.derived ||
    !!original.y.derived ||
    !!original.data.conversion ||
    !!original.data.math ||
    (original.data.bits === 64 && !original.data.float) ||
    !!original.x.conversion ||
    !!original.y.conversion ||
    !!original.x.math ||
    !!original.y.math ||
    (!!original.mask && original.kind !== 'flag')
  useEffect(() => {
    formRef.current?.querySelector<HTMLInputElement>('[name="name"]')?.focus()
  }, [])

  function submit(e: JSX.TargetedSubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!c.session) return
    try {
      const form = new FormData(e.currentTarget)
      const name = formText(form, 'name')
      if (!name) throw new Error('Give the definition a name.')
      const m: MapItem = {
        ...original,
        name,
        origin: 'user',
        id: original.id || 'user-' + crypto.randomUUID(),
        category: formText(form, 'category'),
        note: formText(form, 'note'),
      }
      if (!locked) {
        const format = getFormat(form, 'd', original.data, true)
        const at = fieldHex(form, 'daddress', 'Data file offset') - c.delta
        const cols = kind === 'table' ? whole(form, 'cols', 'Columns', 1, 4096) : 1
        const rows = kind === 'table' ? whole(form, 'rows', 'Rows', 1, 4096) : 1
        const width = format.bits / 8
        const colStride =
          kind === 'table'
            ? whole(form, 'colStride', 'Column stride', width, 0xffffffff, width)
            : width
        const rowStride =
          kind === 'table'
            ? whole(form, 'rowStride', 'Row stride', width, 0xffffffff, cols * colStride)
            : width
        if (
          cols > 1 &&
          rows > 1 &&
          colStride < (rows - 1) * rowStride + width &&
          rowStride < (cols - 1) * colStride + width
        ) {
          throw new Error('The row and column strides would overlap values.')
        }
        m.x = kind === 'table' ? getAxis(form, 'x', cols, original.x, c.delta) : indexAxis(1)
        m.y = kind === 'table' ? getAxis(form, 'y', rows, original.y, c.delta) : indexAxis(1)
        m.data = { ...format, offset: at, colStride, rowStride }
        m.kind = kind
        delete m.mask
        if (kind === 'flag') {
          const mask = fieldHex(form, 'mask', 'Bit mask')
          if (format.float || mask < 1 || mask >= 2 ** format.bits)
            throw new Error('Use an integer storage type and a mask within that width.')
          m.mask = mask
          m.data.signed = false
        }
        const sameGeometry =
          original.kind === kind &&
          original.x.count === cols &&
          original.y.count === rows &&
          original.data.offset === at &&
          original.data.bits === format.bits &&
          original.data.colStride === colStride &&
          original.data.rowStride === rowStride
        if (!sameGeometry || !original.end) {
          m.address = at
          delete m.end
        }
        if (!sameGeometry) delete m.shift
      }
      checkItem(m, c.session.bytes.length, c.delta)
      onSubmit(m)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <form
      class="tb-def-form"
      ref={formRef}
      onSubmit={submit}
      onInput={() => {
        if (error) setError('')
      }}
    >
      <div class="tb-def-fields">
        <label class="tb-def-wide">
          Map name
          <input name="name" required defaultValue={original.name} placeholder="Untitled map" />
        </label>
        <label>
          Category
          <input name="category" defaultValue={original.category ?? ''} />
        </label>
        <label>
          Item type
          <select
            value={kind}
            disabled={locked}
            onChange={(e) => setKind(e.currentTarget.value as DraftKind)}
          >
            <option value="table">Table</option>
            <option value="value">Value</option>
            <option value="flag">Bit flag</option>
            {original.kind === 'ascii' && <option value="ascii">Text</option>}
            {original.kind === 'measurement' && <option value="measurement">Measurement</option>}
          </select>
        </label>
        <label class="tb-def-wide">
          Description
          <textarea name="note" rows={2} defaultValue={original.note ?? ''} />
        </label>
      </div>
      {locked ? (
        <p>This item's imported layout and conversion are preserved.</p>
      ) : (
        <>
          <fieldset>
            <legend>Value storage</legend>
            <div class="tb-def-fields">
              <label>
                File offset (hex)
                <input
                  name="daddress"
                  required
                  spellcheck={false}
                  defaultValue={hex(original.data.offset + c.delta)}
                />
              </label>
              {kind === 'flag' && (
                <label>
                  Bit mask (hex)
                  <input name="mask" required defaultValue={hex(original.mask ?? 1)} />
                </label>
              )}
              <FormatInputs prefix="d" format={original.data} />
              {kind === 'table' && (
                <>
                  <label>
                    Columns
                    <input
                      type="number"
                      min={1}
                      max={4096}
                      name="cols"
                      defaultValue={original.x.count}
                    />
                  </label>
                  <label>
                    Rows
                    <input
                      type="number"
                      min={1}
                      max={4096}
                      name="rows"
                      defaultValue={original.y.count}
                    />
                  </label>
                  <label>
                    Column stride (bytes)
                    <input
                      type="number"
                      min={1}
                      name="colStride"
                      defaultValue={
                        original.data.colStride === original.data.bits / 8
                          ? ''
                          : original.data.colStride
                      }
                      placeholder="Packed"
                    />
                  </label>
                  <label>
                    Row stride (bytes)
                    <input
                      type="number"
                      min={1}
                      name="rowStride"
                      defaultValue={
                        original.data.rowStride === original.data.colStride * original.x.count
                          ? ''
                          : original.data.rowStride
                      }
                      placeholder="Packed"
                    />
                  </label>
                </>
              )}
              <DisplayInputs prefix="d" format={original.data} />
            </div>
          </fieldset>
          {kind === 'table' && (
            <>
              <AxisFields prefix="x" axis={original.x} delta={c.delta} />
              <AxisFields prefix="y" axis={original.y} delta={c.delta} />
            </>
          )}
        </>
      )}
      {error && (
        <p role="alert" class="tb-inspect-error">
          {error}
        </p>
      )}
      <div class="tb-def-actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" class="primary">
          Save definition
        </button>
      </div>
    </form>
  )
}

export function DefinitionForm(props: FormProps) {
  return <DefinitionFields key={props.item?.id ?? props.offset + '-' + props.length} {...props} />
}
