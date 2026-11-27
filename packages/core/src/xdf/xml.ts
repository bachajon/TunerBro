// SPDX-License-Identifier: AGPL-3.0-or-later
import { SaxesParser } from 'saxes'

// Encoding Standard API shared by Node, browsers and workers. No DOM types required.
declare const TextDecoder: new (
  label: string,
  options: { fatal: boolean },
) => { decode(bytes: Uint8Array): string }
export interface Element {
  tag: string
  attrs: Record<string, string>
  children: Element[]
  text: string
}

export function decodeXdf(input: string | Uint8Array): string {
  if (typeof input === 'string') return input
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(input)
  } catch {
    // TunerPro also writes Latin-1. Chunk the conversion to keep input off the call stack.
    let text = ''
    for (let start = 0; start < input.length; start += 8192) {
      text += String.fromCharCode(...input.subarray(start, start + 8192))
    }
    return text
  }
}

export function parseXml(text: string): Element {
  const document: Element = { tag: '', attrs: {}, children: [], text: '' }
  const stack = [document]
  const parser = new SaxesParser({ xmlns: false, position: true })
  parser.on('doctype', () => {
    throw new Error('XDF document type declarations are unsupported')
  })
  parser.on('opentag', (tag) => {
    if (stack.length > 128) throw new Error('XDF exceeds the XML nesting limit')
    const element: Element = { tag: tag.name, attrs: tag.attributes, children: [], text: '' }
    stack[stack.length - 1]!.children.push(element)
    stack.push(element)
  })
  parser.on('closetag', () => {
    stack.pop()
  })
  parser.on('text', (text) => {
    if (text.trim()) stack[stack.length - 1]!.text += text
  })
  parser.on('cdata', (text) => {
    stack[stack.length - 1]!.text += text
  })
  parser.write(text).close()
  return document.children[0]!
}

export const children = (node: Element | undefined, tag: string) =>
  node?.children.filter((child) => child.tag === tag) ?? []
export const child = (node: Element | undefined, tag: string) =>
  node?.children.find((child) => child.tag === tag)
export const content = (node: Element | undefined, tag: string) =>
  child(node, tag)?.text.trim() ?? ''
export const escapeXml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]!,
  )
