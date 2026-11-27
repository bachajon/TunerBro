// SPDX-License-Identifier: AGPL-3.0-or-later
import type { MapItem } from '../../packages/core/src/model'

// Derive expectations directly from the synthetic definition and independently of
// the production value conversion and formatting implementations.
export function rawValue(map: MapItem, physical: number) {
  return Math.round((physical - (map.data.add ?? 0)) / (map.data.scale ?? 1))
}

export function display(map: MapItem, raw: number) {
  const shown = raw * (map.data.scale ?? 1) + (map.data.add ?? 0)
  return String(Number(shown.toFixed(map.data.digits ?? 0)))
}
