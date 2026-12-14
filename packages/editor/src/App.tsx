// SPDX-License-Identifier: AGPL-3.0-or-later
import { offline } from './assets'
import { selectedA2lFiles } from './a2l-file'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import {
  cellOffset,
  families,
  familyPairs,
  copyFamily,
  axisValue,
  dataView,
  parseAddressOffset,
  readCell,
  detectPlatform,
  checkItem,
  axisValueEdits,
  patchState,
  yamahaPatches,
  applyPatch,
} from '../../core/src'
import type { DefinitionPack, MapItem, Family } from '../../core/src'
import { PRODUCT_NAME, type Controller, type Theme } from './controller'
import { createPortal } from 'preact/compat'
import { Credit, FlashShell, sections, type Section } from './FlashShell'
import { Discover, Overview } from './Overview'
import { readProject, saveProject } from './project'
import { readImage, imagePattern, textImage, type LocalImage } from './image-formats'
import { cellAt, download, mapCsv, identityNote, type Mark, type Reference } from './local-tools'
import { Landing, type TourView } from './Landing'
import { startTour, focusCell } from './live-demo'
import { MapList, type MapRow } from './MapList'
import { ComputedValues } from './ComputedValues'
import { SaveSummary } from './SaveSummary'
import type { ChangeReport } from './changes-engine'
import { Changes } from './Changes'
import { HostPatches } from './HostPatches'
import { Constants } from './Constants'
import { Plot, type PlotCorner } from './Plot'
import { YOTAFLASH_CLASSIC } from './heat'
import { Grid } from './Grid'
import { TextRecord } from './TextRecord'
import { Dialog } from './Dialog'
import { HexInspector, DefinitionForm } from './Inspector'
import { MapWaveform, Waveform, type WaveMemory } from './WavePanel'
import { fitMap } from './wave-viewport'
import {
  clearRecent,
  recentEnabled,
  storeRecentPreference,
  remember,
  fingerprint,
  rememberNotes,
  listRecent,
  type Recent,
} from './storage'
import { demo } from '../../../fixtures/demo'

type Pop =
  | 'more'
  | 'files'
  | 'copy'
  | 'definition'
  | 'save'
  | 'patches'
  | 'settings'
  | 'find'
  | 'form'
  | 'axis'
  | 'compare'
  | null
interface FileHandle {
  getFile(): Promise<File>
  createWritable(): Promise<{ write: (b: Uint8Array) => Promise<void>; close: () => Promise<void> }>
}
const hex = (n: number) =>
  (n < 0 ? '−0x' : '0x') + Math.abs(n).toString(16).toUpperCase().padStart(6, '0')
