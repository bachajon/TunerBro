// SPDX-License-Identifier: AGPL-3.0-or-later
import { analysisWorker } from './assets'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { dataView } from '../../core/src/values'
import type { MapItem } from '../../core/src/model'
import type { Controller } from './controller'
import {
  byteRanges,
  changePageSize,
  changeSlots,
  coordinate,
  pointText,
  type MapChanges,
  type ChangeReport,
  type ChangeRequest,
  type ComparisonImage,
} from './changes-engine'

interface ChangesProps {
  c: Controller
  jump: (n: number) => void
  comparison?: ComparisonImage
  onSelect: (m: MapItem, row: number, col: number, plane: number) => void
}
interface Results {
  report: ChangeReport
  request: ChangeRequest
}

export function Paging({
  page,
  count,
  setPage,
  scope,
}: {
  page: number
  count: number
  setPage: (n: number) => void
  scope: string
}) {
  if (count <= 1) return null
  return (
    <div class="tb-change-paging">
      <button
        aria-label={'Previous ' + scope + ' page'}
        disabled={!page}
        onClick={() => setPage(page - 1)}
      >
        Previous
      </button>
      <span>
        {page + 1} of {count}
      </span>
      <button
        aria-label={'Next ' + scope + ' page'}
        disabled={page + 1 >= count}
        onClick={() => setPage(page + 1)}
      >
        Next
      </button>
    </div>
  )
}

function pageOfCells(maps: MapChanges[], page: number) {
  const rows: { entry: MapChanges; slot: number }[] = []
  let skip = page * changePageSize
  for (const entry of maps) {
    const index = entry.differences
    if (skip >= index.count) {
      skip -= index.count
      continue
    }
    let innerPage = Math.floor(skip / changePageSize)
    let offset = skip % changePageSize
    while (innerPage < index.pages.length && rows.length < changePageSize) {
      for (const slot of changeSlots(index, innerPage).slice(
        offset,
        offset + changePageSize - rows.length,
      ))
        rows.push({ entry, slot })
      offset = 0
      innerPage++
    }
    skip = 0
    if (rows.length === changePageSize) break
  }
  return rows
}
const hex = (n: number) => '0x' + n.toString(16).toUpperCase()
const number = new Intl.NumberFormat()
function signedDifference(amount: number, digits = 0) {
  const rounded = Number(amount.toFixed(Math.max(0, Math.min(15, digits))))
  const visible = rounded || Number(amount.toPrecision(3))
  return (amount > 0 ? '+' : '') + visible
}

