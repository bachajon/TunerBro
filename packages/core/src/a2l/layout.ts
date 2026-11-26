// SPDX-License-Identifier: GPL-3.0-or-later
import type { Axis, Cells, Format } from "../model";
import { dataType, field } from "./fields";
import { number, positiveInteger } from "./reader";
import type { A2lNode } from "./reader";

const dimensions = "XYZ45";
const alignNames: Record<number, string> = { 8: "BYTE", 16: "WORD", 32: "LONG", 64: "INT64" };
interface Slot {
  key: string;
  position: number;
  type: Format;
  order?: string;
}
export interface RecordInput {
  address: number;
  layout: A2lNode;
  common?: A2lNode;
  axes: Axis[];
  big: boolean;
  image?: Uint8Array;
  imageDelta: number;
  addressOffset: number;
}

function slots(layout: A2lNode) {
  const result: Slot[] = [];
  const fixed = new Map<number, number>();
  let staticLayout = false;
  for (let i = 1; i < layout.args.length; ) {
    const key = layout.args[i++];
    if (key.startsWith("ALIGNMENT_")) {
      positiveInteger(layout.args[i++], key);
      continue;
    }
    if (key === "STATIC_RECORD_LAYOUT") {
      staticLayout = true;
      continue;
    }
    if (/^FIX_NO_AXIS_PTS_[XYZ45]$/.test(key)) {
      const dim = dimensions.indexOf(key.slice(-1));
      if (fixed.has(dim)) throw Error("Duplicate record field " + key);
      fixed.set(dim, positiveInteger(layout.args[i++], key));
      continue;
    }
    if (!/^(FNC_VALUES|NO_AXIS_PTS_[XYZ45]|AXIS_PTS_[XYZ45]|RESERVED|IDENTIFICATION)$/.test(key)) {
      throw Error("Unsupported RECORD_LAYOUT field " + key);
    }
    const position = number(layout.args[i++]);
    if (!Number.isSafeInteger(position) || position < 0) throw Error("Invalid layout position");
    let type = layout.args[i++];
    if (key === "RESERVED")
      type = ({ BYTE: "UBYTE", WORD: "UWORD", LONG: "ULONG" } as Record<string, string>)[type] ?? type;
    const slot: Slot = { key, position, type: dataType(type) };
    if (key === "FNC_VALUES" || key.startsWith("AXIS_PTS_")) {
      slot.order = layout.args[i++];
      const addressing = layout.args[i++];
      if (addressing !== "DIRECT") throw Error("Unsupported indirect record address " + addressing);
      if (key.startsWith("AXIS_PTS_") && !["INDEX_INCR","INDEX_DECR"].includes(slot.order)) {
        throw Error("Unsupported axis order " + slot.order);
      }
    }
    if (result.some((s) => s.position === position || (s.key === key && key !== "RESERVED")))
      throw Error("Duplicate record field " + key);
    result.push(slot);
  }
  for (const dim of fixed.keys()) {
    if (result.some(s => s.key === "NO_AXIS_PTS_" + dimensions[dim]))
      throw Error("Fixed and variable axis counts share dimension " + dimensions[dim]);
  }
  return { slots: result.sort((a, b) => a.position - b.position), fixed, staticLayout };
}

function readCount(r: RecordInput, address: number, fmt: Format) {
  if (!r.image) throw Error("Open the image to resolve variable axis counts");
  const view = new DataView(r.image.buffer, r.image.byteOffset, r.image.byteLength);
  const off = address + r.imageDelta;
  if (fmt.signed || fmt.float || fmt.bits > 32) throw Error("Unsupported axis count data type");
  if (off < 0 || off + fmt.bits / 8 > view.byteLength)
    throw Error("Axis count lies outside the open image");
  if (fmt.bits === 8) return view.getUint8(off);
  if (fmt.bits === 16) return view.getUint16(off, !r.big);
  return view.getUint32(off, !r.big);
}

