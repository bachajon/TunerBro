// SPDX-License-Identifier: AGPL-3.0-or-later
// Test scenarios ported from YotaFlash internal/tune/{scan,tune}_test.go.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hostCheckout, withHost } from '../../../fixtures/host';
import { profileFor, scan } from './scanner';
import { toyota } from './platforms';
import type { Axis, Format, MapItem } from './model';

const points = (n: number, step: number) => Array.from({ length: n }, (_, i) => (i + 1) * step);
const blank = (size = 0x6000) => new Uint8Array(size);
function put(image: Uint8Array, start: number, words: number[]) {
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
  for (const [index, word] of words.entries()) view.setInt16(start + 2 * index, word, true);
  return start + 2 * words.length;
}

function map2D(image: Uint8Array, at: number, shift: number, x: number[], y: number[],
  value: (row: number, col: number) => number = (r, c) => 1000 + 10 * r + c) {
  const words = [x.length, y.length, shift, ...x];
  y.forEach((key, row) => words.push(key, ...x.map((_, col) => value(row, col))));
  return put(image, at, words);
}

function map3D(image: Uint8Array, at: number, shift: number, x: number[], y: number[], z: number[],
  value: (plane: number, row: number, col: number) => number) {
  const words = [x.length, y.length, z.length, shift, ...x, ...y, ...z];
  z.forEach((_, k) => y.forEach((_, r) => x.forEach((_, c) => words.push(value(k, r, c)))));
  return put(image, at, words);
}

function cell(image: Uint8Array, m: MapItem, p: number, r: number, c: number) {
  const offset = m.data.offset + p * (m.data.planeStride ?? 0) + r * m.data.rowStride + c * m.data.colStride;
  return new DataView(image.buffer, image.byteOffset, image.byteLength).getInt16(offset, true);
}

describe('Denso map headers', () => {
  it('reads 2D and 3D shifts, strides, signed rows and raw cell values', () => {
    const image = blank();
    const a = map2D(image, 0x4000, 3, [0, 500, 1000, 1500, 2000, 3000, 4000, 6000],
      [-400, -200, 0, 200, 400, 800], (r, c) => 8 * (1000 + 100 * r + 10 * c));
    const b = map3D(image, 0x5000, 2, [10, 20, 40, 80, 160], [1, 2, 4, 8], [0, 50, 100],
      (k, r, c) => 4 * (1000 + 100 * k + 10 * r + c));
    const maps = scan(image);
    expect(maps).toHaveLength(2);
    expect(maps[0]).toMatchObject({
      id: 'm004000', name: 'Map 0x004000 · 8×6 · output = cell >> 3', shift: 3, end: a,
      x: { offset: 0x4006 }, y: { offset: 0x4016, stride: 18 }, data: { offset: 0x4018, rowStride: 18, scale: 1 },
    });
    expect(cell(image, maps[0], 0, 5, 7)).toBe(8 * 1570);
    expect(maps[1]).toMatchObject({ name: 'Map 0x005000 · 5×4×3 · output = cell >> 2', end: b, z: { count: 3 } });
    expect(cell(image, maps[1], 2, 3, 4)).toBe(4 * 1234);
  });

  it('recognizes 12 and 25 planes, retaining the final cell', () => {
    const image = blank(0x8000);
    for (const [i, n] of [12, 25].entries()) {
      map3D(image, 0x4000 + i * 0x1000, 0, [0, 100, 200, 300, 400, 500], points(5, 10), points(n, 640),
        (k, r, c) => 1000 + 10 * k + 100 * r + c);
    }
    const maps = scan(image);
    expect(maps.map(m => m.z?.count)).toEqual([12, 25]);
    maps.forEach(m => {
      const n = m.z!.count;
      expect(m.z!.offset).toBe(m.address + 8 + 2 * 11);
      expect(m.data.planeStride).toBe(60);
      expect(cell(image, m, n - 1, 4, 5)).toBe(1405 + 10 * (n - 1));
    });
  });

  it('rejects index runs, broken axes, invalid dimensions, standalone thin tables, and partial records', () => {
    const invalid = [
      [3, 4, 0, 5, 6, 7, 8, 1, 2, 3, 9, 1, 2, 3, 10, 1, 2, 3, 11, 1, 2, 3],
      [3, 3, 0, 30, 20, 10, 1, 5, 5, 5, 2, 5, 5, 5, 3, 5, 5, 5],
      [3, 3, 0, 10, 20, 30, 7, 5, 5, 5, 7, 5, 5, 5, 8, 5, 5, 5],
      [3, 1, 0, 10, 20, 30, 1, 5, 5, 5],
      [3, 2, 2, 9, 10, 20, 30, 1, 2, 5, 6, ...Array(12).fill(1)],
      [3, 2, 2, 0, 10, 20, 30, 1, 2, 6, 5, ...Array(12).fill(1)],
      [3, 2, 26, 0, 10, 20, 30, 1, 2, ...points(26, 100)],
      [4, 4, 16, 10, 20, 30, 40, 1, 5, 5, 5, 5, 2, 5, 5, 5, 5, 3, 5, 5, 5, 5, 4, 5, 5, 5, 5],
      [2, 2, 0, 10, 20, 1, 5, 5, 2, 5, 5],
      [2, 4, 0, 10, 20, 1, 5, 5, 2, 5, 5, 3, 5, 5, 4, 5, 5],
      [4, 2, 0, 10, 20, 30, 40, 1, 5, 5, 5, 5, 2, 5, 5, 5, 5],
    ];
    for (const words of invalid) {
      const image = blank(0x4400);
      put(image, 0x4000, words);
      expect(scan(image)).toEqual([]);
    }
    for (const words of [[40, 40, 0, 1, 2, 3], [3, 2, 2, 0, 10, 20, 30]]) {
      const image = blank(0x4010);
      put(image, 0x4000, words);
      expect(scan(image)).toEqual([]);
    }
    expect(scan(new Uint8Array(3))).toEqual([]);
  });

  it('restricts candidate records to the calibration search window', () => {
    const image = blank(0x90000);
    for (const at of [0x3000, 0x4000, 0x80000]) map2D(image, at, 0, points(3, 10), points(3, 1));
    expect(scan(image).map(m => m.address)).toEqual([0x4000]);
    const padded = blank(image.length + 3);
    padded.set(image, 3);
    expect(scan(padded.subarray(3)).map(m => m.address)).toEqual([0x4000]);
  });
});

