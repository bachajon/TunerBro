// SPDX-License-Identifier: AGPL-3.0-or-later
import { useRef, useState, useEffect, useMemo } from 'preact/hooks'
import type { MapItem, Family } from '../../core/src'
export interface MapRow {
  name: string
  m: MapItem
  family?: Family
  category: string
}
export function MapList({
  groups,
  counts,
  item,
  family,
  select,
}: {
  groups: { cat: string; rows: MapRow[] }[]
  counts: Map<string, number>
  item?: MapItem
  family?: Family
  select: (m: MapItem) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [start, setStart] = useState(0)
  const rows = useMemo(() => groups.flatMap((g) => [g.cat, ...g.rows]), [groups])
  const virtual = rows.length > 200,
    height = 32
  useEffect(() => {
    if (ref.current) ref.current.scrollTop = 0
    setStart(0)
  }, [groups])
  const first = virtual ? Math.max(0, Math.min(start, rows.length) - 6) : 0
  function button(row: MapRow) {
    const active = row.family ? row.family === family : row.m === item
    const changed = row.family
      ? row.family.members.reduce((n, mem) => n + (counts.get(mem.item.id) ?? 0), 0)
      : (counts.get(row.m.id) ?? 0)
    return (
      <button
        key={row.family?.name ?? row.m.id}
        class={active ? 'active' : ''}
        onClick={() => select(row.m)}
        title={row.name}
      >
        <span>{row.name}</span>
        <small>
          {changed
            ? 'Δ ' + changed
            : (row.family?.members.length ??
              (row.m.origin === 'scan'
                ? 'Found'
                : row.m.origin === 'builtin'
                  ? 'Built-in'
                  : row.m.origin))}
        </small>
      </button>
    )
  }
  return (
    <div
      class={'map-list' + (virtual ? ' virtual-list' : '')}
      style={virtual ? { '--list-row-height': height + 'px' } : undefined}
      ref={ref}
      onScroll={(e) => {
        if (virtual) setStart(Math.floor(e.currentTarget.scrollTop / height))
      }}
    >
      {virtual ? (
        <div style={{ height: rows.length * height, position: 'relative' }}>
          <div style={{ position: 'absolute', insetInline: 0, top: first * height }}>
            {rows
              .slice(first, first + 48)
              .map((row) => (typeof row === 'string' ? <h3>{row}</h3> : button(row)))}
          </div>
        </div>
      ) : (
        groups.map((g) => (
          <section key={g.cat}>
            <h3>{g.cat}</h3>
            {g.rows.map(button)}
          </section>
        ))
      )}
      {!groups.length && <p>No matching maps</p>}
    </div>
  )
}
