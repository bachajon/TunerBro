// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'preact/hooks'
import type { MapItem } from '../../core/src/model'
import { Paging } from './Changes'
import { byteRanges, changePageSize, type ChangeReport } from './changes-engine'

export function SaveSummary({
  report,
  items,
  edited,
}: {
  report: ChangeReport
  items: MapItem[]
  edited: number
}) {
  const [show, setShow] = useState(false),
    [mapPage, setMapPage] = useState(0),
    [regionPage, setRegionPage] = useState(0)
  const index = report.bytes
  return (
    <>
      <dl>
        <dt>Changed maps</dt>
        <dd>{report.maps.length}</dd>
        <dt>Edited bytes</dt>
        <dd>{edited}</dd>
        <dt>Changed regions</dt>
        <dd>{index?.regions ?? 0}</dd>
      </dl>
      {edited > 0 && (
        <details onToggle={(e) => setShow(e.currentTarget.open)}>
          <summary>Review changed items and byte ranges</summary>
          {show && (
            <>
              <ul>
                {report.maps
                  .slice(mapPage * changePageSize, (mapPage + 1) * changePageSize)
                  .map((m) => (
                    <li key={m.itemIndex}>
                      {items[m.itemIndex]?.name} · {m.differences.count} changed cells or
                      breakpoints
                    </li>
                  ))}
              </ul>
              <Paging
                scope="changed items"
                page={mapPage}
                setPage={setMapPage}
                count={Math.ceil(report.maps.length / changePageSize)}
              />
              {index && (
                <>
                  <div class="range-list">
                    {byteRanges(index, regionPage).map((r) => (
                      <code key={r.start}>
                        0x{r.start.toString(16).toUpperCase()} +{r.end - r.start}{' '}
                      </code>
                    ))}
                  </div>
                  <Paging
                    scope="changed regions"
                    page={regionPage}
                    setPage={setRegionPage}
                    count={index.regionPages.length}
                  />
                </>
              )}
            </>
          )}
        </details>
      )}
    </>
  )
}
