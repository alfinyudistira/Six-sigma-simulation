// src/hooks/useURLState.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — useURLState
 * URL ↔ store synchronization for tabs and generic query params.
 * ============================================================================
 */

import { useCallback, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAppStore, type TabId } from '@/store/useAppStore'

// ─────────────────────────────────────────────────────────────
// Tab validation — derived from TabId union so it can't drift.
// ─────────────────────────────────────────────────────────────

/**
 * Canonical list of valid tab ids. Keep in sync with `TabId` — this array
 * is the runtime mirror of the type union.
 */
export const VALID_TAB_IDS = [
  'overview',
  'sigma',
  'dmaic',
  'fmea',
  'copq',
  'spc',
  'pareto',
  'rootcause',
  'triage',
  'universal',
  'ops',
  'settings',
] as const satisfies readonly TabId[]

const VALID_TABS: ReadonlySet<string> = new Set(VALID_TAB_IDS)

function isValidTab(t: string | null): t is TabId {
  return t !== null && VALID_TABS.has(t)
}

// ─────────────────────────────────────────────────────────────
// Tab sync
// ─────────────────────────────────────────────────────────────

export interface UseURLStateResult {
  /** Read the current tab from URL, if valid. */
  urlTab: TabId | null
  /**
   * Sync URL → store. Call on mount (or from a route guard).
   * Returns the tab that was synced (or null).
   */
  syncFromURL: () => TabId | null
  /**
   * Write tab to URL. Defaults to `replace: true` so it doesn't clutter
   * browser history. Pass `{ replace: false }` to push a history entry.
   */
  pushTab: (tab: TabId, opts?: { replace?: boolean }) => void
  /**
   * Remove the `tab` query param. Useful when the value is a default
   * (e.g. `overview`) to keep URLs clean.
   */
  clearTab: () => void
  /**
   * Set tab with automatic default handling: if `tab === 'overview'`,
   * remove `tab` from URL; otherwise set it.
   */
  setTab: (tab: TabId, opts?: { replace?: boolean }) => void
}

export function useURLState(): UseURLStateResult {
  const [searchParams, setSearchParams] = useSearchParams()
  const setActiveTab = useAppStore((state) => state.setActiveTab)

  const urlTab = useMemo<TabId | null>(() => {
    const tab = searchParams.get('tab')
    return isValidTab(tab) ? tab : null
  }, [searchParams])

  const syncFromURL = useCallback((): TabId | null => {
    const tab = searchParams.get('tab')
    if (isValidTab(tab)) {
      setActiveTab(tab)
      return tab
    }
    return null
  }, [searchParams, setActiveTab])

  const pushTab = useCallback(
    (tab: TabId, opts: { replace?: boolean } = {}) => {
      const { replace = true } = opts
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.set('tab', tab)
          return next
        },
        { replace },
      )
    },
    [setSearchParams],
  )

  const clearTab = useCallback(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete('tab')
        return next
      },
      { replace: true },
    )
  }, [setSearchParams])

  const setTab = useCallback(
    (tab: TabId, opts?: { replace?: boolean }) => {
      if (tab === 'overview') {
        clearTab()
      } else {
        pushTab(tab, opts)
      }
    },
    [clearTab, pushTab],
  )

  return { urlTab, syncFromURL, pushTab, clearTab, setTab }
}

// ─────────────────────────────────────────────────────────────
// Generic URL param helpers
// ─────────────────────────────────────────────────────────────

export interface URLParamCodec<T> {
  parse: (raw: string | null) => T
  serialize: (value: T) => string
}

/** Built-in codecs for common types. */
export const URLCodecs = {
  string: {
    parse: (raw) => raw ?? '',
    serialize: (v: string) => v,
  } as URLParamCodec<string>,

  int: {
    parse: (raw) => {
      const n = Number(raw)
      return Number.isFinite(n) ? Math.trunc(n) : 0
    },
    serialize: (v: number) => String(Math.trunc(v)),
  } as URLParamCodec<number>,

  float: {
    parse: (raw) => {
      const n = Number(raw)
      return Number.isFinite(n) ? n : 0
    },
    serialize: (v: number) => String(v),
  } as URLParamCodec<number>,

  bool: {
    parse: (raw) => raw === '1' || raw === 'true',
    serialize: (v: boolean) => (v ? '1' : '0'),
  } as URLParamCodec<boolean>,

  json: {
    parse: (raw) => {
      if (!raw) return null
      try {
        return JSON.parse(raw)
      } catch {
        return null
      }
    },
    serialize: (v: unknown) => JSON.stringify(v),
  } as URLParamCodec<unknown>,

  oneOf: <T extends string>(values: readonly T[], fallback: T): URLParamCodec<T> => ({
    parse: (raw) => (values.includes(raw as T) ? (raw as T) : fallback),
    serialize: (v) => v,
  }),
}

/**
 * Read + write a typed URL query param.
 *
 * @example
 *   const [sort, setSort] = useURLParam('sort', URLCodecs.oneOf(['asc', 'desc'] as const, 'asc'))
 */
export function useURLParam<T>(
  name: string,
  codec: URLParamCodec<T>,
): [T, (value: T, opts?: { replace?: boolean }) => void] {
  const [searchParams, setSearchParams] = useSearchParams()

  const value = useMemo(
    () => codec.parse(searchParams.get(name)),
    [searchParams, name, codec],
  )

  const setValue = useCallback(
    (next: T, opts: { replace?: boolean } = {}) => {
      const { replace = true } = opts
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev)
          params.set(name, codec.serialize(next))
          return params
        },
        { replace },
      )
    },
    [name, codec, setSearchParams],
  )

  return [value, setValue]
}
