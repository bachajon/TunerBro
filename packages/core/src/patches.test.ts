// SPDX-License-Identifier: GPL-3.0-or-later
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DefinitionPack, MapItem } from './model';
import { applyPatch, describePatch, patchState, resolveTablePatch, yamahaPatches, type PatchImage, type TablePatchDefinition } from './patches';
import { yamaha } from './platforms';
import { EditSession } from './session';
import { builtinFor, loadBuiltin } from './registry';
import { families, familyPairs, copyFamily } from './families';
import { cellOffset } from './values';
import { parseXdf } from './xdf';

const toHex = (hex: string) => Buffer.from(hex, 'hex');
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
function syntheticYamaha(delta: number) {
  const bytes = new Uint8Array(0x1f0000 + delta).fill(0x5a);
  bytes.set(toHex('1289c04042524c44'), 0x1efd08 + delta);
  const view = new DataView(bytes.buffer);
  view.setUint32(0x1efef0 + delta, 0x10000, true);
  view.setUint32(0x1efef4 + delta, 0x1ffef7, true);
  for (const p of yamahaPatches) for (const region of p.regions) bytes.set(toHex(region.stock), delta + region.offset);
  return bytes;
}
describe('Yamaha byte patches', () => {
  it('ships exactly the two drivability patches, each with distinct reversible spans', () => {
    expect(yamahaPatches.map(p => p.id)).toEqual(['decel-fuel-cut', 'top-speed-limiter']);
    for (const spec of yamahaPatches) for (const region of spec.regions) {
      expect(region.stock).toMatch(/^(?:[0-9a-f]{2})+$/i);
      expect(region.applied).toMatch(/^(?:[0-9a-f]{2})+$/i);
      expect(region.applied.length).toBe(region.stock.length);
      expect(region.applied).not.toBe(region.stock);
    }
  });
  for (const delta of [0, 0x10000]) {
    it('detects, applies and reverses every drivability patch at delta ' + delta, () => {
      const original = syntheticYamaha(delta);
      for (const patch of yamahaPatches) {
        const s = new EditSession(original);
        expect(patchState(s.bytes, patch, delta)).toBe('stock');
        expect(applyPatch(s, patch, true, delta)).toBe(true);
        expect(applyPatch(s, patch, true, delta)).toBe(false);
        expect(patchState(s.bytes, patch, delta)).toBe('applied');
        const expected = original.slice();
        for (const r of patch.regions) expected.set(toHex(r.applied), delta + r.offset);
        expect(Buffer.compare(s.bytes, expected)).toBe(0);
        applyPatch(s, patch, false, delta);
        expect(Buffer.compare(s.bytes, original)).toBe(0);
        expect(patchState(s.bytes, patch, delta)).toBe('stock');
        s.undo();
        expect(Buffer.compare(s.bytes, expected)).toBe(0);
        s.undo();
        expect(s.canUndo).toBe(false);
      }
    });
  }
  it('refuses an unknown calibration, wrong offset, or custom region without modifying any other region', () => {
    const s = new EditSession(syntheticYamaha(0x10000));
    const spec = yamahaPatches[0];
    expect(describePatch(s.bytes, spec, 0).reason).toMatch(/address mapping/);
    s.bytes[0x10000 + spec.regions[1].offset] ^= 1;
    const before = sha(s.bytes);
    expect(() => applyPatch(s, spec, true, 0x10000)).toThrow(/incompatible values/);
    expect(() => applyPatch(s, spec, false, 0x10000)).toThrow(/incompatible values/);
    expect(sha(s.bytes)).toBe(before);
    expect(s.canUndo).toBe(false);
    s.bytes[0x1ffd08] ^= 1;
    expect(patchState(s.bytes, spec, 0x10000)).toBe('incompatible');
  });
  it('refuses malformed or out-of-range definitions', () => {
    const session = new EditSession(new Uint8Array(8));
    for (const regions of [[], [{ offset: -1, stock: '00', applied: 'ff' }],
      [{ offset: 8, stock: '00', applied: 'ff' }], [{ offset: 0, stock: '0z', applied: 'ff' }],
      [{ offset: 0, stock: '00', applied: 'ffff' }]]) {
      const spec = { name: 'Test', id: 'test', note: '', regions };
      expect(patchState(session.bytes, spec)).toBe('incompatible');
      expect(() => applyPatch(session, spec, true)).toThrow();
    }
    expect(session.dirty).toBe(false);
  });
});

