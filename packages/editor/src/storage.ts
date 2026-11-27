// SPDX-License-Identifier: AGPL-3.0-or-later
export interface Recent {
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
export async function remember(name: string, bytes: Uint8Array) {
  await transaction('readwrite', (s) => s.put({ name, bytes, opened: Date.now() }))
  for (const old of (await listRecent()).slice(5))
    await transaction('readwrite', (s) => s.delete(old.name))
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
