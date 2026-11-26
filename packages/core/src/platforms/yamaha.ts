// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from YamaFlash internal/yamaha/yamaha.go. See NOTICE.
import { imageView, type Detection, type Platform } from './types';

const FULL_SIZE = 0x200000;
const APPLICATION = 0x10000;
const COMPENSATION = 0x1ffef8;
const TARGET = 0x5aa5a55a;
const FOOTER = COMPENSATION - 8;
const ECU_ID = 0x1ffd08;
const ID = 'yamaha-rh850';

function detect(image: Uint8Array): Detection | null {
  if (image.length !== FULL_SIZE && image.length !== FULL_SIZE - APPLICATION) return null;
  const flashBase = image.length === FULL_SIZE ? 0 : APPLICATION;
  const view = imageView(image);
  const footer = FOOTER - flashBase;
  if (view.getUint32(footer, true) !== APPLICATION || view.getUint32(footer + 4, true) !== COMPENSATION - 1) {
    return null;
  }
  const idOffset = ECU_ID - flashBase;
  // The reference's F804 identifier and F197 model are adjacent in ROM.
  const known = view.getUint32(idOffset, false) === 0x1289c040
    && view.getUint32(idOffset + 4, false) === 0x42524c44; // BRLD
  return {
    platformId: ID,
    calibrationId: known ? 'BRL-8591A-10' : '',
    imageSize: image.length,
    flashBase,
    definitionOffset: APPLICATION - flashBase,
    confidence: known ? 'identified' : 'structural',
    shape: flashBase === 0 ? 'full' : 'plain',
  };
}

function matches(image: Uint8Array, detection: Detection) {
  const current = detect(image);
  return current !== null && detection.platformId === ID
    && current.flashBase === detection.flashBase && current.imageSize === detection.imageSize
    && current.calibrationId === detection.calibrationId;
}

function sum32(image: Uint8Array, flashBase: number): number {
  const view = imageView(image);
  let sum = 0;
  const end = COMPENSATION + 4 - flashBase;
  for (let i = APPLICATION - flashBase; i < end; i += 4) {
    sum = (sum + view.getUint32(i, true)) >>> 0;
  }
  return sum;
}

export const yamaha = {
  id: ID,
  name: 'Yamaha Denso RH850',
  detect,
  checksum: {
    verify(image, detection) {
      if (!matches(image, detection)) {
        return { state: 'unknown', reason: 'The Yamaha footer or image identity differs from the opened image.', regions: [] };
      }
      const ok = sum32(image, detection.flashBase) === TARGET;
      return {
        state: ok ? 'ok' : 'stale',
        reason: ok ? 'The application sum32 matches.' : 'The application sum32 needs correction.',
        regions: [{ offset: COMPENSATION - detection.flashBase, length: 4, label: 'Sum32 compensation' }],
      };
    },
    fix(image, detection) {
      if (!matches(image, detection)) throw new Error('Cannot correct sum32 for a different Yamaha image geometry or identity.');
      const offset = COMPENSATION - detection.flashBase;
      const stored = imageView(image).getUint32(offset, true);
      const sum = sum32(image, detection.flashBase);
      const output = new Uint8Array(image);
      imageView(output).setUint32(offset, (stored + TARGET - sum) >>> 0, true);
      return output;
    },
  },
} satisfies Platform;