// Each named curve owns two disjoint runs. Their offsets differ by build.
// The single word separating X and data deliberately belongs to neither side.
const titles = ['Synthetic pedal / 1', 'Synthetic pedal / 2', 'Synthetic pedal / 3'];
const baseId = '89663-04B31-';
const donorId = '89663-04C21-';
const stockId = '89663-04B33-';
function syntheticTables(calibration: string, displacement: number): PatchImage {
  const bytes = new Uint8Array(0x200000);
  const view = new DataView(bytes.buffer);
  bytes.set(Buffer.from(calibration.padEnd(17)), 0x100c);
  const pack: DefinitionPack = { version: 1, name: 'Synthetic ' + calibration, regionSize: bytes.length, items: [] };
  titles.forEach((title, i) => {
    const at = 0x5000 + displacement + 32 * i;
    view.setUint16(at, 3, true);
    for (let j = 0; j < 3; j++) {
      view.setUint16(at + 4 + 2*j, 100 * (j + 1), true);
      view.setUint16(at + 12 + 2*j, 500 + 400 * i + j, true);
    }
    const m: MapItem = {
      name: title, id: 'curve' + i, kind: 'table', origin: 'builtin', address: at + 12,
      x: { bits: 16, count: 3, stride: 2, offset: at + 4 },
      y: { bits: 16, count: 1, stride: 0, offset: 0, labels: [0] },
      data: { bits: 16, offset: at + 12, rowStride: 6, colStride: 2 },
    };
    pack.items.push(m);
  });
  return { bytes, pack };
}
function tableBytes(image: PatchImage, i: number) {
  const m = image.pack.items[i];
  return Uint8Array.of(...image.bytes.subarray(m.x.offset, m.x.offset + 6), ...image.bytes.subarray(m.data.offset, m.data.offset + 6));
}
function fixture() {
  const opened = syntheticTables(baseId, 0);
  const donor = syntheticTables(donorId, 0x100);
  const stock = syntheticTables(stockId, 0x200);
  // Change both disjoint ranges in two tables. The third table is unchanged.
  for (const m of donor.pack.items.slice(0, 2)) {
    donor.bytes[m.x.offset] ^= 0x42;
    donor.bytes[m.data.offset + 2] ^= 0x48;
    donor.bytes[m.x.offset + 6] = 0xea;
  }
  const definition: TablePatchDefinition = {
    name: 'Synthetic drivability update', id: 'synthetic', note: '', builds: [baseId],
    titles, appliedCalibration: donorId, stock: { calibration: stockId },
  };
  return { definition, opened, donor, stock };
}

