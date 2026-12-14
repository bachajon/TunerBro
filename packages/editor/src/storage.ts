// SPDX-License-Identifier: AGPL-3.0-or-later
import type { DefinitionPack } from '../../core/src'
import type { Mark } from './local-tools'
export interface Notes {
  marks: Mark[]
  pack: DefinitionPack
  delta: number
}
export interface Recent {
  fingerprint?: string
  notes?: Notes
  name: string
  bytes: Uint8Array
  opened: number
}
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('tunerbro-recent-v1', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('files', { keyPath: 'name' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
async function transaction<T>(mode: IDBTransactionMode, act: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await database()
  try {
    return await new Promise<T>((ok, fail) => {
      const tx = db.transaction('files', mode),
        req = act(tx.objectStore('files'))
      tx.oncomplete = () => ok(req.result)
      tx.onerror = () => fail(tx.error)
      tx.onabort = () => fail(tx.error)
    })
  } finally {
    db.close()
  }
}
export async function listRecent() {
  return ((await transaction('readonly', (s) => s.getAll())) as Recent[]).sort(
    (a, b) => b.opened - a.opened,
  )
}
export async function fingerprint(bytes: Uint8Array) {
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
export async function remember(file: Recent) {
  await transaction('readwrite', (s) => s.put(file))
  for (const old of (await listRecent()).slice(5))
    await transaction('readwrite', (s) => s.delete(old.name))
}
// Update only the still-cached original, atomically with the identity check.
export async function rememberNotes(name: string, id: string, notes: Notes) {
  let saved = false
  await transaction('readwrite', (store) => {
    const request = store.get(name)
    request.onsuccess = () => {
      const file: Recent | undefined = request.result
      if (file?.fingerprint === id) {
        store.put({ ...file, notes })
        saved = true
      }
    }
    return request
  })
  return saved
}
export const clearRecent = () => transaction('readwrite', (s) => s.clear())

const preferenceKey = 'tunerbro.remember-files'
export function recentEnabled(policy?: 'none' | 'indexeddb') {
  if (policy) return policy === 'indexeddb'
  try {
    return localStorage.getItem(preferenceKey) === 'yes'
  } catch {
    return false
  }
}
export function storeRecentPreference(enabled: boolean) {
  try {
    if (enabled) localStorage.setItem(preferenceKey, 'yes')
    else localStorage.removeItem(preferenceKey)
  } catch {
    /* Session preference still applies. */
  }
}
