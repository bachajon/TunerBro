// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Axis, DefinitionPack, MapItem } from '../packages/core/src/model'
import { throttle, rpm, responsePercent } from './response-shape'
export const DEMO_NAME = 'studio-demo.bin'
/** Synthetic byte layout. Every surface is generated in display units and quantized for storage. */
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
  const x = axis(throttle, '%', 'Throttle position'),
    y = axis(rpm, 'rpm', 'Engine speed')
  const items: MapItem[] = []
  for (let mode = 1; mode <= 4; mode++)
    for (let gear = 0; gear <= 6; gear++) {
      const offset = 0x4000 + items.length * 0x800
      const m: MapItem = {
        id: 'response-' + mode + '-' + gear,
        name: 'Response / Mode ' + mode + ' / Gear ' + gear,
        kind: 'table',
        origin: 'builtin',
        address: offset,
        category: 'Response',
        x,
        y,
        data: {
          bits: 16,
          scale: 100 / 696,
          digits: 1,
          unit: '%',
          offset,
          colStride: 2,
          rowStride: x.count * 2,
        },
        note: 'Synthetic response by engine speed and throttle position.',
      }
      for (let r = 0; r < y.count; r++)
        for (let c = 0; c < x.count; c++) {
          const base = responsePercent(r, c) / 100
          const shaped = Math.min(
            1,
            Math.max(0, base ** (1 - (mode - 1) * 0.06) * (1 - gear * 0.009)),
          )
          v.setUint16(offset + r * m.data.rowStride + c * 2, Math.round(shaped * 696), true)
        }
      items.push(m)
    }
  for (const [index, name] of ['Ignition advance', 'Fuel enrichment', 'Idle target'].entries()) {
    const offset = 0x16000 + index * 0x800
    items.push({
      ...items[0],
      id: 'demo-' + index,
      name,
      category: ['Ignition', 'Fuel', 'Idle control'][index],
      address: offset,
      data: { ...items[0].data, scale: 0.1, offset, unit: ['°', '%', 'rpm'][index] },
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
  const pack: DefinitionPack = { version: 1, name: 'Studio demo', regionSize: bytes.length, items }
  return { bytes, pack, name: DEMO_NAME }
}