function fuzzy(name: string, query: string) {
  const text = name.toLowerCase()
  let at = 0
  for (const ch of query.toLowerCase()) {
    if (ch === ' ') continue
    at = text.indexOf(ch, at)
    if (at < 0) return false
    at++
  }
  return true
}
export function App({ c, toolbarRoot }: { c: Controller; toolbarRoot?: HTMLElement }) {
  const [discovering, setDiscovering] = useState(false)
  const [, refresh] = useState(0),
    [pop, setPop] = useState<Pop>(null),
    [section, setSection] = useState<Section>('maps')
  const [selected, selectId] = useState(''),
    [plane, setPlane] = useState(0),
    [filter, setFilter] = useState(''),
    [every, setEvery] = useState(false),
    [drawer, setDrawer] = useState(false)
  const [palette, setPalette] = useState(toolbarRoot ? YOTAFLASH_CLASSIC : 2),
    [accent, setAccent] = useState<string>(c.options.accent ?? 'automatic'),
    [cursor, setCursor] = useState({ ...(c.preview ? focusCell : { r: 0, c: 0 }), serial: 0 })
  const [definitionEdit, setDefEdit] = useState<{ item?: MapItem; offset: number; length: number }>(
    { offset: 0, length: 1 },
  )
  const [axisEdit, setAxisEdit] = useState<{ a: 'x' | 'y'; index: number; value: string }>({
    a: 'x',
    index: 0,
    value: '',
  })
  const [dimension, setDimension] = useState(0),
    [source, setSource] = useState(''),
    [dest, setDest] = useState('')
  const [save, setSave] = useState<{
    revision: number
    session: typeof c.session
    action?: string
    report: ChangeReport
  }>()
  const [comparison, setComparison] = useState<Reference>()
  const [marks, setMarks] = useState<Mark[]>([])
  const defaultLayout = c.options.standalone ? 'bottom' : 'standard'
  const [layout, setLayout] = useState(defaultLayout),
    [paired, pair] = useState(false)
  const [hexAt, setHexAt] = useState<number>()
  const notesDirty = useRef(false)
  const tracked = useRef<{ session: typeof c.session; id: string }>()
  const generation = useRef(0)

  const [recent, setRecent] = useState<Recent[]>([]),
    [optIn, setOptIn] = useState(() => recentEnabled(c.options.persistence))
  const rememberEnabled = useRef(optIn)
  rememberEnabled.current = optIn
  const [mapOffset, setMapOffset] = useState('0'),
    [search, setSearch] = useState(''),
    [dark, setDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  const [listWidth, setListWidth] = useState(224),
    [plotExpanded, setPlotExpanded] = useState(false),
    [plotCorner, setPlotCorner] = useState<PlotCorner>('bottom-right'),
    [dragging, setDragging] = useState(false)
  const file = useRef<HTMLInputElement>(null),
    def = useRef<HTMLInputElement>(null),
    compareFile = useRef<HTMLInputElement>(null),
    compareDef = useRef<HTMLInputElement>(null)
  const picker = useRef<FileHandle>(),
    fileEpoch = useRef(0)
  const s = c.session,
    items = c.pack.items,
    fs = useMemo(() => families(items), [items])
  // A replacement file or definition can change the sample format at the same offset.
  const [loadId, setLoadId] = useState(0)
  const wave = useMemo<WaveMemory>(() => ({}), [loadId, items, c.delta])
  const item = items.find((m) => m.id === selected) ?? items[0],
    family = fs.find((f) => f.members.some((member) => member.item === item)),
    member = family?.members.find((x) => x.item === item)
  const view = useMemo(() => (comparison ? dataView(comparison.data) : undefined), [comparison])
  const compareItem = useMemo(() => {
    if (!item || !comparison) return
    const peers = comparison.items?.filter((m) => m.name === item.name)
    if (peers && (peers.length !== 1 || items.filter((m) => m.name === item.name).length !== 1))
      return
    const target = peers?.[0] ?? item
    if (target)
      try {
        checkItem(target, comparison.data.length, comparison.delta)
        return target
      } catch {
        /* A different layout can be loaded for comparison. */
      }
  }, [item, comparison, items])
  function select(m: MapItem, r = 0, k = 0, targetPlane = 0) {
    setHexAt(undefined)
    selectId(m.id)
    setCursor((q) => ({ r, c: k, serial: q.serial + 1 }))
    setPlane(targetPlane)
    setDrawer(false)
  }
  function openTable(m: MapItem, row = 0, col = 0, targetPlane = 0) {
    select(m, row, col, targetPlane)
    setPlotExpanded(false)
    setSection('maps')
  }
  const handle = (fn: () => void | Promise<unknown>) => {
    try {
      void Promise.resolve(fn()).catch((e) => c.fail(e))
    } catch (e) {
      c.fail(e)
    }
  }
  const close = () => setPop(null)
  useEffect(() => {
    const draw = () => refresh((n) => n + 1)
    c.onDraw.add(draw)
    const off = c.on('change', (d) => {
      if ((d as { type: string }).type === 'open') {
        setLoadId((id) => id + 1)
        setHexAt(undefined)
        setDiscovering(false)
        setDrawer(false)
        setLayout(defaultLayout)
        pair(false)
        setMarks([])
        notesDirty.current = false
        tracked.current = undefined
        generation.current++
        selectId('')
        setSection('maps')
        setPlotExpanded(false)
        setFilter('')
        setComparison(undefined)
        setPlane(0)
        setCursor((q) => ({ ...(c.preview ? focusCell : { r: 0, c: 0 }), serial: q.serial + 1 }))
        setPop(null)
        picker.current = undefined
      }
    })
    const media = matchMedia('(prefers-color-scheme: dark)'),
      update = () => setDark(media.matches)
    media.addEventListener('change', update)
    const guard = (e: BeforeUnloadEvent) => {
      if (c.unsaved || notesDirty.current) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', guard)
    return () => {
      c.onDraw.delete(draw)
      off()
      window.removeEventListener('beforeunload', guard)
      media.removeEventListener('change', update)
    }
  }, [c, defaultLayout])
  useEffect(() => {
    let active = true
    if (optIn)
      handle(async () => {
        const files = await listRecent()
        if (active) setRecent(files)
      })
    return () => {
      active = false
    }
  }, [optIn])
  useEffect(() => {
    const trackedFile = tracked.current
    if (!s || !optIn || !trackedFile || trackedFile.session !== s) return
    const { id } = trackedFile
    const notes = { marks, pack: c.pack, delta: c.delta },
      name = c.name
    const version = generation.current
    handle(async () => {
      if (!(await rememberNotes(name, id, notes)) || !rememberEnabled.current) return
      if (s === c.session && generation.current === version) notesDirty.current = false
      setRecent((files) =>
        files.map((f) => (f.name === name && f.fingerprint === id ? { ...f, notes } : f)),
      )
    })
  }, [s, marks, c.pack, c.delta, optIn])
  async function openRecent(file: Recent) {
    if (!proceed()) return
    const notes = file.notes
    if (
      !(await c.open(file.name, file.bytes, notes?.pack, {
        delta: notes?.delta,
        demo: false,
        edits: notes ? [] : undefined,
      }))
    )
      return
    if (file.fingerprint) tracked.current = { session: c.session, id: file.fingerprint }
    setMarks(notes?.marks ?? [])
  }
  function proceed() {
    return (!c.unsaved && !notesDirty.current) || window.confirm('Discard unsaved changes?')
  }
  function jump(n: number, candidate?: MapItem) {
    if (candidate && s) {
      // Preview the proposed storage without installing an unverified definition.
      const step = n % 2 ? 1 : 2
      wave.view = {
        at: n,
        format: { step, little: !candidate.data.big, signed: !!candidate.data.signed },
        range: fitMap(s.bytes.length, step, candidate, c.delta),
        overlay: true,
      }
      setLayout('bottom')
    } else if (c.preview) {
      setLayout('full')
      pair(true)
    }
    setHexAt(n)
    setSection('hex')
  }
  function inspectWaveform(at: number) {
    setLayout(layout === 'split' || layout === 'full' ? 'full' : 'bottom')
    jump(at)
  }
  async function saveWorkspace() {
    if (!s) return
    const revision = c.revision,
      name = c.name,
      version = generation.current
    const data = await saveProject({
      name,
      original: s.original,
      bytes: s.bytes,
      pack: c.pack,
      delta: c.delta,
      marks,
      comparison,
      base: c.base,
      demo: c.isDemo,
      view: {
        layout,
        paired,
        section,
        selected: item?.id ?? '',
        plane,
        offset: hexAt ?? (item ? item.data.offset + c.delta : 0),
        corner: plotCorner,
      },
    })
    download(data, name.replace(/\.[^.]+$/, '') + '.tbr')
    if (c.session === s && revision === c.revision && version === generation.current)
      notesDirty.current = false
    close()
  }
  async function imageData(f: File) {
    return textImage.test(f.name) ? c.work<LocalImage>({ kind: 'image', file: f }) : readImage(f)
  }
  async function openFile(f: File, h?: FileHandle) {
    if (!proceed()) return false
    const epoch = ++fileEpoch.current
    if (/\.tbr$/i.test(f.name)) {
      const p = await readProject(f)
      if (
        epoch !== fileEpoch.current ||
        !(await c.open(p.name, p.original, p.pack, p)) ||
        epoch !== fileEpoch.current
      )
        return false
      const m = p.pack.items.find((m) => m.id === p.view.selected) ?? p.pack.items[0]
      setMarks(p.marks)
      setComparison(p.comparison)
      setPlotCorner(p.view.corner as PlotCorner)
      setLayout(p.view.layout ?? defaultLayout)
      pair(p.view.paired ?? false)
      if (m) {
        const cell = cellAt(m, p.view.offset, p.delta)
        select(m, cell?.[0] ?? 0, cell?.[1] ?? 0, Math.min(p.view.plane, (m.z?.count ?? 1) - 1))
      }
      setHexAt(p.view.offset)
      setSection(p.view.section as Section)
      return true
    }
    const { bytes, base } = await imageData(f)
    if (epoch !== fileEpoch.current) return
    const id =
      optIn && base === undefined ? await fingerprint(bytes).catch(() => undefined) : undefined
    if (epoch !== fileEpoch.current) return
    const notes =
      id && rememberEnabled.current
        ? recent.find((r) => r.name === f.name && r.fingerprint === id)?.notes
        : undefined
    if (
      !(await c.open(f.name, bytes, notes?.pack, {
        base,
        delta: notes?.delta,
        demo: false,
        edits: notes ? [] : undefined,
      })) ||
      epoch !== fileEpoch.current
    )
      return
    if (notes) setMarks(notes.marks)
    if (base === undefined) picker.current = h
    else c.log('Imported at ' + hex(base) + ' · gaps filled with FF · exports as BIN')
    if (rememberEnabled.current && base === undefined) {
      const session = c.session
      try {
        if (id) tracked.current = { session, id }
        await remember({ name: f.name, bytes, opened: Date.now(), fingerprint: id, notes })
        if (rememberEnabled.current) setRecent(await listRecent())
      } catch {
        c.log('Local history unavailable. Save a project to retain notes and definitions.')
      }
    }
    return true
  }
  async function loadComparison(f: File) {
    const session = c.session
    const { bytes: data, base } = await imageData(f)
    if (!session || session !== c.session) return
    const d = detectPlatform(data)?.detection
    const sameLayout =
      d && c.d
        ? d.platformId === c.d.platformId && d.calibrationId === c.d.calibrationId
        : !d && !c.d && data.length === session.bytes.length && base === c.base
    const delta = sameLayout
      ? c.delta + (c.base ?? c.d?.flashBase ?? 0) - (base ?? d?.flashBase ?? 0)
      : (d?.definitionOffset ?? 0)
    setComparison({ name: f.name, data, d, base, delta, items: sameLayout ? undefined : [] })
    setPop('compare')
  }
  async function pick() {
    if (offline) {
      file.current?.click()
      return
    }
    const show = (window as Window & { showOpenFilePicker?: (o: unknown) => Promise<FileHandle[]> })
      .showOpenFilePicker
    if (!show) {
      file.current?.click()
      return
    }
    try {
      const [h] = await show.call(window, {
        types: [
          {
            description: 'Calibration image',
            accept: {
              'application/octet-stream':
                '.bin,.rom,.ori,.mod,.hex,.ihex,.s19,.s28,.s37,.srec,.mot,.tbr'.split(','),
            },
          },
        ],
      })
      if (h) await openFile(await h.getFile(), h)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') throw e
    }
  }
  async function loadDefs(files: File[], delta?: number) {
    if (!c.confirmDefinitionReplacement()) return
    const primary = files.find((f) => /\.(a2l|xdf|json)$/i.test(f.name)) ?? files[0]
    if (!primary) return
    const include = selectedA2lFiles(primary, files)
    const previous = c.pack
    const session = c.session
    await c.loadDefinition(primary, include, delta)
    if (session !== c.session || previous === c.pack) return
    setLoadId((id) => id + 1)
    setHexAt(undefined)
    selectId('')
    setPlane(0)
    setCursor((q) => ({ r: 0, c: 0, serial: q.serial + 1 }))
    close()
  }
  async function drop(e: DragEvent) {
    e.preventDefault()
    setDragging(false)
    await openFiles(Array.from(e.dataTransfer?.files ?? []))
  }
  async function openFiles(files: File[]) {
    const images = files.filter((f) => imagePattern.test(f.name) || /\.tbr$/i.test(f.name))
    if (images.length > 2 || (images.length === 2 && images.some((f) => /\.tbr$/i.test(f.name))))
      throw Error('Open one project or select up to two images and a definition.')
    if (images[0] && !(await openFile(images[0]))) return
    if (!images.length && (c.preview || !c.session))
      throw Error('Select a calibration image along with its definition.')
    const defs = files.filter((f) => !images.includes(f))
    if (defs.length) await loadDefs(defs)
    if (images[1]) await loadComparison(images[1])
  }
  const counts = useMemo(() => {
    const res = new Map<string, number>()
    if (!s?.dirty) return res
    let low = Infinity,
      high = -Infinity
    for (const offset of s.changed) {
      low = Math.min(low, offset)
      high = Math.max(high, offset)
    }
    for (const m of items) {
      const n = s.changedCellCount(m, low, high, c.delta)
      if (n) res.set(m.id, n)
    }
    return res
  }, [c.revision, s, items, c.delta])
  const list = useMemo(() => {
    const taken = new Set<string>(),
      rows: MapRow[] = []
    if (!every)
      for (const f of fs) {
        for (const mem of f.members) taken.add(mem.item.id)
        const match = fuzzy(f.name, filter)
          ? f.members[0]
          : f.members.find((v) => fuzzy(v.item.name, filter))
        if (match)
          rows.push({
            name: f.name,
            m: match.item,
            family: f,
            category: match.item.category || 'Maps',
          })
      }
    for (const m of items)
      if (!taken.has(m.id) && fuzzy(m.name, filter))
        rows.push({
          name: m.name,
          m,
          category: m.category || (m.origin === 'scan' ? 'Found maps' : 'Maps'),
        })
    const groups = new Map<string, MapRow[]>()
    for (const row of rows) {
      if (!groups.has(row.category)) groups.set(row.category, [])
      groups.get(row.category)!.push(row)
    }
    return [...groups].map(([cat, rows]) => ({ cat, rows }))
  }, [fs, items, every, filter])
  function openCopy() {
    if (!family || !member) return
    setDimension(0)
    setSource(member.coords[0])
    setDest(family.options[0].find((v) => v !== member.coords[0]) ?? '')
    setPop('copy')
  }
  let pairs: ReturnType<typeof familyPairs> = [],
    pairError = ''
  if (pop === 'copy' && family)
    try {
      pairs = familyPairs(family, dimension, source, dest)
    } catch (e) {
      pairError = (e as Error).message
    }
  async function prepareSave(action?: string) {
    if (!s) return
    const revision = c.revision,
      pack = c.pack
    setPop('save')
    if (action && save?.revision === revision && save.session === s) {
      setSave({ ...save, action })
      return
    }
    setSave(undefined)
    try {
      const report = s.dirty
        ? await c.work<ChangeReport>({
            kind: 'changes',
            current: s.bytes,
            reference: s.original,
            items: pack.items,
            delta: c.delta,
            referenceDelta: c.delta,
          })
        : { maps: [], count: 0, issues: [] }
      if (c.session !== s || c.revision !== revision || c.pack !== pack)
        throw Error('The image or definition changed. Review the current BIN again.')
      setSave({ revision, session: s, action, report })
    } catch (error) {
      close()
      throw error
    }
  }
  async function output(inPlace: boolean) {
    if (!s || !save) return
    if (c.session !== save.session || save.revision !== c.revision)
      throw Error('The image changed. Review a new save summary.')
    const data = await c.getImage(),
      action = c.options.actions?.find((a) => a.id === save.action)
    if (action) await action.run({ name: c.name, bytes: data, original: s.original.slice() })
    else if (inPlace && picker.current) {
      const stream = await picker.current.createWritable()
      await stream.write(data)
      await stream.close()
    } else download(data, c.name.replace(/(\.[^.]+)?$/, '-edited.bin'))
    if (
      (!action || action.marksSaved) &&
      c.session === save.session &&
      save.revision === c.revision
    )
      c.markSaved()
    close()
    c.log(action ? 'Sent edited BIN' : 'Saved ' + data.length.toLocaleString() + ' bytes')
  }
  const history = (redo = false) => {
    const label = redo ? s?.redo() : s?.undo()
    if (label) c.changed((redo ? 'Redid ' : 'Undid ') + label)
  }
  const theme = c.theme === 'system' ? (dark ? 'dark' : 'light') : c.theme
  function definitions() {
    setMapOffset('')
    setPop('definition')
  }
  function selectedAxis(a: 'x' | 'y', index: number) {
    if (!item || !s) return
    setAxisEdit({ a, index, value: String(axisValue(s.view, item[a], index, c.delta)) })
    setPop('axis')
  }
  function applyAxis() {
    if (!item || !s) return
    const axis = item[axisEdit.a],
      i = axisEdit.index,
      want = Number(axisEdit.value)
    if (!axisEdit.value.trim() || !Number.isFinite(want)) throw Error('Enter a finite breakpoint')
    if (item.readOnly || axis.readOnly || axis.derived)
      throw Error(item.readOnly || axis.readOnly || 'Edit breakpoints at their source.')
    if (axis.labels) {
      const labels = [...axis.labels]
      labels[i] = want
      const labelText = axis.labelText?.slice()
      if (labelText) labelText[i] = null
      c.pack = {
        ...c.pack,
        items: items.map((m) =>
          m === item ? { ...m, [axisEdit.a]: { ...axis, labels, labelText }, origin: 'user' } : m,
        ),
      }
      c.definitionEdited('Updated fixed breakpoint. Export the definition to keep it.')
    } else if (s.commit('Edit axis', axisValueEdits(s.view, axis, i, want, c.delta)))
      c.changed('Edit axis')
    close()
  }
  function resizeBrowser(e: PointerEvent) {
    const node = e.currentTarget as HTMLElement,
      start = e.clientX
    node.setPointerCapture(e.pointerId)
    const move = (p: PointerEvent) =>
      setListWidth(Math.min(400, Math.max(160, listWidth + p.clientX - start)))
    const done = () => {
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerup', done)
      node.removeEventListener('pointercancel', done)
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerup', done)
    node.addEventListener('pointercancel', done)
  }
  function shortcuts(e: KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault()
      setSearch('')
      setPop('find')
    } else if (
      (e.metaKey || e.ctrlKey) &&
      ['z', 'y'].includes(e.key.toLowerCase()) &&
      !(e.target instanceof HTMLInputElement)
    ) {
      e.preventDefault()
      history(e.key.toLowerCase() === 'y' || e.shiftKey)
    }
  }
  const flashMenu =
    toolbarRoot && (pop === 'definition' || pop === 'patches' || pop === 'more') ? pop : null
  const metadata = s
    ? [
        c.d?.calibrationId || c.d?.shape || 'Raw image',
        (s.bytes.length / 1048576).toFixed(2) + ' MiB',
        c.base !== undefined
          ? 'Record base ' + hex(c.base) + ' · BIN output'
          : c.d
            ? 'File 0 = flash ' + hex(c.d.flashBase)
            : 'Flash base unspecified',
      ].join(' · ')
    : ''
  const landing = !s || c.preview
  const tourView: TourView =
    section === 'maps' && plotExpanded
      ? 'plot'
      : section === 'overview' && discovering
        ? 'discover'
        : section
  function chooseView(view: TourView) {
    setDrawer(false)
    setDiscovering(view === 'discover')
    setPlotExpanded(view === 'plot')
    if (view === 'hex' && section !== 'hex') {
      setLayout('full')
      pair(true)
    }
    setSection(view === 'plot' ? 'maps' : view === 'discover' ? 'overview' : view)
  }
  function expandDemo() {
    c.preview = false
    c.draw()
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  function reviewCandidate(m: MapItem) {
    setDefEdit({
      item: m,
      offset: m.data.offset + c.delta,
      length: (m.x.count * m.y.count * m.data.bits) / 8,
    })
    setPop('form')
  }
  function openDemo() {
    handle(async () => {
      if (!proceed()) return
      const d = demo()
      await c.open(d.name, d.bytes, d.pack)
    })
  }
  const workspace = s && (
    <>
      {section === 'overview' && discovering && (
        <div class="demo-scan">
          {!c.preview && <button onClick={() => setDiscovering(false)}>Back to overview</button>}
          <Discover guided c={c} comparison={comparison} jump={jump} review={reviewCandidate} />
        </div>
      )}
      {section === 'overview' && !discovering && (
        <Overview
          c={c}
          comparison={comparison}
          jump={jump}
          open={openTable}
          project={() => handle(saveWorkspace)}
          compare={() => setPop('compare')}
          review={reviewCandidate}
        />
      )}
      {section === 'maps' && !item && (
        <div class="raw-image">
          <div class="raw-intro">
            <div>
              <h2>Map this image</h2>
              <p>Load an XDF, A2L or JSON definition, or pick a sample to inspect its bytes.</p>
            </div>
            <div class="buttons">
              <button onClick={() => inspectWaveform(hexAt ?? 0)}>Inspect in Hex</button>
              <button class="primary" onClick={definitions}>
                Load definition
              </button>
            </div>
          </div>
          <Waveform
            key={loadId}
            c={c}
            wave={wave}
            comparison={comparison}
            at={hexAt ?? 0}
            lo={hexAt ?? 0}
            hi={hexAt ?? 0}
            go={setHexAt}
          />
        </div>
      )}
      {section === 'maps' && item && (
        <div
          class={item.kind !== 'ascii' ? 'layout with-grid' : 'layout'}
          style={{ '--list-width': listWidth + 'px' }}
        >
          <button class="mobile-list" onClick={() => setDrawer(!drawer)}>
            {drawer ? 'Close map list' : 'Browse maps'} · {items.length}
          </button>
          <aside class={'browser pane ' + (drawer ? 'open' : '')}>
            <header class="pane-title">
              <h2>Map browser</h2>
              <span class="chip">{items.length}</span>
            </header>
            <input
              type="search"
              placeholder="Find a map…"
              aria-label="Find a map"
              value={filter}
              onInput={(e) => setFilter(e.currentTarget.value)}
            />
            <label class="all-toggle">
              <input
                type="checkbox"
                checked={every}
                onChange={(e) => setEvery(e.currentTarget.checked)}
              />{' '}
              List every item
            </label>
            <MapList groups={list} counts={counts} item={item} family={family} select={select} />
          </aside>
          <div class="resize left" onPointerDown={resizeBrowser} />
          <div class="map-work">
            <div class="map-context">
              <div class="map-heading">
                <div>
                  <div class="map-tags">
                    <span>{item.origin === 'scan' ? 'Found' : item.origin}</span>
                    <button
                      title="Inspect map bytes"
                      onClick={() => jump(hexAt ?? cellOffset(item, 0, 0, plane, c.delta))}
                    >
                      {hex(hexAt ?? item.data.offset + c.delta)}
                    </button>
                    {item.kind !== 'ascii' && (
                      <button
                        title="Export this plane as CSV"
                        onClick={() =>
                          handle(() =>
                            download(
                              mapCsv(s.view, item, plane, c.delta),
                              item.name.replace(/[^a-z0-9_-]/gi, '_') + '-' + (plane + 1) + '.csv',
                            ),
                          )
                        }
                      >
                        CSV
                      </button>
                    )}
                  </div>
                  <h2>{family?.name ?? item.name}</h2>
                </div>
                {!c.preview && item.kind !== 'ascii' && (
                  <MapWaveform
                    c={c}
                    owner={item}
                    at={hexAt ?? cellOffset(item, 0, 0, plane, c.delta)}
                    comparison={comparison}
                    open={(view) => {
                      wave.view = view
                      inspectWaveform(view.at)
                    }}
                  />
                )}
                <button
                  title="Edit map definition"
                  onClick={() => {
                    setDefEdit({
                      item,
                      offset: item.data.offset + c.delta,
                      length: item.data.bits / 8,
                    })
                    setPop('form')
                  }}
                >
                  Edit definition
                </button>
              </div>
              {family && member && (
                <div class="family-controls">
                  {family.dims.map((name, i) => (
                    <label>
                      {name}
                      <select
                        aria-label={name}
                        value={member.coords[i]}
                        onChange={(e) => {
                          const val = e.currentTarget.value
                          const target = family.members
                            .filter((t) => t.coords[i] === val)
                            .sort(
                              (a, b) =>
                                b.coords.filter((v, j) => v === member.coords[j]).length -
                                a.coords.filter((v, j) => v === member.coords[j]).length,
                            )[0]
                          if (target) select(target.item)
                        }}
                      >
                        {family.options[i].map((v) => (
                          <option>{v}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                  <button onClick={openCopy}>Copy across family</button>
                </div>
              )}
              {item.z && (
                <label>
                  Plane{' '}
                  {item.z.count > 128 ? (
                    <input
                      type="number"
                      min={1}
                      max={item.z.count}
                      value={plane + 1}
                      onChange={(e) =>
                        setPlane(
                          Math.min(
                            item.z!.count - 1,
                            Math.max(0, Math.trunc(Number(e.currentTarget.value) || 1) - 1),
                          ),
                        )
                      }
                    />
                  ) : (
                    <select value={plane} onChange={(e) => setPlane(Number(e.currentTarget.value))}>
                      {Array.from({ length: item.z.count }, (_, i) => (
                        <option value={i}>{axisValue(s.view, item.z!, i, c.delta)}</option>
                      ))}
                    </select>
                  )}
                </label>
              )}
              {comparison && (
                <p class="notice">
                  {compareItem
                    ? 'Showing differences against ' + comparison.name
                    : 'No matching item in ' + comparison.name}
                </p>
              )}
            </div>
            {item.kind === 'ascii' ? (
              <TextRecord c={c} item={item} />
            ) : (
              <div class="map-stage" data-corner={plotCorner}>
                <Grid
                  obscured={plotExpanded}
                  c={c}
                  m={item}
                  plane={plane}
                  palette={palette}
                  cursor={cursor}
                  compare={compareItem ? view : undefined}
                  other={compareItem}
                  otherDelta={comparison?.delta}
                  onAxis={selectedAxis}
                  onCursor={(r, k) => setCursor((q) => ({ ...q, r, c: k }))}
                  onOffset={setHexAt}
                />
                <Plot
                  reference={
                    comparison
                      ? compareItem && view
                        ? { view, item: compareItem, delta: comparison.delta }
                        : null
                      : undefined
                  }
                  corner={plotCorner}
                  onCorner={setPlotCorner}
                  expanded={plotExpanded}
                  onExpand={setPlotExpanded}
                  c={c}
                  item={item}
                  family={family}
                  plane={plane}
                  palette={palette}
                  onPick={(m, r, k) => select(m, r, k, Math.min(plane, (m.z?.count ?? 1) - 1))}
                />
              </div>
            )}
          </div>
        </div>
      )}
      {section === 'constants' && <Constants c={c} />}
      {section === 'hex' && (
        <HexInspector
          key={loadId}
          wave={wave}
          layout={layout}
          setLayout={setLayout}
          paired={paired}
          pair={pair}
          comparison={comparison}
          offset={hexAt}
          onOffset={setHexAt}
          marks={marks}
          onMarks={(next) => {
            generation.current++
            notesDirty.current = true
            setMarks(next)
          }}
          c={c}
          item={item}
          onSelect={openTable}
          onMap={(offset, length) => {
            setDefEdit({ offset, length })
            setPop('form')
          }}
        />
      )}
      {section === 'changes' && (
        <Changes jump={jump} c={c} comparison={comparison} onSelect={openTable} />
      )}
    </>
  )
  return (
    <div
      class={
        'tb ' +
        theme +
        ' ' +
        (accent === 'toyota' || (accent === 'automatic' && c.d?.platformId.startsWith('toyota'))
          ? 'toyota'
          : 'yamaha') +
        (toolbarRoot ? ' flash-workbench' : '') +
        (dragging ? ' dropping' : '')
      }
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
      }}
      onDrop={(e) => handle(() => drop(e))}
      onKeyDown={shortcuts}
    >
      <input
        hidden
        type="file"
        ref={file}
        multiple
        aria-label="Open calibration image"
        accept=".bin,.rom,.ori,.mod,.hex,.ihex,.s19,.s28,.s37,.srec,.mot,.tbr,.xdf,.a2l,.json"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          if (files.length) handle(() => openFiles(files))
        }}
      />
      <input
        hidden
        type="file"
        multiple
        ref={def}
        aria-label="Load definition files"
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          handle(() => loadDefs(files, parseAddressOffset(mapOffset)))
        }}
      />
      <input
        hidden
        type="file"
        ref={compareFile}
        aria-label="Comparison image"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (f) handle(() => loadComparison(f))
        }}
      />
      <input
        hidden
        type="file"
        ref={compareDef}
        aria-label="Comparison definition"
        onChange={(e) => {
          const f = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (f && comparison)
            handle(async () => {
              const absolute = comparison.base !== undefined && /\.a2l$/i.test(f.name)
              const pack = await c.work<DefinitionPack & { recommendedFileOffset?: number }>({
                kind: 'parse',
                file: f,
                bytes: comparison.data,
                delta: absolute ? -comparison.base! : comparison.delta,
                detection: comparison.d,
                autoMap: !absolute,
              })
              const delta = pack.recommendedFileOffset ?? comparison.delta
              for (const m of pack.items) checkItem(m, comparison.data.length, delta)
              setComparison({ ...comparison, items: pack.items, delta })
              c.log('Comparing maps by name')
            })
        }}
      />
      {toolbarRoot && c.options.flashShell ? (
        createPortal(
          <FlashShell
            c={c}
            section={section}
            onSection={setSection}
            menu={flashMenu}
            onMenu={(menu) => (menu === 'definition' ? definitions() : setPop(menu))}
            panel={flashMenu && menuContent()}
            metadata={metadata}
            open={() => handle(pick)}
            demo={openDemo}
            history={history}
            save={(action) => handle(() => prepareSave(action))}
            drop={(event) => handle(() => drop(event))}
            shortcuts={shortcuts}
          />,
          toolbarRoot,
        )
      ) : (
        <header class={landing && c.options.standalone ? 'mast tour-header' : 'mast'}>
          <div class="brand">
            <i class="brandmark">
              <i />
              <i />
              <i />
            </i>
            {c.options.hostName ? (
              <div class="host-brand">
                {c.options.hostName} Tune
                <a
                  href="https://github.com/bachajon/tunerbro"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  powered by {PRODUCT_NAME}
                </a>
              </div>
            ) : (
              <>
                {PRODUCT_NAME}
                <span class="brand-dot">.</span>
              </>
            )}
          </div>
          {s && !c.preview && (
            <div class="file-tag" title={c.name}>
              {c.name}
              {c.unsaved ? ' •' : ''}
            </div>
          )}
          <nav>
            {landing && c.options.standalone && (
              <>
                <button
                  class="tour-link"
                  onClick={(event) => {
                    const features = event.currentTarget.closest('.tb')?.querySelector('.tour-info')
                    features?.scrollIntoView({
                      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
                        ? 'instant'
                        : 'smooth',
                    })
                  }}
                >
                  Features
                </button>
                <a class="tour-link" href="./docs/integration.html">
                  Integration guide
                </a>
                <a
                  class="tour-link"
                  aria-label="TunerBro on GitHub"
                  href="https://github.com/bachajon/tunerbro"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  GitHub <span aria-hidden="true">↗</span>
                </a>
              </>
            )}
            {s && !c.preview && <button onClick={() => setPop('files')}>Files</button>}
            <button aria-label="Theme and preferences" onClick={() => setPop('settings')}>
              {theme === 'dark' ? '☾' : '☀'} <span>Preferences</span>
            </button>
          </nav>
        </header>
      )}
      {landing ? (
        !toolbarRoot && (
          <Landing
            embedded={!c.options.standalone}
            licenseUrl={offline?.license ?? new URL('LICENSE.txt', c.assets).href}
            onOpen={() => handle(pick)}
            onOpenSet={() => file.current?.click()}
            onDemo={c.preview ? expandDemo : openDemo}
            controls={
              c.preview && s
                ? {
                    message: c.message,
                    view: tourView,
                    choose: chooseView,
                    undo: () => history(),
                    redo: () => history(true),
                    canUndo: s.canUndo,
                    canRedo: s.canRedo,
                    stock: () => {
                      if (!proceed()) return
                      startTour(c, 'stock')
                      window.scrollTo({ top: 0, behavior: 'instant' })
                    },
                    reset: () => {
                      if (proceed()) startTour(c)
                    },
                    project: () => handle(saveWorkspace),
                    changed: s.changed.size,
                    cells: [...counts.values()].reduce((total, n) => total + n, 0),
                  }
                : undefined
            }
          >
            {workspace}
          </Landing>
        )
      ) : (
        <main class="workspace">
          {!toolbarRoot && (
            <>
              <div class="work-head">
                <div>
                  <span class="eyebrow">
                    <i /> Calibration workspace
                  </span>
                  <h1>{c.name}</h1>
                  <p class="metadata">{metadata}</p>
                </div>
                <div class="work-actions">
                  <button onClick={definitions}>Definitions</button>
                  <button class="primary" onClick={() => handle(() => prepareSave())}>
                    Save image
                  </button>
                </div>
              </div>
              <div class="tabs">
                <div role="tablist" aria-label="Editor views">
                  {(Object.keys(sections) as Section[]).map((t) => (
                    <button
                      key={t}
                      role="tab"
                      aria-selected={section === t}
                      onClick={() => {
                        setDiscovering(false)
                        setSection(t)
                      }}
                    >
                      {t === 'hex' && (layout === 'bottom' || layout === 'full')
                        ? 'Hex + waveform'
                        : sections[t]}
                      {t === 'changes' && s.dirty ? ' · ' + s.changed.size + ' B' : ''}
                    </button>
                  ))}
                </div>
                <div class="history">
                  <button disabled={!s.canUndo} onClick={() => history()}>
                    ↶ Undo
                  </button>
                  <button disabled={!s.canRedo} onClick={() => history(true)}>
                    ↷ Redo
                  </button>
                  <button onClick={() => setPop('compare')}>Compare</button>
                </div>
              </div>
            </>
          )}
          {workspace}
          <footer class="statusbar">
            {toolbarRoot && <Credit />}
            <span>
              {c.pack.name} · {items.length} items
            </span>
            <span>
              {s.changed.size} edited bytes · Definition offset {c.delta >= 0 ? '+' : ''}
              {hex(c.delta)}
            </span>
          </footer>
        </main>
      )}
      {c.message && !c.preview && (
        <div role="status" class="activity" title={c.message}>
          {c.message}
        </div>
      )}
      {c.busy && (
        <div class="busy" role="status">
          <span>{c.busy}</span>
          <button onClick={() => c.cancel()}>Cancel</button>
        </div>
      )}
      {pop && !flashMenu && (
        <Dialog
          title={
            {
              more: 'More tune actions',
              files: 'Image files',
              definition: 'Definitions',
              copy: 'Copy across family',
              save: 'Review image export',
              patches: 'Calibration patches',
              settings: 'Preferences',
              find: 'Find maps and actions',
              form: definitionEdit.item?.id ? 'Edit definition' : 'Define map',
              axis: 'Edit breakpoint',
              compare: 'Compare images',
            }[pop]
          }
          close={close}
        >
          {(pop === 'definition' || pop === 'patches') && menuContent()}
          {pop === 'files' && (
            <>
              <button onClick={() => handle(pick)}>Open BIN file</button>
              <button onClick={() => file.current?.click()}>Open BIN with definition</button>
              <button onClick={() => handle(pick)}>Open project or HEX / S-record</button>
              {s && <button onClick={() => handle(saveWorkspace)}>Save project (.tbr)</button>}
              <p>
                Projects include both images, any comparison, definitions and bookmarks. Keep the
                file private.
              </p>
              <button
                disabled={!s}
                onClick={() => {
                  if (!proceed()) return
                  c.cancel()
                  notesDirty.current = false
                  if (c.options.standalone && !toolbarRoot) startTour(c)
                  else {
                    c.session = undefined
                    c.hostDefinition = undefined
                    c.d = undefined
                    c.message = ''
                  }
                  c.draw()
                  close()
                  c.emit('dirty', false)
                }}
              >
                Close image
              </button>
              <button onClick={openDemo}>Open demo</button>
              {recent.map((r) => (
                <button
                  onClick={() =>
                    handle(async () => {
                      await openRecent(r)
                    })
                  }
                >
                  {r.name}
                </button>
              ))}
            </>
          )}
          {pop === 'settings' && (
            <>
              <label>
                Appearance{' '}
                <select
                  value={c.theme}
                  onChange={(e) => {
                    c.theme = e.currentTarget.value as Theme
                    c.draw()
                  }}
                >
                  {['system', 'light', 'dark'].map((t) => (
                    <option>{t}</option>
                  ))}
                </select>
              </label>
              <label>
                Accent{' '}
                <select value={accent} onChange={(e) => setAccent(e.currentTarget.value)}>
                  <option value="automatic">Match platform</option>
                  <option value="yamaha">Yamaha blue</option>
                  <option value="toyota">Toyota red</option>
                </select>
              </label>
              <label>
                Heat palette{' '}
                <select value={palette} onChange={(e) => setPalette(+e.currentTarget.value)}>
                  <option value={2}>Flash spectrum</option>
                  <option value={YOTAFLASH_CLASSIC}>YotaFlash classic</option>
                  <option value={0}>Viridis</option>
                  <option value={1}>Blue</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={optIn}
                  disabled={!!c.options.persistence}
                  onChange={(e) => {
                    const enabled = e.currentTarget.checked
                    setOptIn(enabled)
                    storeRecentPreference(enabled)
                    if (!enabled) {
                      tracked.current = undefined
                      setRecent([])
                      handle(clearRecent)
                    }
                  }}
                />{' '}
                Remember up to five files on this device, including definitions and bookmarks
              </label>
              <button
                onClick={() =>
                  handle(async () => {
                    tracked.current = undefined
                    await clearRecent()
                    setRecent([])
                    c.log('Recent files cleared')
                  })
                }
              >
                Clear recent files
              </button>
              {recent.map((r) => (
                <button
                  onClick={() =>
                    handle(async () => {
                      await openRecent(r)
                    })
                  }
                >
                  Open {r.name}
                </button>
              ))}
              <p>
                For your own vehicle, for off-road or competition use. You are responsible for
                calibration changes.
              </p>
            </>
          )}
          {pop === 'copy' && family && s && (
            <>
              <p>{family.name}</p>
              <label>
                Dimension{' '}
                <select
                  value={dimension}
                  onChange={(e) => {
                    const i = +e.currentTarget.value
                    setDimension(i)
                    setSource(family.options[i][0])
                    setDest(family.options[i][1] ?? '')
                  }}
                >
                  {family.dims.map((v, i) => (
                    <option value={i}>{v}</option>
                  ))}
                </select>
              </label>
              <div class="pair-options">
                <label>
                  From{' '}
                  <select value={source} onChange={(e) => setSource(e.currentTarget.value)}>
                    {family.options[dimension].map((v) => (
                      <option>{v}</option>
                    ))}
                  </select>
                </label>
                <label>
                  To{' '}
                  <select value={dest} onChange={(e) => setDest(e.currentTarget.value)}>
                    {family.options[dimension].map((v) => (
                      <option>{v}</option>
                    ))}
                  </select>
                </label>
              </div>
              {pairError ? (
                <p>{pairError}</p>
              ) : (
                <>
                  <p>{pairs.length} member pairs · One undo step</p>
                  <ol class="pair-list">
                    {pairs.map((p) => (
                      <li>
                        <span>{p.from.name}</span>
                        <span>{p.to.name}</span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
              <button
                class="primary"
                disabled={!pairs.length}
                onClick={() =>
                  handle(() => {
                    if (copyFamily(s, pairs, c.delta))
                      c.changed('Copied ' + pairs.length + ' family members')
                    close()
                  })
                }
              >
                Apply family copy
              </button>
            </>
          )}
          {pop === 'save' && s && (
            <>
              {save ? (
                <>
                  {c.isDemo && <p>Generated demo image for editor practice.</p>}
                  <p>
                    {c.name} · {s.bytes.length.toLocaleString()} bytes
                  </p>
                  <SaveSummary report={save.report} items={items} edited={s.changed.size} />
                  <p>Your flashing tool handles checksum correction and ECU writing.</p>
                  <button class="primary" onClick={() => handle(() => output(false))}>
                    {save.action
                      ? (c.options.actions?.find((a) => a.id === save.action)?.confirmLabel ??
                        'Send edited BIN')
                      : 'Download BIN'}
                  </button>
                  {picker.current && !save.action && (
                    <button onClick={() => handle(() => output(true))}>Save in place</button>
                  )}
                  {!save.action &&
                    c.options.actions
                      ?.filter((a) => !a.available || a.available(c.d, c.isDemo))
                      .map((a) => (
                        <button onClick={() => handle(() => prepareSave(a.id))}>{a.label}</button>
                      ))}
                </>
              ) : (
                <p role="status">Reviewing edited bytes…</p>
              )}
            </>
          )}
          {pop === 'form' && (
            <DefinitionForm
              c={c}
              {...definitionEdit}
              onCancel={close}
              onSubmit={(m) => {
                c.pack = {
                  ...c.pack,
                  items: definitionEdit.item?.id
                    ? items.map((v) => (v.id === definitionEdit.item!.id ? m : v))
                    : [...items, m],
                }
                openTable(m)
                c.definitionEdited('Updated definition. Export it to keep the layout.')
                close()
              }}
            />
          )}
          {pop === 'axis' && (
            <>
              <label>
                Breakpoint{' '}
                <input
                  value={axisEdit.value}
                  onInput={(e) => setAxisEdit({ ...axisEdit, value: e.currentTarget.value })}
                />
              </label>
              <button onClick={() => handle(applyAxis)}>Set breakpoint</button>
            </>
          )}
          {pop === 'compare' && (
            <>
              <p>
                {comparison
                  ? comparison.name
                  : 'Choose another image to see differences in display units.'}
              </p>
              {comparison && <p>{identityNote(c.d, comparison.d)} · Hex compares file offsets</p>}
              <button onClick={() => compareFile.current?.click()}>Choose comparison BIN</button>
              {comparison && (
                <>
                  <button onClick={() => compareDef.current?.click()}>
                    Load comparison definition
                  </button>
                  <button
                    onClick={() => {
                      setComparison(undefined)
                      close()
                    }}
                  >
                    Clear comparison
                  </button>
                </>
              )}
            </>
          )}
          {pop === 'find' && (
            <>
              <input
                autoFocus
                type="search"
                placeholder="Map or action"
                value={search}
                onInput={(e) => setSearch(e.currentTarget.value)}
              />
              {['Open BIN', 'Definitions', 'Compare images']
                .filter((t) => fuzzy(t, search))
                .map((t) => (
                  <button
                    onClick={() =>
                      t === 'Open BIN'
                        ? handle(pick)
                        : t === 'Definitions'
                          ? definitions()
                          : setPop('compare')
                    }
                  >
                    {t}
                  </button>
                ))}
              {items
                .filter((m) => fuzzy(m.name, search))
                .slice(0, 60)
                .map((m) => (
                  <button
                    onClick={() => {
                      select(m)
                      setSection('maps')
                      close()
                    }}
                  >
                    {m.name}
                  </button>
                ))}
            </>
          )}
        </Dialog>
      )}
    </div>
  )
  function menuContent() {
    return (
      <>
        {pop === 'more' && (
          <>
            <button onClick={() => setPop('files')}>Files</button>
            <button disabled={!s} onClick={() => setPop('compare')}>
              Compare images
            </button>
            <button disabled={!s} onClick={() => handle(() => prepareSave())}>
              Export raw BIN
            </button>
            <button onClick={() => setPop('settings')}>Preferences</button>
          </>
        )}
        {!s && (pop === 'definition' || pop === 'patches') && (
          <p>
            Open a BIN to see its {pop === 'definition' ? 'definitions' : 'calibration toggles'}.
          </p>
        )}
        {pop === 'definition' && s && (
          <>
            <p>
              {c.pack.name} · {items.length} items
            </p>
            <label>
              Definition-to-file offset{' '}
              <input
                placeholder={'Automatic (' + c.delta + ')'}
                value={mapOffset}
                onInput={(e) => setMapOffset(e.currentTarget.value)}
              />
            </label>
            <button
              onClick={() =>
                handle(() => {
                  parseAddressOffset(mapOffset)
                  def.current?.click()
                })
              }
            >
              Load XDF, A2L or JSON
            </button>
            {c.hostDefinition && (
              <div class="buttons">
                <button onClick={() => c.restoreHostDefinition()}>Restore host definition</button>
                <button
                  onClick={() => {
                    const source = c.hostDefinition!.file
                    download(source, source.name)
                  }}
                >
                  Download original definition
                </button>
              </div>
            )}
            <p>For A2L includes, select the main file and its include files together.</p>
            <div class="buttons">
              {(['xdf', 'a2l', 'json'] as const).map((format) => (
                <button
                  onClick={() =>
                    handle(async () => {
                      const exportedPack = c.pack
                      const { text, diagnostics } = await c.work<{
                        text: string
                        diagnostics: string[]
                      }>({
                        kind: 'write',
                        format,
                        pack:
                          format === 'json'
                            ? { ...c.pack, recommendedFileOffset: c.delta }
                            : c.pack,
                        addressOffset: c.d ? c.d.flashBase + c.delta : 0,
                      })
                      download(text, c.name.replace(/\.[^.]+$/, '') + '.' + format)
                      if (c.pack === exportedPack && !diagnostics.length) c.definitionExported()
                      c.log(diagnostics.join(' · ') || 'Definition exported')
                    })
                  }
                >
                  Export {format.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              onClick={() => {
                setDefEdit({ offset: 0, length: 1 })
                setPop('form')
              }}
            >
              Define a map
            </button>
            <div class="buttons">
              <button onClick={() => setPop('patches')}>Calibration patches</button>
              <button
                onClick={() =>
                  handle(async () => {
                    if (!c.confirmDefinitionReplacement()) return
                    await c.scanBase()
                    selectId('')
                    setPlane(0)
                    close()
                  })
                }
              >
                Reset to structural scan
              </button>
            </div>
            {!!c.pack.computed?.length && <ComputedValues c={c} />}
            {c.pack.diagnostics?.map((d) => (
              <p class="notice">{d}</p>
            ))}
          </>
        )}
        {pop === 'patches' &&
          s &&
          (c.options.listPatches && !c.isDemo ? (
            <HostPatches
              c={c}
              list={c.options.listPatches}
              onTable={(name) => {
                const target = items.find((m) => m.name === name)
                if (target) {
                  openTable(target)
                  close()
                }
              }}
            />
          ) : c.d?.calibrationId === 'BRL-8591A-10' ? (
            yamahaPatches.map((p) => (
              <section>
                <h3>{p.name}</h3>
                <p>{p.note}</p>
                <small>{patchState(s.bytes, p, c.d!.definitionOffset)}</small>
                {[true, false].map((apply) => (
                  <button
                    disabled={patchState(s.bytes, p, c.d!.definitionOffset) === 'incompatible'}
                    onClick={() =>
                      handle(() => {
                        if (applyPatch(s, p, apply, c.d!.definitionOffset)) c.changed(p.name)
                      })
                    }
                  >
                    {apply ? 'Apply' : 'Revert'}
                  </button>
                ))}
              </section>
            ))
          ) : (
            <p>No packaged patches for this calibration.</p>
          ))}
      </>
    )
  }
}
