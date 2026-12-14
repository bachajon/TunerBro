// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, DefinitionPack, MapItem } from '../packages/core/src/model'
import torque from './torque-maps.json' with { type: 'json' }
import throttle from './response-maps.json' with { type: 'json' }
export const DEMO_NAME = 'studio-demo.bin'
export const scanStart = 0x30000
export const scanEnd = scanStart + 0x1000
/** The demo uses its own byte layout. Each map has independent editable storage. */
export function demo() {
  const bytes = new Uint8Array(0x1f0000),
    v = new DataView(bytes.buffer)
  v.setUint32(0x1efef0, 0x10000, true)
  v.setUint32(0x1efef4, 0x1ffef7, true)
  const axis = (labels: number[], unit: string, name: string): Axis => ({
    count: labels.length,
    labels,
    unit,
    name,
    bits: 16,
    offset: 0,
    stride: 0,
    digits: unit === '%' ? 1 : 0,
  })
  const items: MapItem[] = []
  function addFamily(
    family: typeof torque,
    start: number,
    category: string,
    xName: string,
    yName: string,
    format: { scale: number; add?: number; unit: string },
  ) {
    let offset = start
    for (const member of family.members) {
      const x = axis(family.axes[member.x], '%', xName)
      const y = axis(family.axes[member.y], 'rpm', yName)
      const rows = family.surfaces[member.surface]
      items.push({
        id: member.name,
        name: member.name,
        kind: 'table',
        origin: 'builtin',
        address: offset,
        category,
        x, y,
        data: { ...format, bits: 16, digits: 1, offset, colStride: 2, rowStride: x.count * 2 },
      })
      for (const row of rows)
        for (const raw of row) {
          v.setUint16(offset, raw, true)
          offset += 2
        }
    }
  }
  addFamily(torque, 0x20000, 'Torque request', 'Drive-module accel', 'In-gear input speed',
    { scale: 1 / 32, add: -200, unit: 'Nm' })
  const responseStart = items.length
  addFamily(throttle, 0x4000, 'Response', 'Throttle position', 'Engine speed',
    { scale: 100 / 696, unit: '%' })
  const response = items[responseStart]
  const { x, y } = response
  for (const [index, name] of ['Ignition advance', 'Fuel enrichment', 'Idle target'].entries()) {
    const offset = 0x16000 + index * 0x800
    items.push({
      ...response,
      id: 'demo-' + index,
      name,
      category: ['Ignition', 'Fuel', 'Idle control'][index],
      address: offset,
      data: { ...response.data, scale: 0.1, offset, unit: ['°', '%', 'rpm'][index] },
    })
    for (let r = 0; r < y.count; r++)
      for (let c = 0; c < x.count; c++)
        v.setUint16(offset + (r * x.count + c) * 2, 100 + index * 150 + 4 * r + c * 6, true)
  }
  const scalar = axis([0], '', '')
  const constants = [
    {
      id: 'idle-speed',
      name: 'Idle speed',
      note: 'Target speed with the throttle closed.',
      unit: 'rpm',
      value: 1250,
    },
    {
      id: 'fan-temperature',
      name: 'Fan start temperature',
      note: 'Coolant temperature at which the fan starts.',
      unit: '°C',
      value: 96,
    },
    {
      id: 'fan-hysteresis',
      name: 'Fan hysteresis',
      note: 'Temperature drop before the fan stops.',
      unit: '°C',
      value: 4,
    },
  ]
  for (const [index, entry] of constants.entries()) {
    const offset = 0x18000 + index * 2
    v.setUint16(offset, entry.value, true)
    items.push({
      id: entry.id,
      name: entry.name,
      note: entry.note,
      kind: 'value',
      origin: 'builtin',
      category: 'Constants',
      address: offset,
      x: scalar,
      y: scalar,
      data: { offset, bits: 16, colStride: 2, rowStride: 2, unit: entry.unit },
    })
  }
  // A separate unlabelled table gives Discover a deterministic, verifiable example.
  let at = scanStart
  function word(n: number) {
    v.setUint16(at, n, true)
    at += 2
  }
  word(17)
  word(17)
  for (let x = 0; x < 17; x++) word(x * 625)
  for (let y = 0; y < 17; y++) word(600 + y * 400)
  for (let y = 0; y < 17; y++) for (let x = 0; x < 17; x++) word(400 + x * (120 - (y - 9) ** 2))
  const pack: DefinitionPack = { version: 1, name: 'Studio demo', regionSize: bytes.length, items }
  return { bytes, pack, name: DEMO_NAME }
}
