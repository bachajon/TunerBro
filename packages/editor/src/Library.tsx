// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'preact/hooks'
import { builtinPacks, builtinFor } from '../../core/src/registry'
import type { Controller } from './controller'
export function Library({ c, onApply }: { c: Controller; onApply: () => void }) {
  const [file, setFile] = useState(
    () => builtinFor(c.d?.calibrationId ?? '')?.file ?? builtinPacks[0].file,
  )
  const entry = builtinPacks.find((p) => p.file === file)!
  const link = (name: string) => new URL('packs/' + name, c.assets).href
  return (
    <div class="library">
      <label>
        Built-in definition{' '}
        <select value={file} onChange={(e) => setFile(e.currentTarget.value)}>
          {builtinPacks.map((p) => (
            <option value={p.file}>
              {p.platform === 'toyota' ? 'Toyota' : 'Yamaha'} · {p.file.replace('.xdf', '')}
            </option>
          ))}
        </select>
      </label>
      <p>{entry.calibrations.join(' · ')}</p>
      <div class="buttons">
        <a download href={link(file)}>
          Download XDF
        </a>
        <a download href={link('a2l/' + file.replace(/\.xdf$/, '.a2l'))}>
          Download A2L
        </a>
        {c.session && (
          <button
            onClick={async () => {
              try {
                if (!c.confirmDefinitionReplacement()) return
                await c.applyBuiltin(file)
                onApply()
              } catch (e) {
                c.fail(e)
              }
            }}
          >
            Apply to image
          </button>
        )}
      </div>
    </div>
  )
}
