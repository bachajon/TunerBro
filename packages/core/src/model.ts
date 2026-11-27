// SPDX-License-Identifier: AGPL-3.0-or-later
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
  /** Parser diagnostic when physical conversion is unavailable and only stored values can be displayed. */
  unsupportedEquation?: string
  inverseMath?: string
  unsupportedInverse?: string
  statusRanges?: [number, number, string][]
  conversion?: Conversion
}
export type Conversion =
  | { kind: 'rational'; coefficients: number[] }
  | {
      kind: 'table'
      pairs: [number, number][]
      interpolate: boolean
      defaultValue?: number | string
    }
  | { kind: 'verbal'; ranges: [number, number, string][]; defaultValue?: string }
export interface Axis extends Format {
  limits?: [number, number]
  readOnly?: string
  offset: number
  stride: number
  count: number
  labels?: number[]
  labelText?: (string | null)[]
  /** An increasing logical index addresses decreasing byte positions. */
  descending?: boolean
  /** Explicit decoding convention for a difference-deposited distribution. */
  deposit?: 'first-plus-deltas' | 'maximum-minus-deltas'
  /** Physical dimensions behind the flattened higher-dimensional plane selector. */
  components?: Axis[]
  derived?: { kind: 'normalization'; source: MapItem } | { kind: 'rescale'; pairs: Axis }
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
export interface ComputedCharacteristic {
  id: string
  name: string
  description: string
  kind: 'virtual' | 'dependent'
  shape: string
  formula: string
  unsupportedEquation?: string
  refs: string[]
  limits: [number, number]
  category?: string
  format: Partial<Format>
}

export interface DefinitionPack {
  computed?: ComputedCharacteristic[]
  version: 1
  name: string
  items: MapItem[]
  /** Add to definition addresses to reach the opened file. */
  recommendedFileOffset?: number
  regionSize?: number
  diagnostics?: string[]
  epk?: { value: string; address: number; additionalAddresses?: number[] }
}
