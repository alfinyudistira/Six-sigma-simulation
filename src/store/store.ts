/**
 * ============================================================================
 * AURORA/OS v2.0 — REDUX STORE
 * Single source of truth for module data (FMEA, DMAIC, SPC, Pareto, RootCause)
 * ============================================================================
 */

import {
  configureStore,
  combineReducers,
  type Middleware,
} from '@reduxjs/toolkit'
import {
  useDispatch,
  useSelector,
  useStore,
  type TypedUseSelectorHook,
} from 'react-redux'
import { enableMapSet } from 'immer'

import moduleReducer, {
  clearAllModules,
  type ModuleState,
} from './moduleSlice'

enableMapSet()

// ─────────────────────────────────────────────────────────────
// Root reducer
// ─────────────────────────────────────────────────────────────

const rootReducer = combineReducers({
  modules: moduleReducer,
})

// ─────────────────────────────────────────────────────────────
// Middlewares
// ─────────────────────────────────────────────────────────────

/** Dev-only: warn when an action takes longer than one frame (16ms @60fps). */
const performanceMiddleware: Middleware = () => (next) => (action: unknown) => {
  if (!import.meta.env.DEV) return next(action)

  const t0 = performance.now()
  const result = next(action)
  const dt = performance.now() - t0

  if (dt > 16) {
    const type =
      typeof action === 'object' && action !== null && 'type' in action
        ? String((action as { type: unknown }).type)
        : 'unknown'
    console.warn(`[redux] slow action: ${type} (${dt.toFixed(2)}ms)`)
  }
  return result
}

/** Surface reducer exceptions with the offending action for easier debugging. */
const errorMiddleware: Middleware = () => (next) => (action) => {
  try {
    return next(action)
  } catch (err) {
    console.error('[redux] reducer threw:', err, '\naction:', action)
    throw err
  }
}

// ─────────────────────────────────────────────────────────────
// Store
// ─────────────────────────────────────────────────────────────

export const store = configureStore({
  reducer: rootReducer,
  middleware: (getDefault) =>
    getDefault({
      serializableCheck: {
        // Persist results are plain arrays of entities — serializable.
        ignoredActions: ['modules/load/fulfilled', 'modules/save/fulfilled'],
      },
      immutableCheck: { warnAfter: 32 },
    }).concat(performanceMiddleware, errorMiddleware),
  devTools: import.meta.env.DEV
    ? {
        name: 'Aurora/OS — Redux',
        trace: true,
        traceLimit: 50,
      }
    : false,
})

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch

/** Reusable thunk config for async thunks in this store. */
export type AppThunkConfig = {
  state: RootState
  dispatch: AppDispatch
  rejectValue: string
}

// ─────────────────────────────────────────────────────────────
// Typed hooks
// ─────────────────────────────────────────────────────────────

export const useAppDispatch: () => AppDispatch = useDispatch
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector

/**
 * Named `useReduxStore` (not `useAppStore`) to avoid colliding with
 * Zustand's `useAppStore` — a real bug from an earlier version.
 */
export const useReduxStore = () => useStore<RootState>()

// ─────────────────────────────────────────────────────────────
// Non-React access
// ─────────────────────────────────────────────────────────────

export const getState = store.getState
export const dispatch = store.dispatch

// ─────────────────────────────────────────────────────────────
// Global actions & selectors
// ─────────────────────────────────────────────────────────────

/**
 * Wipe all module data. Keeps `hydrated: true` so UI doesn't flash a skeleton
 * — the user just emptied the data, they didn't reload the app.
 */
export function resetStore(): void {
  store.dispatch(clearAllModules())
}

export const selectModules = (state: RootState): ModuleState => state.modules
export const selectModulesHydrated = (state: RootState): boolean =>
  state.modules.hydrated
export const selectModulesError = (state: RootState): string | null =>
  state.modules.error

// ─────────────────────────────────────────────────────────────
// Dev invariants
// ─────────────────────────────────────────────────────────────

if (import.meta.env.DEV) {
  store.subscribe(() => {
    const { modules } = store.getState()
    if (modules.error) {
      console.warn('[redux] modules.error set:', modules.error)
    }
  })
}

// ─────────────────────────────────────────────────────────────
// Alias for cross-module type sharing
// ─────────────────────────────────────────────────────────────

export type { RootState as ReduxRootState }