describe('named-table package sources', () => {
  for (const side of ['hashes', 'package']) {
    it('verifies a ' + side + ' baseline, completes a partial update, and restores the opened bytes', async () => {
      const { definition, opened, donor, stock } = fixture();
      if (side === 'hashes') definition.stock = { hashes: Object.fromEntries(titles.map((t,i) => [t, sha(tableBytes(opened, i))])) };
      const patch = await resolveTablePatch(definition, opened, donor, stock);
      expect(patch.regions).toHaveLength(6);
      const session = new EditSession(opened.bytes);
      expect(patchState(session.bytes, patch)).toBe('stock');
      const writes = patch.regions.filter(r => r.table === titles[0]).map(r => ({ offset: r.offset, bytes: toHex(r.applied) }));
      session.commit('Existing partial update', writes);
      expect(patchState(session.bytes, patch)).toBe('partial');
      const before = sha(session.bytes);
      expect(applyPatch(session, patch, true)).toBe(true);
      expect(patchState(session.bytes, patch)).toBe('applied');
      expect(applyPatch(session, patch, true)).toBe(false);
      const expected = opened.bytes.slice();
      for (const r of patch.regions) expected.set(toHex(r.applied), r.offset);
      expect(Buffer.compare(expected, session.bytes)).toBe(0);
      expect(session.bytes[opened.pack.items[0].x.offset + 6]).toBe(0);
      session.undo();
      expect(sha(session.bytes)).toBe(before);
      session.redo();
      applyPatch(session, patch, false);
      expect(Buffer.compare(session.bytes, opened.bytes)).toBe(0);
    });
  }
  it('requires each entire table to equal stock or applied, including the stored axis', async () => {
    const { definition, opened, donor, stock } = fixture();
    const patch = await resolveTablePatch(definition, opened, donor, stock);
    const session = new EditSession(opened.bytes);
    session.commit('Mix sides', [{ offset: patch.regions[0].offset, bytes: toHex(patch.regions[0].applied) }]);
    const before = sha(session.bytes);
    expect(describePatch(session.bytes, patch).reason).toContain(titles[0]);
    expect(() => applyPatch(session, patch, true)).toThrow(/incompatible/);
    expect(() => applyPatch(session, patch, false)).toThrow(/incompatible/);
    expect(sha(session.bytes)).toBe(before);
    session.undo();
    expect(session.canUndo).toBe(false);
  });
  it('preserves an image opened applied, including SHA-only tables with an unknown stock preimage', async () => {
    const { definition, opened, donor } = fixture();
    definition.stock = { hashes: Object.fromEntries(titles.map((title, i) => [title, sha(tableBytes(opened,i))])) };
    const first = await resolveTablePatch(definition, opened, donor);
    const staging = new EditSession(opened.bytes);
    applyPatch(staging, first, true);
    const applied = new EditSession(staging.bytes);
    const prepared = await resolveTablePatch(definition, { ...opened, bytes: applied.original }, donor);
    expect(patchState(applied.bytes, prepared)).toBe('applied');
    expect(applyPatch(applied, prepared, false)).toBe(false);
    expect(applied.canUndo).toBe(false);
    applied.bytes[opened.pack.items[0].x.offset] ^= 1;
    await expect(resolveTablePatch(definition, { ...opened, bytes: applied.bytes }, donor)).rejects.toThrow(/SHA-256/);
  });
  it('refuses missing or wrong packages, other builds, ambiguous titles, displaced headers and layout changes', async () => {
    const { definition, opened, donor, stock } = fixture();
    await expect(resolveTablePatch(definition, opened)).rejects.toThrow(/unavailable/);
    await expect(resolveTablePatch(definition, opened, donor)).rejects.toThrow(/stock.*unavailable/);
    await expect(resolveTablePatch(definition, stock, donor, stock)).rejects.toThrow(/requires/);
    await expect(resolveTablePatch(definition, opened, stock, stock)).rejects.toThrow(/must contain/);
    await expect(resolveTablePatch(definition, opened, donor, donor)).rejects.toThrow(/must contain/);
    const missing = { ...definition, titles: ['Unknown'] };
    await expect(resolveTablePatch(missing, opened, donor, stock)).rejects.toThrow(/0 items/);
    const duplicate = { bytes: opened.bytes, pack: { ...opened.pack, items: [...opened.pack.items, opened.pack.items[0]] } };
    await expect(resolveTablePatch(definition, duplicate, donor, stock)).rejects.toThrow(/2 items/);
    donor.pack.items[0].data.colStride = 4;
    await expect(resolveTablePatch(definition, opened, donor, stock)).rejects.toThrow(/different stored layouts/);
    opened.bytes[opened.pack.items[0].x.offset - 4] = 9;
    await expect(resolveTablePatch(definition, opened, donor, stock)).rejects.toThrow(/headers differ/);
  });
});


