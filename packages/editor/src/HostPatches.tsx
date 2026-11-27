// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Controller, HostPatch, TuneOptions } from './controller'

export function HostPatches({
  c,
  list,
  onTable,
}: {
  c: Controller
  list: NonNullable<TuneOptions['listPatches']>
  onTable: (name: string) => void
}) {
  const session = c.session!,
    revision = c.revision
  const [loaded, setLoaded] = useState<{
    session: typeof session
    revision: number
    rows: HostPatch[]
  }>()
  const patches =
    loaded?.session === session && loaded.revision === revision ? loaded.rows : undefined
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  const active = useRef<AbortController>()
  useEffect(() => {
    const request = new AbortController()
    active.current = request
    setLoaded(undefined)
    setError('')
    setWorking(false)
    list(c.hostImage(), request.signal).then(
      (rows) => {
        if (!request.signal.aborted) setLoaded({ session, revision, rows })
      },
      (err) => {
        if (!request.signal.aborted) setError(String(err))
      },
    )
    return () => request.abort()
  }, [session, revision, list])
  async function change(patch: HostPatch, how: 'apply' | 'revert') {
    const request = active.current,
      getEdits = patch[how]
    if (!getEdits || working || !request || request.signal.aborted) return
    setWorking(true)
    setError('')
    try {
      const spans = await getEdits()
      if (request.signal.aborted || c.session !== session || c.revision !== revision) return
      const label = (how === 'apply' ? 'Apply ' : 'Revert ') + patch.name
      if (session.commit(label, spans)) c.changed(label)
    } catch (err) {
      if (!request.signal.aborted) setError(String(err))
    } finally {
      if (!request.signal.aborted) setWorking(false)
    }
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {!patches && !error && <p role="status">Checking this image…</p>}
      {patches?.length === 0 && <p>No calibration patches for this image.</p>}
      {patches?.map((patch) => (
        <section key={patch.id}>
          <h3>{patch.name}</h3>
          <small>{patch.state}</small>
          {patch.note && <p>{patch.note}</p>}
          {patch.reason && <p>{patch.reason}</p>}
          {!!patch.tables?.length && (
            <details>
              <summary>{patch.tables.length} tables</summary>
              {patch.tables.map((table) => (
                <button key={table.name} onClick={() => onTable(table.name)}>
                  {table.name} {table.state}
                </button>
              ))}
            </details>
          )}
          <div class="buttons">
            <button disabled={working || !patch.apply} onClick={() => change(patch, 'apply')}>
              Apply
            </button>
            <button disabled={working || !patch.revert} onClick={() => change(patch, 'revert')}>
              Revert
            </button>
          </div>
        </section>
      ))}
    </>
  )
}
