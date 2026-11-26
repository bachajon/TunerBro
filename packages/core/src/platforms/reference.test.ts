// SPDX-License-Identifier: GPL-3.0-or-later
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hostCheckout, withHost, type HostKind } from '../../../../fixtures/checksum/host';
import { detectPlatform, finalizeImage, yamaha } from './index';

const root = process.env.TUNERBRO_IMAGES;
async function referenceImages(directory: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await referenceImages(path));
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.bin')) files.push(path);
  }
  return files;
}

describe.skipIf(!root)('local reference checksums', () => {
  it('recognizes both originals and reproduces them byte for byte', async () => {
    const found = new Set<string>();
    for (const path of await referenceImages(root!)) {
      const bytes = await readFile(path);
      const { platform, detection } = detectPlatform(bytes)!;
      expect(detection.confidence).toBe('identified');
      expect(platform.checksum!.verify(bytes, detection).state).toBe('ok');
      expect(Buffer.compare(platform.checksum!.fix(bytes, detection, bytes), bytes)).toBe(0);

      const edited = new Uint8Array(bytes);
      edited[0x40001] ^= 0x3f;
      expect(platform.checksum!.verify(edited, detection).state).toBe('stale');
      const output = platform.checksum!.fix(edited, detection, bytes);
      const status = platform.checksum!.verify(output, detection);
      expect(status.state).toBe('ok');
      const expected = edited.slice();
      for (const { offset, length } of status.regions) {
        expected.set(output.subarray(offset, offset + length), offset);
      }
      expect(Buffer.compare(output, expected)).toBe(0);
      found.add(platform.id);
      if (platform.id === yamaha.id) {
        expect(detection.shape).toBe('plain');
        const full = new Uint8Array(0x200000);
        full.set(edited, 0x10000);
        const fullShape = yamaha.detect(full)!;
        expect(fullShape.calibrationId).toBe(detection.calibrationId);
        const fixed = yamaha.checksum.fix(full, fullShape);
        expect(Buffer.compare(fixed.subarray(0x10000), output)).toBe(0);
      }
    }
    expect([...found].sort()).toEqual(['toyota-denso-gen2', 'yamaha-rh850']);
  });

  for (const kind of ['toyota', 'yamaha'] as const satisfies readonly HostKind[]) {
    it.skipIf(!hostCheckout(kind))('agrees with the ' + kind + ' CLI Tune endpoint on edited reference bytes', async () => {
      const files = await referenceImages(root!);
      let checked = 0;
      await withHost(kind, async post => {
        for (const path of files) {
          const bytes = await readFile(path);
          const { platform, detection } = detectPlatform(bytes)!;
          if ((platform.id === yamaha.id) !== (kind === 'yamaha')) continue;
          const edited = new Uint8Array(bytes);
          edited[0x40001] ^= 0x3f;
          const fixed = finalizeImage(edited, { platform, detection }, bytes);
          const full = new Uint8Array(edited.length + detection.flashBase);
          full.set(edited, detection.flashBase);
          const response = await post('/api/tune/finalize', full);
          const expected = new Uint8Array(await response.arrayBuffer()).subarray(detection.flashBase);
          expect(Buffer.compare(fixed, expected)).toBe(0);
          checked++;
        }
      });
      expect(checked).toBeGreaterThan(0);
    }, 120_000);
  }
});
