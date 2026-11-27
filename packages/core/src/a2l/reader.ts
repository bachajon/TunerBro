// SPDX-License-Identifier: AGPL-3.0-or-later

import { TokenReader, type Token } from './tokens'

export interface ReaderOptions {
  filename?: string
  includes?: Readonly<Record<string, string>>
  /** File pickers can omit directory paths. Use each unique picked basename for at most one include path. */
  allowFlatIncludes?: boolean
  onProgress?: (fraction: number) => void
  cancelled?: () => boolean
}

export interface A2lNode {
  kind: string
  args: string[]
  /** Optional keyword token locations, populated by the field schema audit. */
  optional?: Map<string, number | number[]>
  children: A2lNode[]
}

const recognized = new Set([
  'PROJECT',
  'MODULE',
  'MOD_COMMON',
  'MOD_PAR',
  'MEMORY_SEGMENT',
  'CHARACTERISTIC',
  'AXIS_DESCR',
  'FIX_AXIS_PAR_LIST',
  'AXIS_PTS',
  'RECORD_LAYOUT',
  'COMPU_METHOD',
  'COMPU_TAB',
  'COMPU_VTAB',
  'COMPU_VTAB_RANGE',
  'FORMULA',
  'FUNCTION',
  'DEF_CHARACTERISTIC',
  'REF_CHARACTERISTIC',
  'SUB_FUNCTION',
  'MEASUREMENT',
  'DEPENDENT_CHARACTERISTIC',
  'VIRTUAL_CHARACTERISTIC',
  'VIRTUAL',
  'ANNOTATION',
  'ANNOTATION_TEXT',
])

function includePath(name: string, parent: string) {
  const path = [...parent.split('/').slice(0, -1), ...name.replaceAll('\\', '/').split('/')]
  const parts: string[] = []
  for (const part of path) {
    if (part === '..') {
      if (!parts.length) throw Error('Include escapes the selected folder: ' + name)
      parts.pop()
    } else if (part && part !== '.') {
      parts.push(part)
    }
  }
  return parts.join('/')
}

class TreeReader {
  readonly root: A2lNode = { kind: 'FILE', args: [], children: [] }
  readonly skipped = new Map<string, number>()
  private stack: { kind: string; node?: A2lNode }[] = [{ kind: 'FILE', node: this.root }]
  private next: '/begin' | '/end' | '/include' | undefined
  private includeSize = 0
  private flatPaths = new Map<string, string>()
  constructor(private readonly options: ReaderOptions) {}
  consume(token: Token, chain: string[]) {
    const frame = this.stack[this.stack.length - 1]
    const { value: kind, file, offset, quoted } = token
    const directive = this.next
    this.next = undefined
    if (directive === '/include') {
      const path = includePath(kind, file)
      if (chain.includes(path))
        throw Error('Circular A2L include: ' + [...chain, path].join(' -> '))
      const includes = this.options.includes
      const basename = path.split('/').at(-1)!
      const key =
        includes && Object.hasOwn(includes, path)
          ? path
          : this.options.allowFlatIncludes && includes && Object.hasOwn(includes, basename)
            ? basename
            : undefined
      if (!key || !includes) throw Error('Select the referenced A2L include file: ' + path)
      if (this.options.allowFlatIncludes && !key.includes('/')) {
        const previous = this.flatPaths.get(key)
        if (previous && previous !== path)
          throw Error('Ambiguous selected include ' + key + ': ' + previous + ' and ' + path)
        this.flatPaths.set(key, path)
      }
      const source = includes[key]
      this.includeSize += source.length
      if (chain.length > 32 || this.includeSize > 512 * 1024 * 1024)
        throw Error('A2L include expansion exceeds its limit')
      this.addText(source, path, [...chain, path])
    } else if (directive) {
      if (quoted) throw Error('Missing block name in ' + file)
      if (directive === '/begin' && this.stack.length >= 256)
        throw Error('A2L block nesting exceeds 256 levels')
      if (directive === '/end') {
        if (this.stack.length === 1 || frame.kind !== kind)
          throw Error(file + ' at ' + offset + ': unexpected /end ' + kind + ' in ' + frame.kind)
        this.stack.pop()
      } else if (frame.node && recognized.has(kind)) {
        const child: A2lNode = { kind, args: [], children: [] }
        frame.node.children.push(child)
        this.stack.push({ kind, node: child })
      } else {
        if (frame.node) this.skipped.set(kind, (this.skipped.get(kind) ?? 0) + 1)
        this.stack.push({ kind })
      }
    } else if (!quoted && (kind === '/begin' || kind === '/end' || kind === '/include')) {
      this.next = kind
    } else frame.node?.args.push(kind)
  }
  addText(text: string, file: string, chain: string[]) {
    const lexer = new TokenReader(file)
    const size = 256 * 1024
    for (let start = 0; start < text.length; start += size) {
      if (this.options.cancelled?.()) throw Error('A2L import cancelled')
      if (chain.length === 1) this.options.onProgress?.(start / text.length)
      for (const token of lexer.feed(text.slice(start, start + size), start + size >= text.length))
        this.consume(token, chain)
    }
  }
  finish() {
    if (this.next) throw Error('Missing argument for ' + this.next)
    if (this.stack.length !== 1) throw Error('Missing /end ' + this.stack.at(-1)!.kind)
    this.options.onProgress?.(1)
    return { root: this.root, skipped: this.skipped }
  }
}

export function readTree(source: string, options: ReaderOptions = {}) {
  const reader = new TreeReader(options)
  const file = options.filename ?? 'definition.a2l'
  reader.addText(source, file, [file])
  return reader.finish()
}

/** Input is decoded text, e.g. chunks from a worker's incremental TextDecoder. */
export async function readTreeStream(
  source: AsyncIterable<string>,
  options: ReaderOptions & { totalChars?: number } = {},
) {
  const reader = new TreeReader(options)
  const file = options.filename ?? 'definition.a2l'
  const chain = [file]
  const lexer = new TokenReader(file)
  let read = 0
  for await (const chunk of source) {
    if (options.cancelled?.()) throw Error('A2L import cancelled')
    for (const token of lexer.feed(chunk)) reader.consume(token, chain)
    read += chunk.length
    if (options.totalChars) options.onProgress?.(Math.min(0.99, read / options.totalChars))
  }
  for (const token of lexer.feed('', true)) reader.consume(token, chain)
  return reader.finish()
}
export function children(node: A2lNode, kind: string) {
  return node.children.filter((child) => child.kind === kind)
}

export function byName(node: A2lNode, kind: string) {
  const result = new Map<string, A2lNode>()
  for (const child of children(node, kind)) {
    const name = child.args[0]
    if (!name || result.has(name)) throw Error('Duplicate or missing ' + kind + ' name: ' + name)
    result.set(name, child)
  }
  return result
}

export function number(token: string | undefined) {
  if (!token || !/^[+-]?(?:0x[\da-f]+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)$/i.test(token)) {
    throw Error('Expected a number, found ' + JSON.stringify(token))
  }
  const value = /^[+-]0x/i.test(token)
    ? (token[0] === '-' ? -1 : 1) * Number(token.slice(1))
    : Number(token)
  if (!Number.isFinite(value)) throw Error('Number out of range: ' + token)
  return value
}

export function positiveInteger(token: string | undefined, label: string) {
  const value = number(token)
  if (!Number.isSafeInteger(value) || value < 1) throw Error('Invalid ' + label + ': ' + token)
  return value
}
