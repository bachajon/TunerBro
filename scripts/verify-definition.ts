// SPDX-License-Identifier: AGPL-3.0-or-later
import type { DefinitionPack, Format, MapItem } from '../packages/core/src/model'
import { cellOffset, shown } from '../packages/core/src/values'

/** Verify representational equivalence without reading an ECU image. */
export function compareDefinition(source: DefinitionPack, converted: DefinitionPack) {
  if (source.items.length !== converted.items.length) throw Error('Item count differs')
  const byName = new Map<string, MapItem[]>()
  for (const item of converted.items) {
    const matches = byName.get(item.name) ?? []
    matches.push(item)
    byName.set(item.name, matches)
  }
  for (const item of source.items) {
    const peer = byName.get(item.name)?.shift()
    const check = (condition: boolean, field: string) => {
      if (!condition) throw Error(item.name + ' differs in ' + field)
    }
    if (!peer) throw Error(item.name + ' missing on import')
    check(item.kind === peer.kind && item.address === peer.address, 'kind/address')
    check((item.mask ?? 0) === (peer.mask ?? 0), 'bit mask')
    const fmt = (a: Format, b: Format, shift = 0, peerShift = 0) => {
      check(
        a.bits === b.bits &&
          !!a.signed === !!b.signed &&
          !!a.float === !!b.float &&
          !!a.big === !!b.big,
        'number encoding',
      )
      check(
        (a.unit ?? '') === (b.unit ?? '') && (a.digits ?? 0) === (b.digits ?? 0),
        'display units/precision',
      )
      for (const n of [0, 1, 7, 123, 255, -13]) {
        const left = shown(a, n / 2 ** shift),
          right = shown(b, n / 2 ** peerShift)
        check(
          Object.is(left, right) || Math.abs(left - right) < 1e-9 * Math.max(1, Math.abs(left)),
          'conversion',
        )
      }
    }
    for (const key of ['x', 'y', 'z'] as const) {
      const a = item[key],
        b = peer[key]
      check(!!a === !!b, key + ' axis presence')
      if (!a || !b) continue
      check(a.count === b.count, key + ' count')
      if (a.labels) {
        check(JSON.stringify(a.labels) === JSON.stringify(b.labels), key + ' breakpoints')
        check(
          (a.labelText ?? []).every((s, i) => !s || s === b.labelText?.[i]),
          key + ' breakpoint names',
        )
      } else {
        check(
          !b.labels && a.offset === b.offset && (a.count === 1 || a.stride === b.stride),
          key + ' axis storage',
        )
        fmt(a, b)
      }
    }
    fmt(item.data, peer.data, item.shift, peer.shift)
    // Affine byte strides are identical everywhere when the origins and unit increments agree.
    for (const [r, c, p] of [
      [0, 0, 0],
      [item.y.count - 1, 0, 0],
      [0, item.x.count - 1, 0],
      [0, 0, (item.z?.count ?? 1) - 1],
    ]) {
      check(cellOffset(item, r, c, p) === cellOffset(peer, r, c, p), 'value address')
    }
  }
}