export function resolveRecord(r: RecordInput): {
  data?: Cells;
  axes: Map<number, Partial<Axis>>;
  end: number;
} {
  const layout = slots(r.layout);
  const actual = r.axes.map((a) => a.count);
  const maxima = [...actual];
  const storage = (dim: number) => (layout.staticLayout ? maxima : actual)[dim] ?? 1;
  const axes = new Map<number, Partial<Axis>>();
  let data: Cells | undefined;
  let cursor = r.address;
  function setCount(dim: number, n: number) {
    if (dim >= actual.length || !Number.isSafeInteger(n) || n < 1 || n > maxima[dim])
      throw Error("Axis count outside declared maximum: " + n);
    actual[dim] = n;
    r.axes[dim].count = n;
  }
  for (const [dim, count] of layout.fixed) setCount(dim, count);
  const mode = layout.slots.find((s) => s.key === "FNC_VALUES")?.order;
  const alternate = mode === "ALTERNATE_WITH_Y" ? 1 : mode === "ALTERNATE_WITH_X" ? 0 : -1;
  if (mode && !["ROW_DIR", "COLUMN_DIR", "ALTERNATE_WITH_Y", "ALTERNATE_WITH_X"].includes(mode))
    throw Error("Unsupported table index mode " + mode);
  const align = (address: number, type: Format) => {
    const key = "ALIGNMENT_" + (type.float ? "FLOAT" + type.bits + "_IEEE" : alignNames[type.bits]);
    const token = field(r.layout, key, 1) ?? field(r.common, key, 1);
    const boundary = token ? positiveInteger(token[0], key) : type.bits / 8;
    return Math.ceil((address - r.addressOffset) / boundary) * boundary + r.addressOffset;
  };
  let alternateDone = false;
  for (const slot of layout.slots) {
    const { key, type } = slot;
    const width = type.bits / 8;
    const dim = dimensions.indexOf(key.slice(-1));
    if (alternate >= 0 && (key === "FNC_VALUES" || key === "AXIS_PTS_" + "XY"[alternate])) {
      if (alternateDone) continue;
      const ap = layout.slots.find((s) => s.key === "AXIS_PTS_" + "XY"[alternate]);
      const fn = layout.slots.find((s) => s.key === "FNC_VALUES");
      if (
        !ap ||
        !fn ||
        Math.abs(layout.slots.indexOf(ap) - layout.slots.indexOf(fn)) !== 1 ||
        r.axes.length > 2
      ) {
        throw Error("Incompatible alternating axis layout");
      }
      const fnWidth = fn.type.bits / 8;
      const rowBytes = storage(1 - alternate) * fnWidth;
      const axisFirst = ap.position < fn.position;
      const base = align(cursor, axisFirst ? ap.type : fn.type);
      const axisOffset = axisFirst ? base : align(base + rowBytes, ap.type);
      const valuesOffset = axisFirst ? align(base + ap.type.bits / 8, fn.type) : base;
      const next = align(
        Math.max(axisOffset + ap.type.bits / 8, valuesOffset + rowBytes),
        axisFirst ? ap.type : fn.type,
      );
      const stride = next - base;
      axes.set(alternate, { ...ap.type, offset: axisOffset, stride, descending: ap.order === "INDEX_DECR" });
      data = {
        ...fn.type,
        offset: valuesOffset,
        colStride: alternate === 1 ? fnWidth : stride,
        rowStride: alternate === 1 ? stride : fnWidth,
      };
      cursor = base + stride * storage(alternate);
      alternateDone = true;
      continue;
    }
    cursor = align(cursor, type);
    if (key.startsWith("NO_AXIS_PTS_")) {
      if (!layout.staticLayout && (data || axes.has(dim)))
        throw Error("Variable axis count follows its data");
      setCount(dim, readCount(r, cursor, type));
    } else if (key.startsWith("AXIS_PTS_")) {
      if (!r.axes[dim]) throw Error("Unexpected axis field " + key);
      axes.set(dim, { ...type, offset: cursor, stride: width, descending: slot.order === "INDEX_DECR" });
      cursor += width * storage(dim);
      continue;
    } else if (key === "FNC_VALUES") {
      const col = mode === "COLUMN_DIR";
      data = {
        ...type,
        offset: cursor,
        colStride: col ? width * storage(1) : width,
        rowStride: col ? width : width * storage(0),
        planeStride: width * storage(0) * storage(1),
      };
      cursor += width * r.axes.reduce((total, _, dim) => total * storage(dim), 1);
      continue;
    }
    cursor += width;
  }
  if (layout.staticLayout && actual.slice(2, -1).some((n, i) => n !== maxima[i + 2]))
    throw Error("Static higher axes have gaps between selected planes");
  if (!Number.isSafeInteger(cursor) || cursor > 0x100000000)
    throw Error("Record extent exceeds the address space");
  return { data, axes, end: cursor };
}

/** Locate the (physical, virtual) pairs of a common rescaling distribution. */
export function rescalePairs(input: RecordInput): Axis {
  const words = input.layout.args;
  const index = words.indexOf("AXIS_RESCALE_X", 1);
  if (index < 0) throw Error("Missing AXIS_RESCALE_X field");
  const maxPairs = positiveInteger(words[index + 3], "maximum rescale pair count");
  const args = [...words];
  args.splice(
    index,
    6,
    "AXIS_PTS_X",
    words[index + 1],
    words[index + 2],
    words[index + 4],
    words[index + 5],
  );
  const countAt = args.indexOf("NO_RESCALE_X", 1);
  if (countAt >= 0) {
    if (number(args[countAt + 1]) > number(words[index + 1]))
      throw Error("Unsupported rescale count after its variable-sized pair array");
    args[countAt] = "NO_AXIS_PTS_X";
  }
  const axis: Axis = { bits: 8, count: maxPairs, offset: 0, stride: 0 };
  const record = resolveRecord({ ...input, axes: [axis], layout: { ...input.layout, args } });
  const slot = record.axes.get(0);
  if (!slot?.bits || axis.count < 2) throw Error("A rescale distribution needs at least two pairs");
  return { ...axis, ...slot, big: input.big, stride: slot.bits / 4 };
}
