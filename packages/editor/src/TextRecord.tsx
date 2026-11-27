// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState } from 'preact/hooks'
import { readAscii, setAscii } from '../../core/src/ascii'
import type { MapItem } from '../../core/src/model'
import type { Controller } from './controller'
export function TextRecord({ c, item }: { c: Controller; item: MapItem }) {
  const stored = readAscii(item, c.session!.bytes, c.delta)
  const [text, setText] = useState(stored)
  useEffect(() => setText(stored), [item, stored])
  return (
    <section class="pane text-record">
      <header class="pane-title">
        <h2>ASCII text</h2>
        <span class="chip">{item.x.count} bytes</span>
      </header>
      <label>
        Text{' '}
        <textarea
          value={text}
          maxLength={item.x.count}
          readOnly={!!item.readOnly}
          onInput={(e) => setText(e.currentTarget.value)}
        />
      </label>
      {item.readOnly ? (
        <p>{item.readOnly}</p>
      ) : (
        <button
          onClick={() => {
            try {
              if (setAscii(c.session!, item, text, c.delta)) c.changed('Set text')
            } catch (e) {
              c.fail(e)
            }
          }}
        >
          Set text
        </button>
      )}
    </section>
  )
}
