// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { demo } from '../fixtures/demo'
import { cellOffset, dataView, readCell } from '../packages/core/src/values'
import { parseXdf } from '../packages/core/src/xdf'
import { yamaha } from '../packages/core/src/platforms'

it('opens the second-gear torque table and includes both complete map families', () => {
  const a = demo(), b = demo()
  const torque = a.pack.items.filter(m => m.category === 'Torque request')
  const throttle = a.pack.items.filter(m => m.category === 'Response')
  expect(a.pack.items[0].name).toBe('Torque map 2nd A (lock-up engaged)')
  expect(torque).toHaveLength(10)
  expect(throttle).toHaveLength(28)
  const ranges = a.pack.items.map(m => [m.address, m.address + m.data.rowStride * m.y.count])
    .sort((a, b) => a[0] - b[0])
  for (let i = 1; i < ranges.length; i++) expect(ranges[i][0]).toBeGreaterThanOrEqual(ranges[i - 1][1])
  const view = dataView(a.bytes)
  for (const map of torque) expect([map.x.count, map.y.count]).toEqual([17, 17])
  expect(readCell(view, torque[0], cellOffset(torque[0], 0, 0))).toBe(23.5)
  expect(readCell(view, torque[0], cellOffset(torque[0], 3, 6))).toBeCloseTo(157.1, 1)
  expect(Buffer.compare(a.bytes, b.bytes)).toBe(0)
  expect(yamaha.detect(a.bytes)?.shape).toBe('plain')
})
it.skipIf(!process.env.TUNERBRO_IMAGES)('matches every Ténéré mode and gear against its reference', () => {
  const folder = join(process.env.TUNERBRO_IMAGES!, 'tenere')
  const bytes = dataView(readFileSync(join(folder, readdirSync(folder).find(n => n.endsWith('.bin'))!)))
  const reference = parseXdf(readFileSync(join(folder, 'tenere.xdf')))
  const generated = demo(), view = dataView(generated.bytes)
  for (const map of generated.pack.items.filter(m => m.category === 'Response')) {
    const src = reference.items.find(m => m.name === map.name.replace('Response /', 'ETV /'))!
    expect([map.x.labels, map.y.labels]).toEqual([src.x.labels, src.y.labels])
    const values = (v: DataView, item: typeof map) => Array.from({ length: item.y.count }, (_, r) =>
      Array.from({ length: item.x.count }, (_, c) => readCell(v, item, cellOffset(item, r, c))))
    expect(values(view, map)).toEqual(values(bytes, src))
  }
})