describe('overlapping scanner interpretations', () => {
  it('drops a pointer-table decoy that runs into a stronger map', () => {
    const image = blank();
    const view = new DataView(image.buffer);
    for (let i = 0; i < 8; i++) view.setUint32(0x5000 + 4 * i, 0x4b700 + 0x90 * i, true);
    put(image, 0x5020, [2, 0, 152, 168, 183, 1831]);
    const end = map2D(image, 0x502c, 0, [512, 563, 768, 922, 1024, 1280], [0, 256, 512, 768, 1024, 1536, 2048, 3072, 4096],
      (r, c) => 100 * r + c);
    expect(scan(image).map(m => [m.id, m.end])).toEqual([['m00502C', end]]);
  });

  it('prefers an unshifted map on a tie', () => {
    const image = blank();
    new DataView(image.buffer).setUint32(0x4ffc, 0x4b700, true);
    map2D(image, 0x5000, 0, [56, 72, 80, 112], [-16, 16, 80, 128], (r, c) => c === 3 ? 15237 + r : 1000 + 10 * r + c);
    expect(scan(image).map(m => [m.id, m.shift ?? 0])).toEqual([['m005000', 0]]);
  });

  it('ignores a larger shifted candidate starting inside another map’s cells', () => {
    const image = blank();
    const end = map2D(image, 0x5000, 0, points(10, 100), [10, 20, 30], (_r, c) => c + 1);
    expect(scan(image).map(m => [m.id, m.end])).toEqual([['m005000', end]]);
  });

  it('rejects a shifted interpretation when an unsigned interpretation of the same bytes is valid', () => {
    for (const second of [100, 3]) {
      const image = blank();
      const words = [6, 5, 5, second, 200, 400, 800, 1600];
      [2000, 3000, 4000, 5000, 6000].forEach((key, r) => words.push(key, ...points(6, 1).map(c => 999 + 10 * r + c)));
      put(image, 0x4000, words);
      expect(scan(image).map(m => m.shift)).toEqual(second === 100 ? [] : [5]);
    }
  });

  it('drops a shifted header when crossing curves cover the bytes better', () => {
    const image = blank();
    const curve = (at: number, x: number[], y: number[]) => put(image, at, [8, 0, ...x, ...y]);
    curve(0x4000, points(8, 10), [16, 12, 10, 8, 7, 6, 6, 5]);
    curve(0x4024, points(8, 100), [1, 2, 3, 4, 1000, 5, 6, 7]);
    curve(0x4048, [1050, 1100, 1200, 1300, 1400, 1500, 1600, 1700], [2000, 2100, 2200, 2300, 2400, 2500, 2600, 3000]);
    curve(0x406c, points(8, 50), points(8, 1));
    expect(scan(image)).toEqual([]);
  });

  it('keeps adjacent thin tables and standalone tall tables', () => {
    const image = blank();
    const value = (r: number, c: number) => 4096 * (r + c + 1);
    const end = map2D(image, 0x4000, 0, [0, 1000], [-50, 200], value);
    map2D(image, end + 2, 0, [100, 900], [-50, 200], value);
    map2D(image, 0x4400, 0, [0, 8192], points(10, 256), value);
    map2D(image, 0x4800, 0, [0, 1000], [-50, 200], value);
    expect(scan(image).map(m => m.address)).toEqual([0x4000, 0x4018, 0x4400]);
    put(image, end, [1]);
    expect(scan(image).map(m => m.address)).toEqual([0x4400]);
  });
});

