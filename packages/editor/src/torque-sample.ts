// SPDX-License-Identifier: AGPL-3.0-or-later
import torque from '../../../fixtures/torque-maps.json'

// Use the demo's first torque map and round the preview to the same 1/32 Nm resolution.
const member = torque.members[0]
export const demand = torque.axes[member.x]
export const rpm = torque.axes[member.y]
export const values = torque.surfaces[member.surface].map((row) => row.map((raw) => raw / 32 - 200))
export const selected = (r: number, c: number) => r >= 5 && r <= 8 && c >= 8 && c <= 10
export const delta = (r: number, c: number, percent: number) =>
  selected(r, c) ? Math.round((values[r][c] * percent * 32) / 100) / 32 : 0
