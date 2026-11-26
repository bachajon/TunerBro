// SPDX-License-Identifier: GPL-3.0-or-later

export interface Token {
  value: string;
  quoted: boolean;
  file: string;
  offset: number;
}

/** Incremental lexer. Only a partial word or quoted string survives between chunks. */
export class TokenReader {
  private mode: "space" | "line" | "comment" | "word" | "quoted" = "space";
  private carry = "";
  private parts: string[] = [];
  private consumed = 0;
  private start = 0;
  constructor(private readonly file: string) {}

  *feed(chunk: string, last = false): Generator<Token> {
    const input = this.carry + chunk;
    this.carry = "";
    const whites = /\s+/y;
    const words = /[^/\s"]+/y;
    const stringChars = /[^"\\]+/y;
    let at = 0;
    const finish = (quoted: boolean) => {
      const value = this.parts.join("");
      this.parts = [];
      this.mode = "space";
      return { value, quoted, file: this.file, offset: this.start };
    };
    while (at < input.length) {
      const ch = input[at],
        next = input[at + 1];
      if (this.mode === "line") {
        const lineBreak = /[\r\n]/g;
        lineBreak.lastIndex = at;
        const end = lineBreak.exec(input);
        at = end ? end.index + 1 : input.length;
        if (end) this.mode = "space";
      } else if (this.mode === "comment") {
        const end = input.indexOf("*/", at);
        if (end < 0) {
          at = input.length - (input.endsWith("*") && !last ? 1 : 0);
          break;
        }
        at = end + 2;
        this.mode = "space";
      } else if (this.mode === "quoted") {
        stringChars.lastIndex = at;
        const run = stringChars.exec(input);
        if (run) {
          this.parts.push(run[0]);
          at = stringChars.lastIndex;
          continue;
        }
        if (next === undefined && !last) break;
        if (ch === '"' && next !== '"') {
          at++;
          yield finish(true);
        } else {
          if (next === undefined) break;
          this.parts.push(ch === '"' || next === '"' || next === "\\" ? next : ch + next);
          at += 2;
        }
      } else if (this.mode === "word") {
        words.lastIndex = at;
        const run = words.exec(input);
        if (run) {
          this.parts.push(run[0]);
          at = words.lastIndex;
          continue;
        }
        if (ch === "/" && next === undefined && !last) break;
        if (ch === "/" && next !== "/" && next !== "*") {
          this.parts.push(ch);
          at++;
        } else yield finish(false);
      } else {
        whites.lastIndex = at;
        if (whites.exec(input)) {
          at = whites.lastIndex;
          continue;
        }
        if (ch === "/" && next === undefined && !last) break;
        this.start = this.consumed + at;
        if (ch === "/" && (next === "/" || next === "*")) {
          this.mode = next === "/" ? "line" : "comment";
          at += 2;
        } else if (ch === '"') {
          this.mode = "quoted";
          at++;
        } else this.mode = "word";
      }
    }
    this.carry = input.slice(at);
    this.consumed += at;
    if (last) {
      if (this.mode === "quoted" || this.mode === "comment")
        throw Error(this.file + " at " + this.start + ": unterminated comment or string");
      if (this.mode === "word") yield finish(false);
    }
  }
}
