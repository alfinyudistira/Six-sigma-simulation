// src/lib/dataEngine.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — DATA ENGINE
 * Unified facade over Redux (module data) + Zustand (app/UI state).
 *
 * Design:
 *   - `select` — cached by state reference (correct invalidation)
 *   - `subscribeSlice` — filtered subscription with optional shallow compare
 *   - `actions.*` — typed wrappers, avoid raw store writes
 *   - `wipeAll` — full reset + persistence clear
 * ============================================================================
 */

import { store } from '@/store/store'
import {
  clearAllModules,
  loadModuleData,
  saveModuleData,
  addFMEARow,
  updateFMEARow,
  deleteFMEARow,
  setFMEA,
  addDMAICTask,
  updateDMAICTask,
  deleteDMAICTask,
  setDMAIC,
  addSPCPoint,
  updateSPCPoint,
  deleteSPCPoint,
  setSPC,
  addParetoItem,
  updateParetoItem,
  deleteParetoItem,
  setPareto,
  addRootCauseNode,
  updateRootCauseNode,
  deleteRootCauseNode,
  setRootCause,
  toggleNodeVerified,
  clearError as clearModuleError,
} from '@/store/moduleSlice'
import { useAppStore, clearPersisted } from '@/store/useAppStore'
import { clearAll as clearAllStorage } from './storage'

type ReduxState = ReturnType<typeof store.getState>
type ZustandState = ReturnType<typeof useAppStore.getState>

export interface GlobalState {
  redux: ReduxState
  zustand: ZustandState
}

type Selector<T> = (state: GlobalState) => T

// ─────────────────────────────────────────────────────────────
// Selector cache — invalidates on state reference change
// ─────────────────────────────────────────────────────────────

interface CacheEntry {
  redux: ReduxState
  zustand: ZustandState
  result: unknown
}

const selectorCache = new WeakMap<Selector<unknown>, CacheEntry>()

const createSnapshot = (): GlobalState => ({
  redux: store.getState(),
  zustand: useAppStore.getState(),
})

function runSelectorWithCache<T>(selector: Selector<T>, state: GlobalState): T {
  const key = selector as Selector<unknown>
  const cached = selectorCache.get(key)

  if (
    cached &&
    cached.redux === state.redux &&
    cached.zustand === state.zustand
  ) {
    return cached.result as T
  }

  const result = selector(state)
  selectorCache.set(key, {
    redux: state.redux,
    zustand: state.zustand,
    result,
  })
  return result
}

// ─────────────────────────────────────────────────────────────
// Shallow equality (for subscribeSlice)
// ─────────────────────────────────────────────────────────────

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || a === null) return false
  if (typeof b !== 'object' || b === null) return false

  const aKeys = Object.keys(a)
  const bKeys = Object.keys(b)
  if (aKeys.length !== bKeys.length) return false

  for (const key of aKeys) {
    if (
      !Object.is(
        (a as Record<string, unknown>)[key],
        (b as Record<string, unknown>)[key],
      )
    ) {
      return false
    }
  }
  return true
}

// ─────────────────────────────────────────────────────────────
// Zustand setter key inference
// ─────────────────────────────────────────────────────────────

/** Keys of Zustand state that are callable (setters/actions). */
type ZustandSetterKeys = {
  [K in keyof ZustandState]: ZustandState[K] extends (...args: never[]) => unknown
    ? K
    : never
}[keyof ZustandState]

/** Infer parameter list of a Zustand setter. */
type SetterArgs<K extends ZustandSetterKeys> = ZustandState[K] extends (
  ...a: infer A
) => unknown
  ? A
  : never

// ─────────────────────────────────────────────────────────────
// dataEngine
// ─────────────────────────────────────────────────────────────

