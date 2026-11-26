// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import vectors from '../../../../fixtures/checksum/vectors.json';
import { detectPlatform, finalizeImage, toyota, yamaha, type Detection } from './index';

interface Patch { offset: number; hex: string }
interface Vector {
  name: string; size: number; multiplier: number; patches: Patch[];
  resultFields: Patch[]; sha256Input: string; sha256Output: string;
  referenceField?: Patch; edits?: Patch[]; sha256Original?: string;
}
const goldens: Vector[] = vectors;
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function patch(image: Uint8Array, field: Patch) {
  image.set(Buffer.from(field.hex, 'hex'), field.offset);
}

function materialize(vector: Vector) {
  const image = new Uint8Array(vector.size);
  for (let i = 0; i < image.length; i++) image[i] = i * vector.multiplier;
  for (const field of vector.patches) patch(image, field);
  let original: Uint8Array | undefined;
  if (vector.referenceField) {
    patch(image, vector.referenceField);
    original = image.slice();
    expect(hash(original)).toBe(vector.sha256Original);
    for (const field of vector.edits ?? []) patch(image, field);
  }
  return { image, original };
}

describe('Go CLI checksum vectors', () => {
  for (const vector of goldens) {
    it(vector.name + ' matches the entire CLI output and fixes only its fields', () => {
      const { image, original } = materialize(vector);
      expect(hash(image)).toBe(vector.sha256Input);
      const { platform, detection } = detectPlatform(image)!;
      const plugin = platform.checksum!;
      expect(plugin.verify(image, detection).state).toBe('stale');
      const fixed = plugin.fix(image, detection, original);
      const expected = image.slice();
      for (const field of vector.resultFields) patch(expected, field);
      expect(Buffer.compare(fixed, expected)).toBe(0);
      expect(hash(fixed)).toBe(vector.sha256Output);
      expect(hash(image)).toBe(vector.sha256Input);
      expect(plugin.verify(fixed, detection).state).toBe('ok');
      expect(Buffer.compare(plugin.fix(fixed, detection, original), fixed)).toBe(0);
      if (vector.name === 'yamaha-plain') {
        expect(detection).toMatchObject({ flashBase: 0x10000, definitionOffset: 0, shape: 'plain' });
      }
      if (vector.name === 'yamaha-full') {
        expect(detection).toMatchObject({ flashBase: 0, definitionOffset: 0x10000, shape: 'full' });
      }
    });
  }
});

describe('platform detection', () => {
  it('requires a matching Toyota module and size or a geometrically valid Yamaha footer', () => {
    for (const length of [0, 16, 0x140000, 0x180000, 0x1f0000, 0x200000, 0x201000]) {
      expect(detectPlatform(new Uint8Array(length))).toBeNull();
    }
    const image = new Uint8Array(0x140000);
    image.set(Buffer.from('89663-04B82-'.padEnd(17)), 0x100c);
    expect(detectPlatform(image)).toBeNull();
  });

  it('recognizes each listed Toyota profile at its verified geometry', () => {
    const calibrations = [
      ...['04A61', '04A71', '04A72', '04B31', '04B33', '04B42', '04B81',
        '04B82', '04B83', '04B91', '04C21'].map(id => ['89663-' + id + '-', 0x200000] as const),
      ...['04B04', '04B14'].map(id => ['89663-' + id + '-', 0x180000] as const),
      ...['04014-', '04041-', '04070-A', '04072-', '04101-'].map(id => ['89665-' + id, 0x140000] as const),
    ];
    for (const [id, size] of calibrations) {
      const image = new Uint8Array(size);
      image.set(Buffer.from(id.padEnd(17)), 0x100c);
      expect(toyota.detect(image)).toMatchObject({ calibrationId: id, confidence: 'identified', imageSize: size });
    }
  });

  it('does not assign an unrecognized Yamaha its sibling model definition', () => {
    const { image } = materialize(goldens.find(v => v.name === 'yamaha-plain')!);
    const identified = yamaha.detect(image)!;
    image[0x1efd08] ^= 1;
    expect(yamaha.detect(image)).toMatchObject({ calibrationId: '', confidence: 'structural' });
    expect(yamaha.checksum.verify(image, identified).state).toBe('unknown');
    expect(() => yamaha.checksum.fix(image, identified)).toThrow(/identity/);
    image[0x1efef0] ^= 1;
    expect(yamaha.detect(image)).toBeNull();
  });

  it('respects a typed-array view into a larger backing buffer', () => {
    for (const name of ['toyota-engine-1_5m', 'yamaha-plain']) {
      const vector = goldens.find(v => v.name === name)!;
      const { image } = materialize(vector);
      const memory = new Uint8Array(image.length + 8).fill(0xa5);
      memory.set(image, 5);
      const view = memory.subarray(5, 5 + image.length);
      const result = detectPlatform(view)!;
      expect(hash(result.platform.checksum!.fix(view, result.detection))).toBe(vector.sha256Output);
    }
  });
});

