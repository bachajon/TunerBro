// SPDX-License-Identifier: AGPL-3.0-or-later
// Calibration IDs and memory layouts from YotaFlash. See NOTICE.
import type { Detection, Platform } from './types'

const ID = 'toyota-denso-gen2'
const ENGINE_FULL = 0x200000
const ENGINE_SMALL = 0x180000
const GEARBOX = 0x140000

const profiles: ReadonlyMap<string, number> = new Map([
  ...[
    '04A61',
    '04A71',
    '04A72',
    '04B31',
    '04B33',
    '04B42',
    '04B81',
    '04B82',
    '04B83',
    '04B91',
    '04C21',
  ].map((suffix): [string, number] => ['89663-' + suffix + '-', ENGINE_FULL]),
  ['89663-04B04-', ENGINE_SMALL],
  ['89663-04B14-', ENGINE_SMALL],
  ...['04014-', '04041-', '04070-A', '04072-', '04101-'].map((suffix): [string, number] => [
    '89665-' + suffix,
    GEARBOX,
  ]),
])

export function toyotaCalibration(image: Uint8Array): string {
  if (image.length < 0x101d) return ''
  return String.fromCharCode(...image.subarray(0x100c, 0x101d)).replace(/ +$/, '')
}

function detect(image: Uint8Array): Detection | null {
  const cal = toyotaCalibration(image)
  if (!/^8966[35]-[A-Z0-9]{5}-[A-Z0-9]?$/.test(cal)) return null
  const engine =
    cal.startsWith('89663-') && (image.length === ENGINE_FULL || image.length === ENGINE_SMALL)
  const tcm = cal.startsWith('89665-') && image.length === GEARBOX
  if (!engine && !tcm) return null
  return {
    platformId: ID,
    calibrationId: cal,
    imageSize: image.length,
    flashBase: 0,
    definitionOffset: 0,
    confidence: profiles.get(cal) === image.length ? 'identified' : 'structural',
    shape: engine ? 'engine' : 'gearbox',
  }
}

export const toyota = {
  id: ID,
  name: 'Toyota Denso Gen-2',
  detect,
} satisfies Platform