export const dataEngine = Object.freeze({
  /** Full snapshot of both stores — always fresh. */
  getState: createSnapshot,

  /**
   * Run a selector against both stores. Cache key is the selector function
   * itself + current state references — repeated calls short-circuit when
   * neither changes.
   *
   * Inline selectors won't benefit from the cache (new function each call).
   * Memoize selectors at module scope for the cache to kick in.
   */
  select: <T>(selector: Selector<T>): T => {
    const state = createSnapshot()
    if (import.meta.env.DEV) {
      const start = performance.now()
      const result = runSelectorWithCache(selector, state)
      const duration = performance.now() - start
      if (duration > 2) {
        console.warn(
          `[dataEngine] Slow selector (${duration.toFixed(2)}ms):`,
          selector.toString().slice(0, 120),
        )
      }
      return result
    }
    return runSelectorWithCache(selector, state)
  },

  /**
   * Call a Zustand setter by key. Type-safe arg inference from the setter's
   * signature. Prefer `actions.*` helpers — this is a low-level escape hatch.
   *
   * @example
   *   dataEngine.updateZustand('setCompany', { name: 'Acme' })
   *   dataEngine.updateZustand('setActiveTab', 'sigma')
   */
  updateZustand: <K extends ZustandSetterKeys>(
    key: K,
    ...args: SetterArgs<K>
  ): void => {
    const setter = useAppStore.getState()[key]
    if (typeof setter !== 'function') {
      console.error(`[dataEngine] "${String(key)}" is not a Zustand setter`)
      return
    }
    Reflect.apply(setter, undefined, args)
  },

  /** Bound Redux dispatch — low-level. */
  dispatchRedux: store.dispatch,

  // ─────────────────────────────────────────────────────────
  // Convenience actions
  // ─────────────────────────────────────────────────────────

  actions: {
    // -- Company (Zustand) --
    company: {
      update: (data: Partial<ZustandState['company']>) => {
        useAppStore.getState().setCompany(data)
      },
      reset: () => {
        useAppStore.getState().resetCompany()
      },
      resetToDemo: () => {
        useAppStore.getState().resetToDemo()
      },
    },

    // -- UI (Zustand) --
    ui: {
      setTheme: (theme: ZustandState['theme']) => {
        useAppStore.getState().setUI({ theme })
      },
      setActiveTab: (tab: ZustandState['activeTab']) => {
        useAppStore.getState().setActiveTab(tab)
      },
      setShowApp: (v: boolean) => {
        useAppStore.getState().setShowApp(v)
      },
      setShowCompanySetup: (v: boolean) => {
        useAppStore.getState().setShowCompanySetup(v)
      },
    },

    // -- Modules (Redux) —
    modules: {
      // FMEA
      addFMEA: addFMEARow,
      updateFMEA: updateFMEARow,
      deleteFMEA: deleteFMEARow,
      setFMEA,
      // DMAIC
      addDMAIC: addDMAICTask,
      updateDMAIC: updateDMAICTask,
      deleteDMAIC: deleteDMAICTask,
      setDMAIC,
      // SPC
      addSPC: addSPCPoint,
      updateSPC: updateSPCPoint,
      deleteSPC: deleteSPCPoint,
      setSPC,
      // Pareto
      addPareto: addParetoItem,
      updatePareto: updateParetoItem,
      deletePareto: deleteParetoItem,
      setPareto,
      // Root Cause
      addRootCause: addRootCauseNode,
      updateRootCause: updateRootCauseNode,
      deleteRootCause: deleteRootCauseNode,
      setRootCause,
      toggleNodeVerified,
      // Meta
      clearError: clearModuleError,
      clearAll: clearAllModules,
      loadAll: loadModuleData,
      save: saveModuleData,
    },
  },

  /** Convenience alias for `actions.company.update`. */
  updateCompany: (data: Partial<ZustandState['company']>) => {
    useAppStore.getState().setCompany(data)
  },

  // ─────────────────────────────────────────────────────────
  // Subscriptions
  // ─────────────────────────────────────────────────────────

  /**
   * Subscribe to changes in either store. Listener fires on any state change
   * from Redux OR Zustand. Errors in the listener are logged, not thrown —
   * a buggy subscriber won't break other subscribers.
   */
  subscribe: (
    listener: (current: GlobalState, previous: GlobalState) => void,
    options?: { fireImmediately?: boolean },
  ): (() => void) => {
    let lastState = createSnapshot()

    const emit = () => {
      const current = createSnapshot()
      try {
        listener(current, lastState)
      } catch (err) {
        console.error('[dataEngine] subscriber threw:', err)
      }
      lastState = current
    }

    const unsubRedux = store.subscribe(emit)
    const unsubZustand = useAppStore.subscribe(emit)

    if (options?.fireImmediately) emit()

    return () => {
      unsubRedux()
      unsubZustand()
    }
  },

  /**
   * Subscribe to a derived slice. Listener only fires when the selector's
   * output actually changes (Object.is for primitives/references, or shallow
   * compare for objects if `shallow: true`).
   *
   * Use this instead of `subscribe` when you care about one specific value.
   */
  subscribeSlice: <T>(
    selector: Selector<T>,
    listener: (current: T, previous: T) => void,
    options?: { fireImmediately?: boolean; shallow?: boolean },
  ): (() => void) => {
    const compare = options?.shallow ? shallowEqual : Object.is
    let lastValue = runSelectorWithCache(selector, createSnapshot())

    const check = () => {
      const current = runSelectorWithCache(selector, createSnapshot())
      if (!compare(current, lastValue)) {
        try {
          listener(current, lastValue)
        } catch (err) {
          console.error('[dataEngine] slice subscriber threw:', err)
        }
        lastValue = current
      }
    }

    const unsubRedux = store.subscribe(check)
    const unsubZustand = useAppStore.subscribe(check)

    if (options?.fireImmediately) {
      try {
        listener(lastValue, lastValue)
      } catch (err) {
        console.error('[dataEngine] slice subscriber threw:', err)
      }
    }

    return () => {
      unsubRedux()
      unsubZustand()
    }
  },

  // ─────────────────────────────────────────────────────────
  // Batch (no-op placeholder — future: React.startTransition)
  // ─────────────────────────────────────────────────────────

  batch: (fn: () => void): void => {
    fn()
  },

  // ─────────────────────────────────────────────────────────
  // Reset
  // ─────────────────────────────────────────────────────────

  /**
   * Reset both stores to defaults. Preserves Redux hydration state so the
   * UI doesn't flash skeletons (Redux keeps `hydrated: true`).
   */
  resetAll: (): void => {
    store.dispatch(clearAllModules())
    useAppStore.getState().reset()
    if (import.meta.env.DEV) {
      console.log(
        '%c[dataEngine] all stores reset',
        'color:#00FF9C;font-weight:bold',
      )
    }
  },

  /**
   * Full wipe — resets both stores AND clears persisted data (IDB + localStorage).
   * Use for "logout" or "wipe my data" flows.
   */
  wipeAll: async (): Promise<void> => {
    store.dispatch(clearAllModules())
    useAppStore.getState().reset()

    await Promise.allSettled([
      clearPersisted(),
      clearAllStorage(),
    ])

    if (import.meta.env.DEV) {
      console.log(
        '%c[dataEngine] stores + persistence wiped',
        'color:#00FF9C;font-weight:bold',
      )
    }
  },

  /** Raw store handles — for advanced integrations / tests. */
  getRawStores: () => ({
    redux: store,
    zustand: useAppStore,
  }),
} as const)

// ─────────────────────────────────────────────────────────────
// Convenience selectors
// ─────────────────────────────────────────────────────────────

export const selectRedux = <T>(selector: (state: ReduxState) => T): T =>
  dataEngine.select((s) => selector(s.redux))

export const selectZustand = <T>(selector: (state: ZustandState) => T): T =>
  dataEngine.select((s) => selector(s.zustand))

// ─────────────────────────────────────────────────────────────
// Dev diagnostics
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __dataEngine?: {
      dump: () => GlobalState
      reset: () => void
      wipe: () => Promise<void>
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__dataEngine = {
    dump: () => dataEngine.getState(),
    reset: () => dataEngine.resetAll(),
    wipe: () => dataEngine.wipeAll(),
  }
}

export type { ReduxState, ZustandState }
