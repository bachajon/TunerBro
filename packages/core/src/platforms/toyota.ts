// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from YotaFlash internal/firmware/checksum.go and internal/tune/tune.go. See NOTICE.
import { imageView, type Detection, type Platform, type ChecksumRegion } from './types';

const ID = 'toyota-denso-gen2';
const BALANCE = 0x3080;
const AUX = 0x3082;
const ADLER = 0x3084;
const WORD_TARGET = 0xaa55;
const ENGINE_FULL = 0x200000;
const ENGINE_SMALL = 0x180000;
const GEARBOX = 0x140000;

const profiles: ReadonlyMap<string, number> = new Map([
  ...['04A61', '04A71', '04A72', '04B31', '04B33', '04B42', '04B81',
    '04B82', '04B83', '04B91', '04C21'].map((suffix): [string, number] => ['89663-' + suffix + '-', ENGINE_FULL]),
  ['89663-04B04-', ENGINE_SMALL], ['89663-04B14-', ENGINE_SMALL],
  ...['04014-', '04041-', '04070-A', '04072-', '04101-'].map((suffix): [string, number] => ['89665-' + suffix, GEARBOX]),
]);

export function toyotaCalibration(image: Uint8Array): string {
  if (image.length < 0x101d) return '';
  return String.fromCharCode(...image.subarray(0x100c, 0x101d)).replace(/ +$/, '');
}

function detect(image: Uint8Array): Detection | null {
  const cal = toyotaCalibration(image);
  const engine = cal.startsWith('89663-') && (image.length === ENGINE_FULL || image.length === ENGINE_SMALL);
  const tcm = cal.startsWith('89665-') && image.length === GEARBOX;
  if (!engine && !tcm) return null;
  return {
    platformId: ID, calibrationId: cal, imageSize: image.length,
    flashBase: 0, definitionOffset: 0,
    confidence: profiles.get(cal) === image.length ? 'identified' : 'structural',
    shape: engine ? 'engine' : 'gearbox',
  };
}

// Calculate Adler-32 as though the eight checksum bytes were zero. Reduce in
// blocks rather than performing a division for every byte of a multi-MiB ROM.
function calculateAdler(image: Uint8Array): number {
  let a = 1;
  let b = 0;
  function accumulate(start: number, end: number) {
    while (start < end) {
      const stop = Math.min(start + 5552, end);
      for (; start < stop; start++) {
        a += image[start]!;
        b += a;
      }
      a %= 65521;
      b %= 65521;
    }
  }
  accumulate(0, BALANCE);
  b += a * 8;
  accumulate(ADLER + 4, image.length);
  return ((b << 16) | a) >>> 0;
}

function calculate(image: Uint8Array, engine: boolean) {
  const adler = calculateAdler(image);
  let balance = 0;
  if (engine) {
    const view = imageView(image);
    let words = 0;
    for (let offset = 0; offset < image.length; offset += 2) words += view.getUint16(offset, true);
    const others = words - view.getUint16(BALANCE, true)
      - view.getUint16(ADLER, true) - view.getUint16(ADLER + 2, true);
    balance = (WORD_TARGET - others - (adler & 0xffff) - (adler >>> 16)) & 0xffff;
  }
  return { adler, balance };
}

function selfCheck(image: Uint8Array, d: Detection): string | undefined {
  const engine = d.shape === 'engine';
  const view = imageView(image);
  const actual = calculate(image, engine);
  const storedBalance = view.getUint16(BALANCE, true);
  if (actual.adler !== view.getUint32(ADLER, true)) return 'The stored Adler-32 differs from the calculated checksum.';
  if (actual.balance === storedBalance && profiles.get(d.calibrationId) === image.length) return;
  if (view.getUint16(AUX, true) !== 0 || (!engine && storedBalance !== 0)) {
    return 'The image uses an uncharacterized nonzero checksum field.';
  }
  if (actual.balance !== storedBalance) return 'The engine word sum does not equal 0xAA55.';
}

function currentDetection(image: Uint8Array, opened: Detection) {
  const d = detect(image);
  if (!d || opened.platformId !== ID || d.calibrationId !== opened.calibrationId || d.imageSize !== opened.imageSize) {
    return null;
  }
  return d;
}

function checksumRegions(): ChecksumRegion[] {
  return [
    { offset: BALANCE, length: 2, label: 'ROM balance word' },
    { offset: ADLER, length: 4, label: 'Adler-32' },
  ];
}

export const toyota = {
  id: ID,
  name: 'Toyota Denso Gen-2',
  detect,
  validateForSave(image, opened) {
    const d = currentDetection(image, opened);
    if (!d || !/^8966[35]-[0-9A-Z]{5}-[0-9A-Z]?$/.test(d.calibrationId)) {
      throw new Error('The Toyota module ID or image size is unrecognized.');
    }
    for (let i = 0; i < 36; i++) {
      if (image[0x1000 + i] !== image[image.length - 36 + i]) {
        throw new Error('The Toyota identity block at 0x1000 must match the final 36 bytes.');
      }
    }
  },
  checksum: {
    verify(image, opened) {
      const d = currentDetection(image, opened);
      if (!d) return { state: 'unknown', reason: 'The Toyota calibration or image size differs from the opened image.', regions: [] };
      const reason = selfCheck(image, d);
      return {
        state: reason ? 'stale' : 'ok',
        reason: reason ?? (d.confidence === 'identified' ? 'The verified calibration checksums match.' : 'Self-checked, unverified calibration.'),
        regions: checksumRegions(),
      };
    },
    fix(image, opened, original?) {
      const d = currentDetection(image, opened);
      if (!d) throw new Error('Cannot correct checksums for a different Toyota calibration or size.');
      if (d.confidence !== 'identified') {
        if (!original) throw new Error('An unlisted calibration needs its unedited original to confirm the checksum rule.');
        if (!currentDetection(original, d)) throw new Error('The checksum reference must have the same calibration and size.');
        if (imageView(image).getUint16(AUX, true) !== imageView(original).getUint16(AUX, true)) {
          throw new Error('The edit changes the uncharacterized field at 0x3082.');
        }
        const reason = selfCheck(original, d);
        if (reason) throw new Error('The opened image does not confirm its checksum rule. ' + reason);
      }
      const { balance, adler } = calculate(image, d.shape === 'engine');
      const output = new Uint8Array(image);
      const view = imageView(output);
      view.setUint16(BALANCE, balance, true);
      view.setUint32(ADLER, adler, true);
      return output;
    },
  },
} satisfies Platform;
