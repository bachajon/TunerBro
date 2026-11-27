// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFile } from 'node:fs/promises'
import { expect, it } from 'vitest'
import { families, familyPairs } from './families'
import type { MapItem } from './model'
import { hostXdfs } from '../../../fixtures/host'
import { parseXdf } from './xdf'

const engine = {
  'Spark MBT': [2],
  'Knock-limit spark': [2, 2],
  'Knock-event spark change': [3],
}
const automatic = {
  ...engine,
  'Shift banks': [11, 10],
  'Lock-up full': [5, 5, 2],
  'Lock-up flex': [3, 6, 2],
  'Torque maps': [5, 2],
  'Pedal response': [2, 8],
}
const manual = { ...engine, 'Torque maps': [5], 'Pedal curves': [6] }
const yamaha = {
  'Electronic throttle valve': [4, 7],
  'ETV deceleration': [8, 7],
  'IAP fuel': [2],
  'TPS fuel': [2],
  'Ignition advance': [2, 4],
  'Ignition trim': [20],
}
const holes: Record<string, string[]> = {
  'Lock-up full': ['Gear-hold · 6th · ON', 'Gear-hold · 6th · OFF'],
  'Lock-up flex': ['S-limit · 6th · ON', 'S-limit · 6th · OFF'],
}

function combinations(options: string[][]): string[][] {
  return options.reduce<string[][]>(
    (rows, choices) => rows.flatMap((row) => choices.map((choice) => [...row, choice])),
    [[]],
  )
}

for (const entry of [...hostXdfs('toyota'), ...hostXdfs('yamaha')])
  it(
    'resolves the exact family dimensions, members and sparse coordinates in ' + entry.file,
    async () => {
      const { items } = parseXdf(await readFile(entry.path))
      const expected =
        entry.platform === 'yamaha'
          ? yamaha
          : entry.file.startsWith('89665-')
            ? {}
            : items.length < 100
              ? manual
              : {
                  ...automatic,
                  ...(['89663-04B81-04B82-04B83.xdf', '89663-04C21.xdf'].includes(entry.file)
                    ? { 'Cruise upshift hold': [5] }
                    : {}),
                }
      const resolved = families(items)
      expect(
        Object.fromEntries(resolved.map((f) => [f.name, f.options.map((o) => o.length)])),
      ).toEqual(expected)
      const used = new Set<string>()
      const byId = new Map(items.map((item) => [item.id, item]))
      for (const f of resolved) {
        const occupied = new Set(f.members.map((m) => m.coords.join(' · ')))
        const missing = combinations(f.options)
          .map((c) => c.join(' · '))
          .filter((c) => !occupied.has(c))
        expect(missing, f.name).toEqual(holes[f.name] ?? [])
        expect(f.members.length + missing.length).toBe(f.options.reduce((n, o) => n * o.length, 1))
        for (const m of f.members) {
          expect(byId.get(m.item.id)).toBe(m.item)
          expect(used.has(m.item.id)).toBe(false)
          used.add(m.item.id)
          if (f.overlay) {
            expect(m.item.kind).toBe('table')
            expect(m.item.y.count).toBe(1)
            expect(m.item.z).toBeUndefined()
          }
        }
        if (missing.length) {
          const destination = missing[0].split(' · ')[0]
          const fullSource = f.options[0].find((set) => set !== destination)!
          expect(() => familyPairs(f, 0, fullSource, destination)).toThrow('Missing destination')
        }
      }
    },
  )

it('keeps shift pairs together and excludes values, singleton families and duplicate coordinates', () => {
  const table = (id: string, name: string, kind: MapItem['kind'] = 'table'): MapItem => ({
    id,
    name,
    kind,
    origin: 'user',
    address: 0,
    x: { count: 12, offset: 0, bits: 8, stride: 1 },
    y: { count: 1, offset: 0, bits: 8, stride: 1 },
    data: { offset: 0, bits: 8, colStride: 1, rowStride: 12 },
  })
  const grouped = families([
    table('a', 'Bank 0 normal D: 1-2 upshift'),
    table('b', 'Bank 0 normal D: 2-1 downshift'),
    table('c', 'Bank 1 ECT PWR: 6-5 downshift'),
    table('d', 'Bank 1 ECT PWR: 5-6 upshift'),
    table('e', 'Bank 2 cold/degraded: 1-2 upshift', 'value'),
    table('f', 'Knock-event spark change, set 0'),
    table('g', 'Spark MBT (best-torque advance), AFR 12.0 plane'),
    table('h', 'Spark MBT (best-torque advance), AFR 12.0 plane'),
  ])
  expect(grouped).toHaveLength(1)
  expect(grouped[0]).toMatchObject({
    name: 'Shift banks',
    overlay: [1],
    options: [
      ['Bank 0 normal D', 'Bank 1 ECT PWR'],
      ['1-2 upshift', '2-1 downshift', '6-5 downshift', '5-6 upshift'],
    ],
  })
  expect(grouped[0].members.map((m) => [m.item.id, m.group, m.dashed])).toEqual([
    ['a', 0, false],
    ['b', 0, true],
    ['c', 4, true],
    ['d', 4, false],
  ])
})
