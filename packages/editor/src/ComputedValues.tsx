// SPDX-License-Identifier: AGPL-3.0-or-later
import { useState } from 'preact/hooks'
import { evaluateComputed, formatValue } from '../../core/src'
import type { Controller } from './controller'

export function ComputedValues({ c }: { c: Controller }) {
  const parameters = c.pack.computed ?? []
  const [selected, setSelected] = useState(0),
    [point, setPoint] = useState([1, 1, 1])
  const parameter = parameters[selected]
  if (!parameter || !c.session) return null
  let reading: string
  try {
    const value = evaluateComputed(
      c.pack,
      parameter.id,
      c.session.view,
      point[0] - 1,
      point[1] - 1,
      point[2] - 1,
      c.delta,
    )
    reading = [formatValue({ bits: 32, ...parameter.format }, value), parameter.format.unit]
      .filter(Boolean)
      .join(' ')
  } catch (e) {
    reading = (e as Error).message
  }
  return (
    <section class="computed-values">
      <label>
        Calculated parameter{' '}
        <select
          value={selected}
          onChange={(e) => {
            setSelected(+e.currentTarget.value)
            setPoint([1, 1, 1])
          }}
        >
          {parameters.map((p, i) => (
            <option value={i} key={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {parameter.shape !== 'VALUE' && (
        <div class="buttons">
          {['Row', 'Column', 'Plane'].map((label, i) => (
            <label key={label}>
              {label}
              <input
                type="number"
                min="1"
                value={point[i]}
                onInput={(e) => {
                  const next = point.slice()
                  next[i] = Math.max(1, Math.trunc(Number(e.currentTarget.value)) || 1)
                  setPoint(next)
                }}
              />
            </label>
          ))}
        </div>
      )}
      <p>{parameter.description}</p>
      <output aria-label="Calculated value">{reading}</output>
    </section>
  )
}