// Exercise the same table memberships and moved source layouts as the Go
// toggles suite, with made-up values for every target and source byte.
async function generatedBuiltin(calibration: string): Promise<PatchImage> {
  const entry = builtinFor(calibration)!;
  const pack = parseXdf(await readFile(new URL('../packs/' + entry.file, import.meta.url)));
  const bytes = new Uint8Array(pack.regionSize!);
  bytes.set(Buffer.from(calibration.padEnd(17)), 0x100c);
  const view = new DataView(bytes.buffer);
  for (const m of pack.items) {
    if (m.x.labels || m.x.bits !== 16) continue;
    view.setUint16(m.x.offset - 4, m.x.count, !m.x.big);
    if (!m.y.labels) view.setUint16(m.x.offset - 2, m.y.count, !m.x.big);
  }
  return { bytes, pack };
}

function ownedBytes(m: MapItem) {
  const owned = new Set<number>();
  function add(at: number, size: number) { for (let j = 0; j < size; j++) owned.add(at + j); }
  for (const a of [m.x, m.y, m.z]) {
    if (a && !a.labels) for (let i = 0; i < a.count; i++) add(a.offset + i*a.stride, a.bits / 8);
  }
  for (let k = 0; k < (m.z?.count ?? 1); k++) for (let r = 0; r < m.y.count; r++) {
    for (let c = 0; c < m.x.count; c++) add(cellOffset(m, r, c, k), m.data.bits / 8);
  }
  return [...owned].sort((a,b) => a-b);
}

it('resolves the two Toyota update sets on their actual built-in XDFs using synthetic bytes', async () => {
  const tsb = [
    ...['1st','2nd','3rd','4th','5th','6th'].map(gear => 'Pedal response B normal: ' + gear),
    ...['0 normal D','2 cold/degraded','8 [dormant]','9 hot ATF'].map(bank => 'Bank ' + bank + ': 5-6 upshift'),
    ...['default thresholds','code-4 thresholds','bank-2 thresholds','code-4 gate'].map(kind => 'Coast limit ' + kind + ': 5-6 boundary'),
    'Coast upshift floor (codes 2-5): 5-6', 'Coast upshift floor codes 0-1 [dormant]: 5-6',
  ];
  const power = ['1-2 upshift','2-3 upshift','3-4 upshift','4-5 upshift','5-6 upshift',
    '2-1 downshift','3-2 downshift','4-3 downshift','5-4 downshift','6-5 downshift'].map(line => 'Bank 1 ECT PWR: ' + line);
  for (const [names, useHashes] of [[tsb,true], [power,false]] as const) {
    const opened = await generatedBuiltin(baseId);
    const donor = await generatedBuiltin(useHashes ? stockId : donorId);
    const stock = await generatedBuiltin(stockId);
    const hashes: Record<string,string> = {};
    let changes = 0;
    for (const [i, title] of names.entries()) {
      const targetBytes = ownedBytes(opened.pack.items.find(m => m.name === title)!);
      const donorBytes = ownedBytes(donor.pack.items.find(m => m.name === title)!);
      const stockBytes = ownedBytes(stock.pack.items.find(m => m.name === title)!);
      const changed = useHashes || [2,3,7,8,9].includes(i);
      if (changed) changes++;
      targetBytes.forEach((at, j) => {
        const value = (23 * i + j + 19) & 255;
        opened.bytes[at] = value;
        stock.bytes[stockBytes[j]] = value;
        donor.bytes[donorBytes[j]] = changed ? value ^ 170 : value;
      });
      hashes[title] = sha(Uint8Array.from(targetBytes.map(at => opened.bytes[at])));
    }
    expect(changes).toBe(useHashes ? 16 : 5);
    const prepared = await resolveTablePatch({
      id: 'fixture', name: 'Synthetic update', note: '', builds: [baseId], titles: names,
      appliedCalibration: useHashes ? stockId : donorId, stock: useHashes ? { hashes } : { calibration: stockId },
    }, opened, donor, stock);
    const session = new EditSession(opened.bytes);
    expect(patchState(session.bytes, prepared)).toBe('stock');
    applyPatch(session, prepared, true);
    expect(patchState(session.bytes, prepared)).toBe('applied');
    const allowed = new Set<number>();
    for (const title of names) {
      const target = ownedBytes(opened.pack.items.find(m => m.name === title)!);
      const src = ownedBytes(donor.pack.items.find(m => m.name === title)!);
      expect(target.map(at => session.bytes[at])).toEqual(src.map(at => donor.bytes[at]));
      target.forEach(at => allowed.add(at));
    }
    expect([...session.changed].every(at => allowed.has(at))).toBe(true);
    applyPatch(session, prepared, false);
    expect(Buffer.compare(session.bytes, opened.bytes)).toBe(0);
  }
});

