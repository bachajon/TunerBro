// SPDX-License-Identifier: AGPL-3.0-or-later
// Image geometry from YamaFlash internal/yamaha/yamaha.go; model identity from webui/vehicles.go. See NOTICE.
import { imageView, type Detection, type Platform } from './types'

const FULL_SIZE = 0x200000
const APPLICATION = 0x10000
const FOOTER = 0x1ffef0
const APPLICATION_END = 0x1ffef7
const ECU_ID = 0x1ffd08
const ID = 'yamaha-rh850'

function detect(image: Uint8Array): Detection | null {
  if (image.length !== FULL_SIZE && image.length !== FULL_SIZE - APPLICATION) return null
  const flashBase = image.length === FULL_SIZE ? 0 : APPLICATION
  const view = imageView(image)
  const footer = FOOTER - flashBase
  if (
    view.getUint32(footer, true) !== APPLICATION ||
    view.getUint32(footer + 4, true) !== APPLICATION_END
  ) {
    return null
  }
  const idOffset = ECU_ID - flashBase
  // F804 calibration and F197 software match the host vehicle catalog.
  const known =
    view.getUint32(idOffset, false) === 0x1289c040 &&
    view.getUint32(idOffset + 4, false) === 0x42524c44 // BRLD
  return {
    platformId: ID,
    calibrationId: known ? 'BRL-8591A-10' : '',
    imageSize: image.length,
    flashBase,
    definitionOffset: APPLICATION - flashBase,
    confidence: known ? 'identified' : 'structural',
    shape: flashBase === 0 ? 'full' : 'plain',
  }
}

export const yamaha = {
  id: ID,
  name: 'Yamaha Denso RH850',
  detect,
} satisfies Platform
