// SPDX-License-Identifier: AGPL-3.0-or-later
/** A2L defaults to ISO-8859-1. A leading BOM selects UTF-8, UTF-16 or UTF-32. */
export async function* decodeA2lFile(blob: Blob, progress?: (fraction: number) => void) {
  const prefix = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
  const [a, b, c, d] = prefix
  const utf32le = a === 0xff && b === 0xfe && c === 0 && d === 0
  const utf32be = a === 0 && b === 0 && c === 0xfe && d === 0xff
  const encoding =
    a === 0xef && b === 0xbb && c === 0xbf
      ? 'utf-8'
      : a === 0xff && b === 0xfe
        ? 'utf-16le'
        : a === 0xfe && b === 0xff
          ? 'utf-16be'
          : undefined
  const decoder =
    encoding && !utf32le && !utf32be ? new TextDecoder(encoding, { fatal: true }) : undefined
  const step = 256 * 1024
  for (let offset = utf32le || utf32be ? 4 : 0; offset < blob.size; offset += step) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + step).arrayBuffer())
    if (utf32le || utf32be) {
      if (bytes.length % 4) throw Error('Incomplete UTF-32 A2L character')
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      let chunk = ''
      for (let i = 0; i < bytes.length; i += 4) {
        const cp = view.getUint32(i, utf32le)
        if (cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff))
          throw Error('Invalid UTF-32 A2L character')
        chunk += String.fromCodePoint(cp)
      }
      yield chunk
    } else if (decoder) {
      yield decoder.decode(bytes, { stream: true })
    } else {
      for (let i = 0; i < bytes.length; i += 8192)
        yield String.fromCharCode(...bytes.subarray(i, i + 8192))
    }
    progress?.(Math.min(0.99, (offset + bytes.length) / blob.size))
  }
  if (decoder) yield decoder.decode()
}

export interface SelectedA2lFiles {
  rootPath: string
  sidecars: { path: string; file: File }[]
}
export type DefinitionIncludes = Record<string, string> | SelectedA2lFiles

export function selectedA2lFiles(primary: File, files: File[]): SelectedA2lFiles {
  return {
    rootPath: primary.webkitRelativePath || primary.name,
    sidecars: files
      .filter((file) => file !== primary)
      .map((file) => ({
        path: file.webkitRelativePath || file.name,
        file,
      })),
  }
}

/** Decode file-picker sidecars in the worker. Programmatic callers can supply decoded text directly. */
export async function prepareA2lIncludes(primary: File, supplied?: DefinitionIncludes) {
  if (!supplied || !Array.isArray(supplied.sidecars))
    return {
      filename: primary.webkitRelativePath || primary.name,
      includes: supplied as Record<string, string> | undefined,
    }
  const selection = supplied as SelectedA2lFiles
  const includes: Record<string, string> = Object.create(null)
  for (const { path, file } of selection.sidecars) {
    if (Object.hasOwn(includes, path))
      throw Error('Selected include files share the same path: ' + path)
    const parts: string[] = []
    for await (const chunk of decodeA2lFile(file)) parts.push(chunk)
    includes[path] = parts.join('')
  }
  return { filename: selection.rootPath, includes, allowFlatIncludes: true }
}