const root = process.env.TUNERBRO_IMAGES;
describe.skipIf(!root)('local Ténéré family copy', () => {
  it('copies Mode 3 to Mode 1 for all seven gears in a single undo, in both image shapes', async () => {
    const names = await readdir(root!, { recursive: true });
    let plain: Uint8Array | undefined;
    for (const file of names.filter(name => name.toLowerCase().endsWith('.bin'))) {
      const candidate = await readFile(join(root!, file));
      if (yamaha.detect(candidate)?.shape === 'plain') plain = candidate;
    }
    if (!plain) throw new Error('Missing the local Yamaha application image');
    const full = new Uint8Array(0x200000);
    full.set(plain, 0x10000);
    for (const image of [plain, full]) {
      const detection = yamaha.detect(image)!;
      const entry = builtinFor(detection.calibrationId)!;
      const pack = await loadBuiltin(entry, file => readFile(new URL('../packs/' + file, import.meta.url)), image);
      const family = families(pack.items).find(f => f.name === 'Electronic throttle valve')!;
      expect(family.members).toHaveLength(28);
      const pairs = familyPairs(family, family.dims.indexOf('Mode'), 'Mode 3', 'Mode 1');
      expect(pairs).toHaveLength(7);
      const session = new EditSession(image);
      const expected = new Uint8Array(image);
      const delta = detection.definitionOffset;
      for (const [i, {from, to}] of pairs.entries()) {
        expect(from.name).toBe('ETV / Mode 3 / Gear ' + i);
        expect(to.name).toBe('ETV / Mode 1 / Gear ' + i);
        const mode4 = family.members.find(m => m.item.name === 'ETV / Mode 4 / Gear ' + i)!.item;
        for (let r = 0; r < 30; r++) for (let c = 0; c < 30; c++) {
          const source = cellOffset(from, r, c, 0, delta);
          const fourth = cellOffset(mode4, r, c, 0, delta);
          if (image[source] !== image[fourth] || image[source + 1] !== image[fourth + 1]) throw new Error('Reference modes 3 and 4 differ.');
          expected.set(image.subarray(source, source + 2), cellOffset(to, r, c, 0, delta));
        }
      }
      expect(copyFamily(session, pairs, delta)).toBe(true);
      // Compares all bytes, including the complete Mode 2–4 tables, axes and boot prefix.
      expect(Buffer.compare(session.bytes, expected)).toBe(0);
      expect(session.undo()).toBe('Copy across family');
      expect(session.canUndo).toBe(false);
      expect(Buffer.compare(session.bytes, image)).toBe(0);
      session.redo();
      expect(Buffer.compare(session.bytes, expected)).toBe(0);
    }
  });
});
