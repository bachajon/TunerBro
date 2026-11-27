// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest'
import { detectPlatform, toyota, yamaha } from './index'

function application(full: boolean, identified = true) {
  const image = new Uint8Array(full ? 0x200000 : 0x1f0000)
  const view = new DataView(image.buffer)
  const base = full ? 0 : 0x10000
  view.setUint32(0x1ffef0 - base, 0x10000, true)
  view.setUint32(0x1ffef4 - base, 0x1ffef7, true)
  if (identified) {
    view.setUint32(0x1ffd08 - base, 0x1289c040)
    view.setUint32(0x1ffd0c - base, 0x42524c44)
  }
  return image
}

describe('calibration and address recognition', () => {
  for (const full of [true, false]) {
    it(
      'maps the ' + (full ? 'full' : 'plain') + ' Yamaha layout into file and memory addresses',
      () => {
        const image = application(full)
        const d = detectPlatform(image)!.detection
        expect(d).toEqual({
          platformId: yamaha.id,
          calibrationId: 'BRL-8591A-10',
          confidence: 'identified',
          imageSize: image.length,
          flashBase: full ? 0 : 0x10000,
          definitionOffset: full ? 0x10000 : 0,
          shape: full ? 'full' : 'plain',
        })
        expect(0x1adc64 + d.definitionOffset + d.flashBase).toBe(0x1bdc64)
        const backing = new Uint8Array(image.length + 25)
        backing.set(image, 17)
        expect(yamaha.detect(backing.subarray(17, 17 + image.length))).toEqual(d)
      },
    )
    it(
      'requires both end addresses and both identity markers in the ' +
        (full ? 'full' : 'plain') +
        ' layout',
      () => {
        const image = application(full)
        const base = full ? 0 : 0x10000
        for (const address of [0x1ffef0, 0x1ffef4]) {
          image[address - base] ^= 1
          expect(yamaha.detect(image)).toBeNull()
          image[address - base] ^= 1
        }
        for (const address of [0x1ffd08, 0x1ffd0c]) {
          image[address - base] ^= 1
          expect(yamaha.detect(image)).toMatchObject({
            confidence: 'structural',
            calibrationId: '',
          })
          image[address - base] ^= 1
        }
        expect(yamaha.detect(image.subarray(1))).toBeNull()
      },
    )
  }

  const ids = [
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
    ].map((suffix) => ['89663-' + suffix + '-', 0x200000] as const),
    ...['04B04', '04B14'].map((suffix) => ['89663-' + suffix + '-', 0x180000] as const),
    ...['04014-', '04041-', '04070-A', '04072-', '04101-'].map(
      (suffix) => ['89665-' + suffix, 0x140000] as const,
    ),
  ]
  function stamped(id: string, size: number) {
    const image = new Uint8Array(size)
    image.set(new TextEncoder().encode(id.padEnd(17)), 0x100c)
    return image
  }
  it('identifies the Toyota module and calibration only at the recorded size', () => {
    for (const [id, size] of ids) {
      const d = detectPlatform(stamped(id, size))!.detection
      expect(d).toMatchObject({
        platformId: toyota.id,
        calibrationId: id,
        confidence: 'identified',
        shape: id.startsWith('89663') ? 'engine' : 'gearbox',
        imageSize: size,
        flashBase: 0,
        definitionOffset: 0,
      })
      expect(detectPlatform(stamped(id, size - 1))).toBeNull()
    }
    expect(toyota.detect(stamped('89663-04B04-', 0x200000))?.confidence).toBe('structural')
    expect(toyota.detect(stamped('89663-AB123-', 0x180000))?.confidence).toBe('structural')
    expect(toyota.detect(stamped('89663-INVALID', 0x200000))).toBeNull()
    expect(detectPlatform(new Uint8Array(0x200000))).toBeNull()
  })
})
