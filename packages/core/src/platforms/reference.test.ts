// SPDX-License-Identifier: AGPL-3.0-or-later
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { detectPlatform, yamaha } from './index'

const root = process.env.TUNERBRO_IMAGES
it.skipIf(!root)(
  'recognizes both local reference calibrations and maps equivalent Yamaha shapes',
  async () => {
    const found = new Set<string>()
    for (const file of await readdir(root!, { recursive: true })) {
      if (!file.toLowerCase().endsWith('.bin')) continue
      const image = await readFile(join(root!, file))
      const { platform, detection } = detectPlatform(image)!
      expect(detection.confidence).toBe('identified')
      expect(detection.imageSize).toBe(image.length)
      found.add(platform.id)
      if (platform.id === yamaha.id) {
        expect(detection.shape).toBe('plain')
        const full = new Uint8Array(0x200000)
        full.set(image, detection.flashBase)
        const complete = yamaha.detect(full)!
        expect(complete.calibrationId).toBe(detection.calibrationId)
        expect(complete.definitionOffset + complete.flashBase).toBe(
          detection.definitionOffset + detection.flashBase,
        )
      }
    }
    expect([...found].sort()).toEqual(['toyota-denso-gen2', 'yamaha-rh850'])
  },
)
