// SPDX-License-Identifier: AGPL-3.0-or-later
import type { MapItem } from './model'
import {
  cellOffset,
  checkItem,
  dataView,
  rawForCell,
  readCell,
  readOnlyReason,
  readRaw,
  writeRaw,
} from './values'
import { EditSession, type Span } from './session'

interface FamilyRule {
  name: string
  dims: string[]
  regex: RegExp
  overlay?: number[]
  shiftPairs?: boolean
}
const rules: FamilyRule[] = [
  {
    name: 'Response surface',
    dims: ['Mode', 'Gear'],
    regex: /^Response \/ (Mode \d+) \/ (Gear \d+)$/,
  },
  {
    name: 'Electronic throttle valve',
    dims: ['Mode', 'Gear'],
    regex: /^ETV \/ (Mode \d+) \/ (Gear \d+)$/,
  },
  {
    name: 'ETV deceleration',
    dims: ['Power mode', 'Gear'],
    regex: /^ETV Decel \/ (PM \w+) \/ (Gear \d+)$/,
  },
  { name: 'IAP fuel', dims: ['Cylinder'], regex: /^IAP Fuel \/ Cylinder (\d+)$/ },
  { name: 'TPS fuel', dims: ['Cylinder'], regex: /^TPS Fuel \/ Cylinder (\d+)$/ },
  { name: 'Ignition advance', dims: ['Group', 'Mode'], regex: /^Ignition \/ (.*?) \/ (Mode \d+)$/ },
  { name: 'Ignition trim', dims: ['Map'], regex: /^Ign Trim \/ (Map .*)$/ },
  {
    name: 'Shift banks',
    dims: ['Bank', 'Shift line'],
    regex: /^(Bank \d [^:]+|Override 0x[\dA-F]+ \[dormant\]): (\d-\d (?:upshift|downshift))$/,
    overlay: [1],
    shiftPairs: true,
  },
  {
    name: 'Lock-up full',
    dims: ['Set', 'Gear', 'Switch'],
    regex: /^Lock-up full \(sched 2\) ([^:]+): (\d(?:st|nd|rd|th)) (ON|OFF)$/,
    overlay: [1, 2],
  },
  {
    name: 'Lock-up flex',
    dims: ['Set', 'Gear', 'Switch'],
    regex: /^Lock-up flex \(sched 1\) ([^:]+): (\d(?:st|nd|rd|th)) (ON|OFF)$/,
    overlay: [1, 2],
  },
  {
    name: 'Torque maps',
    dims: ['Gear', 'Map'],
    regex: /^Torque map (\d(?:st|nd|rd|th)) ([AB] \((?:lock-up engaged|converter open)\))$/,
  },
  { name: 'Torque maps', dims: ['Gear'], regex: /^Torque map (\d(?:st|nd|rd|th)) gear$/ },
  {
    name: 'Pedal response',
    dims: ['Table', 'Gear'],
    regex: /^Pedal response (B normal|A ECT PWR): (R|N-P|\d(?:st|nd|rd|th))$/,
    overlay: [1],
  },
  {
    name: 'Pedal curves',
    dims: ['Gear'],
    regex: /^Pedal curve: (\d(?:st|nd|rd|th)) gear$/,
    overlay: [0],
  },
  {
    name: 'Cruise upshift hold',
    dims: ['Gear'],
    regex: /^Cruise upshift hold time vs drive-force margin: (\d(?:st|nd|rd|th)) gear$/,
    overlay: [0],
  },
  {
    name: 'Spark MBT',
    dims: ['AFR plane'],
    regex: /^Spark MBT \(best-torque advance\), (AFR [\d.]+) plane$/,
  },
  {
    name: 'Knock-limit spark',
    dims: ['Pair', 'Map'],
    regex: /^Knock-limit spark, (pair \d) (map [AB])$/,
  },
  {
    name: 'Knock-event spark change',
    dims: ['Set'],
    regex: /^Knock-event spark change, (set \d)$/,
  },
]
export interface FamilyMember {
  item: MapItem
  coords: string[]
  /** An up/down shift pair, or ON/OFF lines of one gear, share this color. */
  group: number
  dashed: boolean
}
export interface Family {
  name: string
  dims: string[]
  options: string[][]
  members: FamilyMember[]
  overlay?: number[]
}
export function families(items: MapItem[]): Family[] {
  const result: Family[] = []
  const taken = new Set<string>()
  for (const rule of rules) {
    const options: string[][] = rule.dims.map(() => [])
    const members: FamilyMember[] = []
    const seen = new Set<string>()
    let unique = true
    for (const item of items) {
      if (item.kind !== 'table' || taken.has(item.id)) continue
      const match = rule.regex.exec(item.name)
      if (!match) continue
      const coords = match.slice(1).map((s) => s.charAt(0).toUpperCase() + s.slice(1))
      const key = JSON.stringify(coords)
      if (seen.has(key)) {
        unique = false
        break
      }
      seen.add(key)
      coords.forEach((s, i) => {
        if (!options[i].includes(s)) options[i].push(s)
      })
      let group = 0,
        dashed = false
      if (rule.shiftPairs) {
        const line = coords[1]
        group = Math.max(Number(line[0]), Number(line[2])) - 2
        dashed = line.endsWith('downshift')
      } else if (rule.overlay) {
        const dim = rule.overlay[0]
        group = options[dim].indexOf(coords[dim])
        dashed = coords.at(-1) === 'OFF'
      }
      members.push({ item, coords, group, dashed })
    }
    if (members.length < 2 || !unique) continue
    for (const m of members) taken.add(m.item.id)
    result.push({ name: rule.name, dims: rule.dims, options, members, overlay: rule.overlay })
  }
  return result
}
export interface MemberPair {
  from: MapItem
  to: MapItem
}
export function familyPairs(f: Family, dimension: number, from: string, to: string): MemberPair[] {
  if (from === to || !f.options[dimension]?.includes(from) || !f.options[dimension]?.includes(to))
    throw new Error('Choose two different options')
  return f.members
    .filter((m) => m.coords[dimension] === from)
    .map((m) => {
      const target = f.members.find((t) =>
        t.coords.every((v, i) => v === (i === dimension ? to : m.coords[i])),
      )
      if (!target) throw new Error('Missing destination for ' + m.item.name)
      return { from: m.item, to: target.item }
    })
}
export function copyFamily(session: EditSession, pairs: MemberPair[], delta = 0) {
  const writes: Span[] = []
  for (const { from, to } of pairs) {
    const reason = readOnlyReason(to)
    if (reason) throw new Error(reason)
    if (
      from.x.count !== to.x.count ||
      from.y.count !== to.y.count ||
      (from.z?.count ?? 1) !== (to.z?.count ?? 1)
    )
      throw new Error('Family members have different dimensions')
    checkItem(from, session.bytes.length, delta)
    checkItem(to, session.bytes.length, delta)
    const encoding = (m: MapItem) =>
      JSON.stringify([
        m.kind,
        m.data.bits,
        !!m.data.signed,
        !!m.data.big,
        !!m.data.float,
        m.data.scale ?? 1,
        m.data.add ?? 0,
        m.data.math,
        m.data.conversion,
        m.shift ?? 0,
        m.mask,
      ])
    const identical = encoding(from) === encoding(to) && !to.mask
    for (let p = 0; p < (to.z?.count ?? 1); p++)
      for (let r = 0; r < to.y.count; r++)
        for (let c = 0; c < to.x.count; c++) {
          const src = cellOffset(from, r, c, p, delta),
            dst = cellOffset(to, r, c, p, delta)
          let bytes: Uint8Array
          if (identical) bytes = session.bytes.slice(src, src + to.data.bits / 8)
          else {
            bytes = new Uint8Array(to.data.bits / 8)
            writeRaw(
              dataView(bytes),
              to.data,
              0,
              rawForCell(
                to,
                readCell(session.view, from, src),
                readRaw(session.view, to.data, dst),
              ),
            )
          }
          writes.push({ offset: dst, bytes })
        }
  }
  return session.commit('Copy across family', writes)
}