describe('Toyota reference refusals', () => {
  const unknownEngine = goldens.find(v => v.name === 'toyota-unlisted-engine')!;
  it('requires matching size, ID and a valid original for unlisted calibrations', () => {
    const { image, original } = materialize(unknownEngine);
    const d = toyota.detect(image)!;
    expect(d.confidence).toBe('structural');
    expect(() => toyota.checksum.fix(image, d)).toThrow(/unedited original/);
    expect(() => toyota.checksum.fix(image, d, image)).toThrow(/Adler-32/);
    expect(() => toyota.checksum.fix(image, d, original!.slice(0, 0x180000))).toThrow(/same calibration and size/);
    const otherCalibration = original!.slice();
    otherCalibration[0x1013] ^= 1;
    expect(() => toyota.checksum.fix(image, d, otherCalibration)).toThrow(/same calibration and size/);
    image[0x3082] = 1;
    expect(() => toyota.checksum.fix(image, d, original)).toThrow(/0x3082/);
  });

  it('checks the auxiliary field as well as both stored sums on an unlisted image', () => {
    const { original } = materialize(unknownEngine);
    const d = toyota.detect(original!)!;
    original![0x3082] = 1;
    // This field is excluded from Adler and contributes to the word sum.
    const view = new DataView(original!.buffer);
    view.setUint16(0x3080, view.getUint16(0x3080, true) - 1, true);
    expect(toyota.checksum.verify(original!, d).reason).toMatch(/uncharacterized/);
    expect(() => toyota.checksum.fix(original!, d, original)).toThrow(/uncharacterized/);
    const { original: tcm } = materialize(goldens.find(v => v.name === 'toyota-unlisted-gearbox')!);
    tcm![0x3080] = 1;
    expect(toyota.checksum.verify(tcm!, toyota.detect(tcm!)!).reason).toMatch(/uncharacterized/);
    const { original: badBalance } = materialize(unknownEngine);
    badBalance![0x3080] ^= 1;
    expect(toyota.checksum.verify(badBalance!, d).reason).toMatch(/word sum/);
  });

  it('rechecks identity and geometry even if given an inconsistent detection', () => {
    const { image } = materialize(unknownEngine);
    const d: Detection = { ...toyota.detect(image)!, platformId: 'other' };
    expect(toyota.checksum.verify(image, d).state).toBe('unknown');
    expect(() => toyota.checksum.fix(image, d)).toThrow(/different Toyota/);
    const other = image.subarray(0, 8);
    expect(() => toyota.checksum.fix(other, toyota.detect(image)!)).toThrow(/different Toyota/);
  });
});

describe('offline flash export', () => {
  it('requires the same Toyota metadata mirror as the host Tune endpoint', () => {
    const { image } = materialize(goldens[0]!);
    const match = detectPlatform(image)!;
    expect(() => finalizeImage(image, match)).toThrow(/final 36 bytes/);
    image.set(image.subarray(0x1000, 0x1024), image.length - 36);
    expect(toyota.checksum.verify(finalizeImage(image, match), match.detection).state).toBe('ok');
  });
  it('requires a well-formed module ID on finalized exports', () => {
    const { image } = materialize(goldens[0]!);
    image[0x1013] = 0x2f;
    const match = detectPlatform(image)!;
    expect(() => toyota.validateForSave(image, match.detection)).toThrow(/module ID/);
  });
});