describe('Toyota model profiles', () => {
  it('matches engine family identity in either formatted or compact form', () => {
    expect(profileFor('89663-04B82-')).toMatchObject({ id: 'toyota-tacoma-2gr-fks' });
    expect(profileFor('8966304C2100')).toEqual(profileFor('89663-04B82-'));
    for (const other of ['', 'junk', '89663-0E123-', '89665-04072-']) expect(profileFor(other)).toBeNull();
  });

  it('rejects a shifted record too narrow for the production naming profile', () => {
    const image = blank();
    map2D(image, 0x4000, 3, [-48, -32, -16, 0, 8, 16, 32, 48, 64, 96, 128], [0, 1180, 2359],
      (r, c) => 8 * (1000 + 100 * r + 10 * c));
    const maps = scan(image, '89663-04B82-');
    // The one shipping naming profile has three rows. Both host scanners require
    // at least four rows and columns for a shifted record.
    expect(maps).toEqual([]);
  });

  it('names repeat matches in address order and retains scales and units', () => {
    const image = blank(0x80000);
    image.set(Buffer.from('89663-04B82-'.padEnd(17)), 0x100c);
    const x = [-48, -32, -16, 0, 8, 16, 32, 48, 64, 96, 128];
    const y = [0, 1180, 2359];
    const values = [1920, 1408, 1024, 704, 512, 384, 256, 128, 64, 16, 0];
    const end = map2D(image, 0x20002, 0, x, y, (r, c) => values[c] + (r === 2 && values[c] ? 256 : 0));
    map2D(image, 0x20202, 0, points(16, 512), points(12, 384));
    map3D(image, 0x20800, 0, points(8, 256), points(6, 384), [0, 4096],
      (k, r, c) => (1000 + 300 * c + 500 * r) * (5 + k) / 5);
    const first = scan(image);
    expect(first).toHaveLength(3);
    expect(first[0]).toMatchObject({
      id: 'm020002', name: 'After-start enrichment', end, origin: 'profile', category: 'Fuel',
      x: { unit: '°C', scale: 0.625 }, y: { name: 'Row key' }, data: { scale: 100 / 512, unit: '%' },
    });
    expect(first[0].note).toContain('emissions-relevant');
    expect(cell(image, first[0], 0, 2, 0)).toBe(2176);
    expect(first[2].end).toBe(first[2].data.offset + 2 * first[2].data.planeStride!);
    image.copyWithin(0x30002, 0x20002, end);
    expect(scan(image).filter(m => m.origin === 'profile').map(m => m.name)).toEqual(['After-start enrichment 1', 'After-start enrichment 2']);
    expect(scan(image, '89663-0E123-')[0].name).toBe('Map 0x020002 · 11×3');
  });
});

// Normalize optional fields and the host-specific wording about its XDF library.
function layout(m: MapItem) {
  const format = (f: Format) => [f.bits, f.signed ?? false, f.scale ?? 1, f.add ?? 0, f.digits ?? 0, f.unit ?? '', f.name ?? ''];
  const axis = (a: Axis) => [a.offset, a.count, a.stride, format(a)];
  return [m.id, m.kind, m.origin, m.name, m.address, m.end, (m.note ?? '').replace('the coolant curves in the built-in XDFs', 'the coolant curves described by a matching XDF'), m.category ?? '', m.shift ?? 0,
    axis(m.x), axis(m.y), m.z ? axis(m.z) : null, m.data.offset, m.data.colStride, m.data.rowStride,
    m.data.planeStride ?? 0, format(m.data)];
}

const reference = process.env.TUNERBRO_IMAGES;
async function referenceToyota() {
  for (const name of await readdir(reference!, { recursive: true })) {
    if (!name.toLowerCase().endsWith('.bin')) continue;
    const bytes = await readFile(join(reference!, name));
    if (toyota.detect(bytes)) return bytes;
  }
  throw new Error('The reference folder contains no Toyota image.');
}
describe.skipIf(!reference)('local scanner parity', () => {
  it('agrees with the Go census and finds the three named profile maps', async () => {
    const maps = scan(await referenceToyota());
    expect(maps).toHaveLength(311);
    expect(maps.filter(m => m.origin === 'profile').map(m => m.name))
      .toEqual(['After-start enrichment 1', 'After-start enrichment 2', 'After-start enrichment 3']);
    expect(maps.filter(m => (m.z?.count ?? 0) > 8).map(m => [m.x.count, m.y.count, m.z!.count]).sort())
      .toEqual([[25, 18, 25], [25, 18, 25], [29, 25, 16]]);
    expect(maps.every((m, i) => !m.shift && (i === 0 || maps[i - 1].end! <= m.address))).toBe(true);
  });
  it.skipIf(!hostCheckout('toyota'))('matches every map and axis from the local Go Tune open endpoint', async () => {
    const bytes = await referenceToyota();
    const scannerMaps = scan(bytes);
    await withHost('toyota', async post => {
      const { maps } = await (await post('/api/tune/open', bytes)).json() as { maps: MapItem[] };
      expect(scannerMaps.map(layout)).toEqual(maps.map(layout));
    });
  }, 120_000);
});
