// SPDX-License-Identifier: GPL-3.0-or-later
import { expect, it } from "vitest";
import { parseA2l, parseA2lStream } from "./index";

it("streams arbitrary token boundaries, partial delimiters, escapes, and comments", async () => {
  const text = String.raw`/* /end PROJECT */ /begin PROJECT P "" // /begin MODULE
  /begin MODULE ECU "A ""quoted"" and \"escaped\" name" /begin RECORD_LAYOUT R
  FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT
  /begin CHARACTERISTIC C "µs\\ms" VALUE 0x0 R 0 NO_COMPU_METHOD 0 255 /end CHARACTERISTIC
  /end MODULE /end PROJECT`;
  const expected = parseA2l(text);
  for (const width of [1, 2, 3, 4, 7, 19, 128]) {
    async function* chunks() {
      for (let i = 0; i < text.length; i += width) yield text.slice(i, i + width);
    }
    const observed: number[] = [];
    expect(
      await parseA2lStream(chunks(), { totalChars: text.length, onProgress: (f) => observed.push(f) }),
    ).toEqual(expected);
    expect(observed.at(-1)).toBe(1);
  }
});

it("cancels an incremental parse between chunks", async () => {
  let cancel = false;
  async function* chunks() {
    yield "/begin PROJECT P ";
    cancel = true;
    yield '"" /end PROJECT';
  }
  await expect(parseA2lStream(chunks(), { cancelled: () => cancel })).rejects.toThrow(/cancelled/);
});

it("loads 50 MiB containing 25,000 distinct characteristics in chunks", async () => {
  const target = 50 * 1024 * 1024;
  const description = "Synthetic test record. ".repeat(85);
  let count = 0,
    chars = 0;
  async function* chunks() {
    yield '/begin PROJECT P "" /begin MODULE M "" /begin RECORD_LAYOUT L FNC_VALUES 1 UBYTE ROW_DIR DIRECT /end RECORD_LAYOUT ';
    while (chars < target) {
      let block = "";
      while (block.length < 65536) {
        block +=
          "/begin CHARACTERISTIC C" +
          count +
          ' "' +
          description +
          '" VALUE ' +
          count +
          " L 0 NO_COMPU_METHOD 0 255 /end CHARACTERISTIC\n";
        count++;
      }
      chars += block.length;
      yield block;
    }
    yield "/end MODULE /end PROJECT";
  }
  const pack = await parseA2lStream(chunks(), { totalChars: target });
  expect(pack.diagnostics).toEqual([]);
  expect(count).toBeGreaterThan(25000);
  expect(pack.items).toHaveLength(count);
}, 5000);
