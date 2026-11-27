// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { demo } from '../fixtures/demo'
import { cellOffset, dataView, readCell } from '../packages/core/src/values'
import { parseXdf } from '../packages/core/src/xdf'
import { yamaha } from '../packages/core/src/platforms'

it('opens a reproducible 30 × 30 response map in the synthetic demo', () => {
  const a = demo(),
    b = demo(),
    first = a.pack.items[0]
  expect([first.name, first.x.count, first.y.count]).toEqual(['Response / Mode 1 / Gear 0', 30, 30])
  expect(Buffer.compare(a.bytes, b.bytes)).toBe(0)
  expect(yamaha.detect(a.bytes)?.shape).toBe('plain')
})
it.skipIf(!process.env.TUNERBRO_IMAGES)(
  'keeps the perturbed demo close to its reference surface',
  () => {
    const folder = join(process.env.TUNERBRO_IMAGES!, 'tenere')
    const bytes = dataView(
      readFileSync(join(folder, readdirSync(folder).find((n) => n.endsWith('.bin'))!)),
    )
    const src = parseXdf(readFileSync(join(folder, 'tenere.xdf'))).items.find(
      (m) => m.name === 'ETV / Mode 1 / Gear 0',
    )!
    const generated = demo(),
      m = generated.pack.items[0],
      v = dataView(generated.bytes)
    expect(m.x.labels).toEqual(src.x.labels)
    expect(m.y.labels).toEqual(src.y.labels)
    const errors: number[] = []
    for (let r = 0; r < m.y.count; r++)
      for (let col = 0; col < m.x.count; col++)
        errors.push(
          Math.abs(
            readCell(bytes, src, cellOffset(src, r, col)) - readCell(v, m, cellOffset(m, r, col)),
          ),
        )
    const mean = errors.reduce((total, n) => total + n, 0) / errors.length
    expect(mean).toBeGreaterThan(0.1)
    expect(mean).toBeLessThan(1)
    expect(Math.max(...errors)).toBeLessThan(2.5)
  },
)
