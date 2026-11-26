// SPDX-License-Identifier: GPL-3.0-or-later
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
  type ChangeReport,
  type ChangeRequest,
  type ComparisonImage,
} from './changes-engine'

interface ChangesProps {
  c: Controller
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

const mapsPerPage = 14
const hex = (n: number) => '0x' + n.toString(16).toUpperCase()
const number = new Intl.NumberFormat()

export function Changes({ c, comparison, onSelect }: ChangesProps) {
  const [source, setSource] = useState<'edits' | 'comparison'>('comparison')
  const [results, setResults] = useState<Results>()
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(0)
  const [page, setPage] = useState(0)
  const [mapPage, setMapPage] = useState(0)
  const [bytePage, setBytePage] = useState(0)
  const [issuePage, setIssuePage] = useState(0)
  const peer = source === 'comparison' ? comparison : undefined
  const session = c.session
  useEffect(() => {
    setResults(undefined)
    setError('')
    setPage(0)
    setSelected(0)
    setMapPage(0)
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
    const worker = new Worker(new URL('worker.js', c.assets), { type: 'module' })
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
  const entry = report?.maps[selected]
  const item = entry && request?.items[entry.itemIndex]
  const other = entry && (request?.referenceItems?.[entry.peerIndex] ?? item)
  const slots = entry ? changeSlots(entry.differences, page) : []
  const byteIndex = report?.bytes
  const ranges = byteIndex ? byteRanges(byteIndex, bytePage) : []
  const issueCount = report?.issues.length ?? 0
  const selectMap = (index: number) => {
    setSelected(index)
    setPage(0)
  }
  const mapCount = report?.maps.length ?? 0
  const summary = report
    ? [
        byteIndex ? number.format(byteIndex.differences.count) + ' changed bytes' : undefined,
        number.format(report.count) + ' changed cells or breakpoints',
        number.format(mapCount) + ' maps',
      ]
        .filter(Boolean)
        .join(' · ')
    : ''
  return (
    <section class="tb-changes pane" aria-label="Image changes">
      <header class="pane-title">
        <h2>Image changes</h2>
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
          {!!mapCount && request && (
            <div class="tb-change-layout">
              <div>
                <h3>Changed maps</h3>
                <div class="tb-change-maplist">
                  {report.maps
                    .slice(mapPage * mapsPerPage, (mapPage + 1) * mapsPerPage)
                    .map((row, i) => {
                      const index = mapPage * mapsPerPage + i
                      const m = request.items[row.itemIndex]
                      return (
                        <button
                          key={m.id}
                          aria-pressed={index === selected}
                          onClick={() => selectMap(index)}
                        >
                          <span>{m.name}</span>
                          <small>{number.format(row.differences.count)}</small>
                        </button>
                      )
                    })}
                </div>
                <Paging
                  scope="maps"
                  page={mapPage}
                  count={Math.ceil(mapCount / mapsPerPage)}
                  setPage={(n) => {
                    setMapPage(n)
                    selectMap(n * mapsPerPage)
                  }}
                />
              </div>
              {entry && item && other && views && (
                <div>
                  <h3>{item.name}</h3>
                  <div class="tb-cell-changes">
                    <table>
                      <thead>
                        <tr>
                          <th>Location</th>
                          <th>{peer ? 'Comparison' : 'Opened'}</th>
                          <th>Current</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slots.map((slot) => {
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
                          const fromText =
                            from.text === to.text && from.value !== to.value
                              ? String(from.value)
                              : from.text
                          const toText =
                            from.text === to.text && from.value !== to.value
                              ? String(to.value)
                              : to.text
                          let label = point.axis
                            ? point.axis.toUpperCase() + ' breakpoint ' + (point.index + 1)
                            : item.kind === 'table'
                              ? 'Row ' + (point.row + 1) + ', column ' + (point.col + 1)
                              : 'Value'
                          if (!point.axis && entry.dimensions.planes > 1)
                            label = 'Plane ' + (point.plane + 1) + ', ' + label
                          return (
                            <tr key={slot}>
                              <td>
                                <button
                                  onClick={() => onSelect(item, point.row, point.col, point.plane)}
                                >
                                  {label}
                                </button>
                              </td>
                              <td>{fromText}</td>
                              <td>{toText}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <Paging
                    scope="changes"
                    page={page}
                    count={entry.differences.pages.length}
                    setPage={setPage}
                  />
                </div>
              )}
            </div>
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
                    <code>
                      {hex(range.start)}
                      {range.end - range.start > 1 ? ' – ' + hex(range.end - 1) : ''}
                    </code>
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