export function Changes({ c, comparison, onSelect, jump }: ChangesProps) {
  const [source, setSource] = useState<'edits' | 'comparison'>('comparison')
  const [results, setResults] = useState<Results>()
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('')
  const [page, setPage] = useState(0)
  const [bytePage, setBytePage] = useState(0)
  const [issuePage, setIssuePage] = useState(0)
  const peer = source === 'comparison' ? comparison : undefined
  const session = c.session
  useEffect(() => {
    setResults(undefined)
    setError('')
    setPage(0)
    setBytePage(0)
    setIssuePage(0)
    if (!session) return
    const request: ChangeRequest = {
      kind: 'changes',
      current: session.bytes,
      items: c.pack.items,
      delta: c.delta,
      reference: peer?.data ?? session.original,
      referenceDelta: peer?.delta ?? c.delta,
      referenceItems: peer?.items,
    }
    if (!peer && !session.dirty) {
      setResults({ request, report: { maps: [], count: 0, issues: [] } })
      return
    }
    const worker = analysisWorker(c.assets)
    let active = true
    worker.onmessage = ({ data }) => {
      if (!active) return
      if (data.error) setError(data.error)
      else setResults({ report: data.result, request })
      worker.terminate()
    }
    worker.onerror = (event) => {
      if (active) setError(event.message || 'The comparison worker could not read the images.')
      worker.terminate()
    }
    worker.postMessage(request)
    return () => {
      active = false
      worker.terminate()
    }
  }, [session, c.pack.items, c.revision, c.delta, c.assets, peer])

  const report = results?.report,
    request = results?.request
  const views = useMemo(
    () =>
      request
        ? { current: dataView(request.current), reference: dataView(request.reference) }
        : undefined,
    [request],
  )
  const matchingMaps = useMemo(() => {
    const query = filter.trim().toLowerCase()
    if (!report || !request) return []
    if (!query) return report.maps
    return report.maps.filter(({ itemIndex }) => {
      const m = request.items[itemIndex]
      return [m.name, m.note, m.category].some((field) => field?.toLowerCase().includes(query))
    })
  }, [report, request, filter])
  const matchingCount = useMemo(
    () => matchingMaps.reduce((n, m) => n + m.differences.count, 0),
    [matchingMaps],
  )
  const rows = useMemo(() => pageOfCells(matchingMaps, page), [matchingMaps, page])
  const byteIndex = report?.bytes
  const ranges = byteIndex ? byteRanges(byteIndex, bytePage) : []
  const issueCount = report?.issues.length ?? 0
  const mapCount = report?.maps.length ?? 0
  const summary = report
    ? [
        byteIndex
          ? number.format(byteIndex.differences.count) +
            (byteIndex.differences.count === 1 ? ' changed byte' : ' changed bytes')
          : undefined,
        number.format(report.count) +
          (report.count === 1 ? ' changed cell or breakpoint' : ' changed cells or breakpoints'),
        number.format(mapCount) + (mapCount === 1 ? ' map' : ' maps'),
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  return (
    <section class="tb-changes pane" aria-label="Image changes">
      <header class="pane-title">
        <h2>Diffs</h2>
        {!!mapCount && (
          <input
            type="search"
            class="tb-diff-filter"
            aria-label="Filter diffs by map"
            placeholder="Filter by map"
            value={filter}
            onInput={(e) => {
              setFilter(e.currentTarget.value)
              setPage(0)
            }}
          />
        )}
      </header>
      {comparison && (
        <div class="tb-change-source" role="group" aria-label="Compare with">
          <button aria-pressed={!peer} onClick={() => setSource('edits')}>
            Opened image
          </button>
          <button aria-pressed={!!peer} onClick={() => setSource('comparison')}>
            {comparison.name}
          </button>
        </div>
      )}
      {error ? (
        <p role="alert">{error}</p>
      ) : !report ? (
        <p role="status">Comparing image data…</p>
      ) : (
        <>
          <p class="tb-change-summary" role="status">
            {summary}
          </p>
          {!mapCount && !byteIndex?.regions && !issueCount && (
            <p>
              {peer
                ? 'No differences found.'
                : 'Edits to maps, constants and breakpoints will appear here.'}
            </p>
          )}
          {!!mapCount && request && views && (
            <>
              <h3>Changed values</h3>
              {filter.trim() && (
                <p class="tb-change-summary">{number.format(matchingCount)} matching changes</p>
              )}
              {rows.length > 0 && (
                <div class="tb-cell-changes">
                  <table>
                    <thead>
                      <tr>
                        <th>Map or constant</th>
                        <th>Location</th>
                        <th>{peer ? 'Comparison' : 'Opened'}</th>
                        <th>Current</th>
                        <th>Difference</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ entry, slot }) => {
                        const item = request.items[entry.itemIndex]
                        const other = request.referenceItems?.[entry.peerIndex] ?? item
                        const point = coordinate(entry.dimensions, slot)
                        const from = pointText(
                          other,
                          views.reference,
                          entry.dimensions,
                          slot,
                          request.referenceDelta,
                        )
                        const to = pointText(
                          item,
                          views.current,
                          entry.dimensions,
                          slot,
                          request.delta,
                        )
                        const format = point.axis ? item[point.axis]! : item.data
                        const revealPrecision = from.text === to.text && from.value !== to.value
                        const amount = to.value - from.value
                        const numeric =
                          item.kind !== 'flag' &&
                          format.conversion?.kind !== 'verbal' &&
                          !(point.axis && item[point.axis]?.labelText) &&
                          !format.statusRanges?.length &&
                          Number.isFinite(amount)
                        const unit = format.unsupportedEquation ? 'raw' : format.unit
                        let label = point.axis
                          ? point.axis.toUpperCase() + ' breakpoint ' + (point.index + 1)
                          : item.kind === 'table'
                            ? 'Row ' + (point.row + 1) + ', column ' + (point.col + 1)
                            : 'Value'
                        if (!point.axis && entry.dimensions.planes > 1)
                          label = 'Plane ' + (point.plane + 1) + ', ' + label
                        return (
                          <tr key={entry.itemIndex + '/' + slot}>
                            <td>{item.name}</td>
                            <td>
                              <button
                                onClick={() => onSelect(item, point.row, point.col, point.plane)}
                              >
                                {label}
                              </button>
                            </td>
                            <td>{revealPrecision ? String(from.value) : from.text}</td>
                            <td>{revealPrecision ? String(to.value) : to.text}</td>
                            <td title={numeric ? String(amount) : undefined}>
                              {numeric
                                ? [signedDifference(amount, format.digits), unit]
                                    .filter(Boolean)
                                    .join(' ')
                                : '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <Paging
                scope="changes"
                page={page}
                count={Math.ceil(matchingCount / changePageSize)}
                setPage={setPage}
              />
            </>
          )}
          {byteIndex && byteIndex.regions > 0 && (
            <details>
              <summary>
                {number.format(byteIndex.regions)} changed byte{' '}
                {byteIndex.regions === 1 ? 'range' : 'ranges'}
              </summary>
              <div class="tb-byte-ranges">
                {ranges.map((range) => (
                  <div key={range.start}>
                    <button onClick={() => jump(range.start)}>
                      <code>
                        {hex(range.start)}
                        {range.end - range.start > 1 ? ' – ' + hex(range.end - 1) : ''}
                      </code>
                    </button>
                    <span>
                      {number.format(range.end - range.start)}{' '}
                      {range.end - range.start === 1 ? 'byte' : 'bytes'}
                    </span>
                  </div>
                ))}
              </div>
              <Paging
                scope="byte ranges"
                page={bytePage}
                count={byteIndex.regionPages.length}
                setPage={setBytePage}
              />
            </details>
          )}
          {issueCount > 0 && (
            <details>
              <summary>
                {number.format(issueCount)} comparison {issueCount === 1 ? 'note' : 'notes'}
              </summary>
              <ul>
                {report.issues
                  .slice(issuePage * changePageSize, (issuePage + 1) * changePageSize)
                  .map((issue, i) => (
                    <li key={i}>
                      {issue.name} · {issue.reason}
                    </li>
                  ))}
              </ul>
              <Paging
                scope="comparison notes"
                page={issuePage}
                count={Math.ceil(issueCount / changePageSize)}
                setPage={setIssuePage}
              />
            </details>
          )}
        </>
      )}
    </section>
  )
}
