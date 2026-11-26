// SPDX-License-Identifier: GPL-3.0-or-later
import { yamaha } from './yamaha';
import { toyota } from './toyota';
import type { Platform, Detection } from './types';

export { yamaha, toyota };
export type { Platform, Detection, ChecksumStatus, ChecksumRegion } from './types';
export const platforms: readonly Platform[] = [toyota, yamaha];

export function detectPlatform(
  image: Uint8Array,
  candidates: readonly Platform[] = platforms,
): { platform: Platform; detection: Detection } | null {
  for (const platform of candidates) {
    const detection = platform.detect(image);
    if (detection) return { platform, detection };
  }
  return null;
}

/** Apply the correction and offline checks used by the host's Tune save action. */
export function finalizeImage(
  image: Uint8Array,
  match: { platform: Platform; detection: Detection },
  original?: Uint8Array,
): Uint8Array {
  const { platform, detection } = match;
  if (!platform.checksum) throw new Error(platform.name + ' has no checksum correction for this image.');
  const fixed = platform.checksum.fix(image, detection, original);
  if (fixed.length !== image.length) throw new Error('Checksum correction changed the image size.');
  platform.validateForSave?.(fixed, detection);
  const status = platform.checksum.verify(fixed, detection);
  if (status.state !== 'ok') throw new Error(status.reason);
  return fixed;
}
