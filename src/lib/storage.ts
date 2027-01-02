/**
 * ============================================================================
 * AURORA/OS v2.0 — STORAGE LAYER
 * IndexedDB primary + localStorage fallback. Versioned payloads, per-key
 * migration, AbortSignal support, quota handling.
 * ============================================================================
 */

import { get, set, del, keys, createStore } from 'idb-keyval'

export type RetrieveFn = <T>(
  key: string,
  options?: { signal?: AbortSignal },
) => Promise<T | null>
export type PersistFn = <T>(
  key: string,
  value: T,
  ttl?: number,
) => Promise<void>

const DB_NAME = 'aurora-os'
const STORE_NAME = 'app-data'
const PREFIX = 'aurora_idb_' as const

/** Bump when the payload envelope changes shape. Data written at older
 *  versions is auto-discarded; use `migrate` option to preserve. */
const CURRENT_VERSION = 3
const DEFAULT_TTL_MS = 1000 * 60 * 60 * 24 * 30 // 30 days
const MAX_RETRY = 2
const RETRY_DELAY_MS = 100

const idbStore = createStore(DB_NAME, STORE_NAME)

interface StoredValue<T> {
  data: T
  expiresAt: number
  version: number
  createdAt: number
}

const now = () => Date.now()
const isExpired = (expiresAt: number) => expiresAt < now()
const getLocalStorageKey = (key: string) => `${PREFIX}${key}`
const hasLocalStorage = () => typeof localStorage !== 'undefined'

const safeJSONParse = <T>(raw: string | null): T | null => {
  if (!raw) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

const createPayload = <T>(data: T, ttlMs: number): StoredValue<T> => ({
  data,
  expiresAt: now() + ttlMs,
  version: CURRENT_VERSION,
  createdAt: now(),
})

// ─────────────────────────────────────────────────────────────
// ERROR CLASS
// ─────────────────────────────────────────────────────────────

export class StorageError extends Error {
  readonly code:
    | 'IDB_FAILED'
    | 'QUOTA_EXCEEDED'
    | 'PARSE_FAILED'
    | 'WRITE_FAILED'
  constructor(code: StorageError['code'], message: string, cause?: unknown) {
    super(message)
    this.name = 'StorageError'
    this.code = code
    if (cause !== undefined) (this as { cause?: unknown }).cause = cause
  }
}

// ─────────────────────────────────────────────────────────────
// PERSIST
// ─────────────────────────────────────────────────────────────

export async function persist<T>(
  key: string,
  value: T,
  ttlMs: number = DEFAULT_TTL_MS,
): Promise<void> {
  const payload = createPayload(value, ttlMs)

  for (let attempt = 1; attempt <= MAX_RETRY; attempt++) {
    try {
      await set(key, payload, idbStore)
      // Clean stale localStorage fallback to prevent stale reads.
      if (hasLocalStorage()) {
        try {
          localStorage.removeItem(getLocalStorageKey(key))
        } catch {
          /* ignore */
        }
      }
      if (import.meta.env.DEV) {
        console.log(`%c[storage] persisted ${key}`, 'color:#00FF9C')
      }
      return
    } catch (err) {
      if (attempt < MAX_RETRY) {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
      } else {
        console.warn(
          `[storage] IDB failed after ${MAX_RETRY} attempts for ${key}; falling back to localStorage`,
          err,
        )
      }
    }
  }

  if (!hasLocalStorage()) {
    throw new StorageError('WRITE_FAILED', `No storage backend for ${key}`)
  }

  try {
    localStorage.setItem(getLocalStorageKey(key), JSON.stringify(payload))
    if (import.meta.env.DEV) {
      console.warn(
        `%c[storage] fallback→localStorage for ${key}`,
        'color:#FFD60A',
      )
    }
  } catch (err) {
    // QuotaExceededError on Safari private mode / full disk
    const isQuota =
      err instanceof DOMException && err.name === 'QuotaExceededError'
    throw new StorageError(
      isQuota ? 'QUOTA_EXCEEDED' : 'WRITE_FAILED',
      `Failed to persist ${key}`,
      err,
    )
  }
}

// ─────────────────────────────────────────────────────────────
// RETRIEVE
// ─────────────────────────────────────────────────────────────

export interface RetrieveOptions<T = unknown> {
  signal?: AbortSignal
  /**
   * Optional migration: called when the stored payload has an older
   * `version`. Return migrated data (or `null` to discard). If omitted,
   * version-mismatched entries are discarded silently.
   */
  migrate?: (data: unknown, fromVersion: number) => T | null
}

export async function retrieve<T>(
  key: string,
  options: RetrieveOptions<T> = {},
): Promise<T | null> {
  const { signal, migrate } = options

  // Abort check
  if (signal?.aborted) {
    throw new StorageError('IDB_FAILED', 'aborted', signal.reason)
  }

  // ── IDB ──
  try {
    const stored = await Promise.race([
      get<StoredValue<unknown>>(key, idbStore),
      new Promise<never>((_, reject) => {
        if (!signal) return
        signal.addEventListener('abort', () =>
          reject(new StorageError('IDB_FAILED', 'aborted')),
        )
      }),
    ])

    if (stored) {
      if (isExpired(stored.expiresAt)) {
        await del(key, idbStore)
        return null
      }

      if (stored.version !== CURRENT_VERSION) {
        if (migrate) {
          const migrated = migrate(stored.data, stored.version)
          if (migrated !== null) return migrated
        }
        await del(key, idbStore)
        if (import.meta.env.DEV) {
          console.warn(
            `%c[storage] version mismatch ${key} v${stored.version}→v${CURRENT_VERSION}; discarded`,
            'color:#00D4FF',
          )
        }
        return null
      }

      return stored.data as T
    }
  } catch (err) {
    if (err instanceof StorageError && signal?.aborted) throw err
    // Otherwise fall through to localStorage fallback
  }

  // ── localStorage fallback ──
  if (!hasLocalStorage()) return null

  try {
    const raw = localStorage.getItem(getLocalStorageKey(key))
    const stored = safeJSONParse<StoredValue<unknown>>(raw)
    if (!stored) return null

    if (isExpired(stored.expiresAt)) {
      localStorage.removeItem(getLocalStorageKey(key))
      return null
    }

    if (stored.version !== CURRENT_VERSION) {
      if (migrate) {
        const migrated = migrate(stored.data, stored.version)
        if (migrated !== null) return migrated
      }
      localStorage.removeItem(getLocalStorageKey(key))
      if (import.meta.env.DEV) {
        console.warn(
          `%c[storage] version mismatch (localStorage) ${key}; discarded`,
          'color:#00D4FF',
        )
      }
      return null
    }

    return stored.data as T
  } catch {
    return null
  }
}

// ─────────────────────────────────────────────────────────────
// REMOVE / CLEAR
// ─────────────────────────────────────────────────────────────

export async function remove(key: string): Promise<void> {
  try {
    await del(key, idbStore)
  } catch {
    /* ignore */
  }
  if (hasLocalStorage()) {
    try {
      localStorage.removeItem(getLocalStorageKey(key))
    } catch {
      /* ignore */
    }
  }
}

export async function clearAll(): Promise<void> {
  try {
    const allKeys = await keys(idbStore)
    await Promise.all(allKeys.map((k) => del(k, idbStore)))
  } catch {
    /* ignore */
  }

  if (hasLocalStorage()) {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PREFIX))
        .forEach((k) => localStorage.removeItem(k))
    } catch {
      /* ignore */
    }
  }

  if (import.meta.env.DEV) {
    console.log('%c[storage] all cleared', 'color:#00FF9C')
  }
}

