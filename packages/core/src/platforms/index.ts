// SPDX-License-Identifier: GPL-3.0-or-later
import { yamaha } from './yamaha';
import { toyota } from './toyota';
import type { Platform, Detection } from './types';

export { yamaha, toyota };
export type { Platform, Detection } from './types';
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
