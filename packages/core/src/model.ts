// SPDX-License-Identifier: GPL-3.0-or-later
/** Offsets refer to definition space. The caller adds a single mapping delta to reach the file. */
export interface Format {
  bits: 8 | 16 | 32 | 64
  signed?: boolean
  float?: boolean
  big?: boolean
  scale?: number
  add?: number
  digits?: number
  unit?: string
  name?: string
  math?: string
  conversion?: Conversion
}
export type Conversion =
  | { kind: 'rational'; coefficients: number[] }
  | { kind: 'table'; pairs: [number, number][]; interpolate: boolean }
  | { kind: 'verbal'; ranges: [number, number, string][] }
export interface Axis extends Format {
  offset: number
  stride: number
  count: number
  labels?: number[]
  labelText?: (string | null)[]
}
export interface Cells extends Format {
  offset: number
  colStride: number
  rowStride: number
  planeStride?: number
}
export interface MapItem {
  id: string
  name: string
  kind: 'table' | 'value' | 'flag' | 'ascii' | 'measurement'
  origin: 'scan' | 'profile' | 'xdf' | 'a2l' | 'user' | 'builtin'
  address: number
  end?: number
  category?: string
  note?: string
  shift?: number
  x: Axis
  y: Axis
  z?: Axis
  data: Cells
  mask?: number
  limits?: [number, number]
  extendedLimits?: [number, number]
  readOnly?: string
}
export interface DefinitionPack {
  version: 1
  name: string
  items: MapItem[]
  regionSize?: number
  diagnostics?: string[]
  epk?: { value: string; address: number }
}
