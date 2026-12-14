// SPDX-License-Identifier: AGPL-3.0-or-later
import { it, expect, vi } from 'vitest'
import { demo } from '../../../fixtures/demo'
import { liveDemo, startTour, scanStart, scanEnd } from './live-demo'
import { Controller } from './controller'
import { analyze, extent } from './analysis'
import { discover } from './discovery'
import { readCell, cellOffset, dataView } from '../../core/src'
import { saveProject, readProject } from './project'

it('uses the original grid, values and axis labels with twelve undoable changes', () => {
  const original = demo(),
    { session, pack } = liveDemo(),
    map = pack.items[0]
  expect(pack).toEqual(original.pack)
  const left = dataView(original.bytes)
  let count = 0
  for (let row = 0; row < map.y.count; row++)
    for (let col = 0; col < map.x.count; col++) {
      const offset = cellOffset(map, row, col)
      const expected = readCell(left, map, offset)
      expect(readCell(session.opened, map, offset)).toBe(expected)
      if (readCell(session.view, map, offset) !== expected) count++
    }
  expect(count).toBe(12)
  const report = analyze({
    kind: 'overview',
    items: pack.items,
    current: session.bytes,
    reference: session.original,
    delta: 0,
    referenceDelta: 0,
  })
  expect(report.stats).toEqual([expect.objectContaining({ count: 12, up: 6, down: 6, peak: 2 })])
  expect(report.unknown).toBe(0)
  expect(session.undo()).toBe('Sample comparison')
  expect(session.dirty).toBe(false)
  session.redo()
  expect(session.changed.size).toBe(report.changed)
})
it('finds an actual unlabelled table without overlapping a map or creating a definition', () => {
  const { session, pack } = liveDemo()
  expect(pack.items.every((m) => extent(m, 0) <= scanStart)).toBe(true)
  const result = discover({
    kind: 'discover',
    bytes: session.bytes,
    start: scanStart,
    end: scanEnd,
  })
  expect(result.candidates[0]).toMatchObject({
    cols: 17,
    rows: 17,
    header: true,
    offset: scanStart + 72,
  })
  expect(pack.items.some((m) => m.data.offset === result.candidates[0].offset)).toBe(false)
})
it('resets the sample and replaces the entire trial session when a user file opens', async () => {
  const c = new Controller({ standalone: true }, '')
  startTour(c)
  const first = c.session!
  expect(c.unsaved).toBe(false)
  first.undo()
  c.changed('Undo')
  expect(c.unsaved).toBe(true)
  startTour(c)
  expect(c.session).not.toBe(first)
  expect(c.unsaved).toBe(false)
  const source = new Uint8Array(64).fill(23)
  vi.spyOn(c, 'work').mockResolvedValue({ found: [] })
  await c.open('my-file.bin', source)
  expect(c.preview).toBe(false)
  expect(c.isDemo).toBe(false)
  expect(c.session!.canUndo).toBe(false)
  expect(c.pack.items).toEqual([])
  expect(c.session!.bytes).toEqual(source)
  expect(c.unsaved).toBe(false)
})
it('starts from the same stock image, with the discovery table and a clean history', () => {
  const c = new Controller({ standalone: true }, '')
  startTour(c)
  const original = c.session!.original
  startTour(c, 'stock')
  expect(c.preview).toBe(false)
  expect(c.unsaved).toBe(false)
  expect(c.session!.canUndo).toBe(false)
  expect(Buffer.compare(c.session!.bytes, original)).toBe(0)
})
it('keeps trial edits in an offline project without changing the source sample', async () => {
  const { session, name, pack, offset } = liveDemo()
  session.edit('Test', pack.items[0], [[0, 0]], () => 42)
  const data = await saveProject({
    name,
    pack,
    original: session.original,
    bytes: session.bytes,
    marks: [],
    demo: true,
    delta: 0,
    view: {
      layout: 'full',
      paired: true,
      section: 'hex',
      offset,
      selected: pack.items[0].id,
      plane: 0,
      corner: 'bottom-right',
    },
  })
  const restored = await readProject(new Blob([new Uint8Array(data)]))
  expect(readCell(dataView(restored.bytes), pack.items[0], pack.items[0].address)).toBe(42)
  expect(readCell(dataView(restored.original), pack.items[0], pack.items[0].address)).toBe(23.5)
  expect(restored.view.offset).toBe(offset)
  expect(restored.demo).toBe(true)
})