export async function exists(key: string): Promise<boolean> {
  return (await retrieve(key)) !== null
}

export async function clearExpired(): Promise<void> {
  try {
    const allKeys = await keys(idbStore)
    await Promise.all(
      allKeys.map(async (key) => {
        const stored = await get<StoredValue<unknown>>(key, idbStore)
        if (stored && isExpired(stored.expiresAt)) await del(key, idbStore)
      }),
    )
  } catch {
    /* ignore */
  }

  if (hasLocalStorage()) {
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith(PREFIX))
        .forEach((k) => {
          const stored = safeJSONParse<StoredValue<unknown>>(
            localStorage.getItem(k),
          )
          if (stored && isExpired(stored.expiresAt)) {
            localStorage.removeItem(k)
          }
        })
    } catch {
      /* ignore */
    }
  }

  if (import.meta.env.DEV) {
    console.log('%c[storage] expired cleared', 'color:#00D4FF')
  }
}

// ─────────────────────────────────────────────────────────────
// INTROSPECTION
// ─────────────────────────────────────────────────────────────

export async function getAllKeys(): Promise<string[]> {
  try {
    return await keys(idbStore)
  } catch {
    return []
  }
}

export async function getMeta(
  key: string,
): Promise<Omit<StoredValue<unknown>, 'data'> | null> {
  try {
    const stored = await get<StoredValue<unknown>>(key, idbStore)
    if (stored) {
      return {
        expiresAt: stored.expiresAt,
        createdAt: stored.createdAt,
        version: stored.version,
      }
    }
  } catch {
    /* fallback */
  }

  if (!hasLocalStorage()) return null
  try {
    const stored = safeJSONParse<StoredValue<unknown>>(
      localStorage.getItem(getLocalStorageKey(key)),
    )
    if (!stored) return null
    return {
      expiresAt: stored.expiresAt,
      createdAt: stored.createdAt,
      version: stored.version,
    }
  } catch {
    return null
  }
}

export interface StorageStats {
  idbKeys: number
  localStorageKeys: number
  estimatedSizeBytes: number
}

/** Coarse stats — useful for a "manage data" settings panel. */
export async function getStats(): Promise<StorageStats> {
  const idbKeys = await getAllKeys()
  let localStorageKeys = 0
  let size = 0

  if (hasLocalStorage()) {
    try {
      const lsKeys = Object.keys(localStorage).filter((k) =>
        k.startsWith(PREFIX),
      )
      localStorageKeys = lsKeys.length
      for (const k of lsKeys) {
        size += (localStorage.getItem(k)?.length ?? 0) * 2 // UTF-16 approx
      }
    } catch {
      /* ignore */
    }
  }

  return {
    idbKeys: idbKeys.length,
    localStorageKeys,
    estimatedSizeBytes: size,
  }
}

// ─────────────────────────────────────────────────────────────
// BATCH
// ─────────────────────────────────────────────────────────────

export async function batchPersist<T>(
  entries: Array<[string, T, number?]>,
): Promise<void> {
  await Promise.all(entries.map(([key, value, ttl]) => persist(key, value, ttl)))
}

export async function batchRetrieve<T>(
  keysList: string[],
): Promise<(T | null)[]> {
  return Promise.all(keysList.map((key) => retrieve<T>(key)))
}

export { idbStore }
