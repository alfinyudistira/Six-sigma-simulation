/**
 * ============================================================================
 * AURORA/OS v2.0 — MODULE SLICE
 * Entity management + persistence for FMEA / DMAIC / SPC / Pareto / RootCause
 * ============================================================================
 */

import {
  createSlice,
  createAsyncThunk,
  createEntityAdapter,
  type EntityState,
  type PayloadAction,
} from '@reduxjs/toolkit'
import { persist, retrieve } from '@/lib/storage'

// ─────────────────────────────────────────────────────────────
// Entity types
// ─────────────────────────────────────────────────────────────

export interface FMEARow {
  id: string
  process: string
  failureMode: string
  effect: string
  cause: string
  severity: number
  occurrence: number
  detection: number
  rpn: number
  action: string
  owner: string
  dueDate: string
  status: 'open' | 'in-progress' | 'closed'
}

export type DMAICPhase = 'define' | 'measure' | 'analyze' | 'improve' | 'control'
export type DMAICStatus = 'not-started' | 'in-progress' | 'complete' | 'blocked'

export interface DMAICTask {
  id: string
  phase: DMAICPhase
  task: string
  owner: string
  dueDate: string
  status: DMAICStatus
  notes: string
}

export interface SPCPoint {
  id: string
  label: string
  value: number
  timestamp: string
  note?: string
}

export interface ParetoItem {
  id: string
  category: string
  count: number
  cost?: number
  color?: string
}

export interface RootCauseNode {
  id: string
  text: string
  parentId: string | null
  category?: string
  verified: boolean
}

// ─────────────────────────────────────────────────────────────
// Adapters
// ─────────────────────────────────────────────────────────────

const fmeaAdapter = createEntityAdapter<FMEARow>()
const dmaicAdapter = createEntityAdapter<DMAICTask>()
const spcAdapter = createEntityAdapter<SPCPoint>()
const paretoAdapter = createEntityAdapter<ParetoItem>()
const rootCauseAdapter = createEntityAdapter<RootCauseNode>()

// ─────────────────────────────────────────────────────────────
// Storage schema
// ─────────────────────────────────────────────────────────────

const STORAGE_KEYS = {
  fmea: 'fmea_rows',
  dmaic: 'dmaic_tasks',
  spc: 'spc_points',
  pareto: 'pareto_items',
  rootCause: 'rootcause_nodes',
} as const

type ModuleKey = keyof typeof STORAGE_KEYS

// ─────────────────────────────────────────────────────────────
// State
// ─────────────────────────────────────────────────────────────

export interface ModuleState {
  fmea: EntityState<FMEARow, string>
  dmaic: EntityState<DMAICTask, string>
  spc: EntityState<SPCPoint, string>
  pareto: EntityState<ParetoItem, string>
  rootCause: EntityState<RootCauseNode, string>
  /** Global hydration flag — true once loadModuleData settles (success OR failure). */
  hydrated: boolean
  /** Per-slice hydration timestamp — enables granular skeleton per panel. */
  hydratedAt: Partial<Record<ModuleKey, number>>
  /** Per-slice "currently saving" flag — enables per-panel spinner. */
  saving: Partial<Record<ModuleKey, boolean>>
  /** Last error message (load or save). `null` when clean. */
  error: string | null
}

const initialState: ModuleState = {
  fmea: fmeaAdapter.getInitialState(),
  dmaic: dmaicAdapter.getInitialState(),
  spc: spcAdapter.getInitialState(),
  pareto: paretoAdapter.getInitialState(),
  rootCause: rootCauseAdapter.getInitialState(),
  hydrated: false,
  hydratedAt: {},
  saving: {},
  error: null,
}

// ─────────────────────────────────────────────────────────────
// Type guards — defend against corrupt IndexedDB data
// ─────────────────────────────────────────────────────────────

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null
}
function isStr(v: unknown): v is string {
  return typeof v === 'string'
}
function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

function isFMEARow(v: unknown): v is FMEARow {
  if (!isRecord(v)) return false
  return (
    isStr(v.id) &&
    isStr(v.process) &&
    isStr(v.failureMode) &&
    isStr(v.effect) &&
    isStr(v.cause) &&
    isNum(v.severity) &&
    isNum(v.occurrence) &&
    isNum(v.detection) &&
    isNum(v.rpn) &&
    isStr(v.action) &&
    isStr(v.owner) &&
    isStr(v.dueDate) &&
    (v.status === 'open' || v.status === 'in-progress' || v.status === 'closed')
  )
}

function isDMAICTask(v: unknown): v is DMAICTask {
  if (!isRecord(v)) return false
  return (
    isStr(v.id) &&
    (v.phase === 'define' ||
      v.phase === 'measure' ||
      v.phase === 'analyze' ||
      v.phase === 'improve' ||
      v.phase === 'control') &&
    isStr(v.task) &&
    isStr(v.owner) &&
    isStr(v.dueDate) &&
    (v.status === 'not-started' ||
      v.status === 'in-progress' ||
      v.status === 'complete' ||
      v.status === 'blocked') &&
    isStr(v.notes)
  )
}

function isSPCPoint(v: unknown): v is SPCPoint {
  if (!isRecord(v)) return false
  return (
    isStr(v.id) &&
    isStr(v.label) &&
    isNum(v.value) &&
    isStr(v.timestamp) &&
    (v.note === undefined || isStr(v.note))
  )
}

function isParetoItem(v: unknown): v is ParetoItem {
  if (!isRecord(v)) return false
  return (
    isStr(v.id) &&
    isStr(v.category) &&
    isNum(v.count) &&
    (v.cost === undefined || isNum(v.cost)) &&
    (v.color === undefined || isStr(v.color))
  )
}

function isRootCauseNode(v: unknown): v is RootCauseNode {
  if (!isRecord(v)) return false
  return (
    isStr(v.id) &&
    isStr(v.text) &&
    (v.parentId === null || isStr(v.parentId)) &&
    (v.category === undefined || isStr(v.category)) &&
    typeof v.verified === 'boolean'
  )
}

/**
 * Validate an unknown value from storage. Drops invalid rows with a warning
 * instead of crashing the whole panel — one bad row shouldn't kill the app.
 */
function validateArray<T>(
  value: unknown,
  guard: (v: unknown) => v is T,
  label: string,
): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const valid: T[] = []
  let dropped = 0
  for (const item of value) {
    if (guard(item)) valid.push(item)
    else dropped++
  }
  if (dropped > 0) {
    console.warn(`[moduleSlice] dropped ${dropped} invalid ${label} row(s) on load`)
  }
  return valid
}

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

/**
 * Extract entities in `ids` order — preserves insertion order across
 * save→reload cycles. `Object.values(slice.entities)` would shuffle them.
 */
function getOrderedItems<T>(slice: EntityState<T, string>): T[] {
  const out: T[] = []
  for (const id of slice.ids) {
    const item = slice.entities[id]
    if (item) out.push(item)
  }
  return out
}

// ─────────────────────────────────────────────────────────────
// Thunks
// ─────────────────────────────────────────────────────────────

export interface LoadedModules {
  fmea?: FMEARow[]
  dmaic?: DMAICTask[]
  spc?: SPCPoint[]
  pareto?: ParetoItem[]
  rootCause?: RootCauseNode[]
}

type WithModules = { modules: ModuleState }

export const loadModuleData = createAsyncThunk<
  LoadedModules,
  void,
  { rejectValue: string }
>('modules/load', async (_, { rejectWithValue }) => {
  try {
    const entries = await Promise.all(
      (Object.entries(STORAGE_KEYS) as [ModuleKey, string][]).map(
        async ([key, storageKey]) => {
          try {
            const raw = await retrieve<unknown>(storageKey)
            return [key, raw] as const
          } catch (err) {
            console.warn(`[moduleSlice] Failed to load ${key}`, err)
            return [key, undefined] as const
          }
        },
      ),
    )

    const payload: LoadedModules = {}
    for (const [key, raw] of entries) {
      switch (key) {
        case 'fmea':
          payload.fmea = validateArray(raw, isFMEARow, 'fmea')
          break
        case 'dmaic':
          payload.dmaic = validateArray(raw, isDMAICTask, 'dmaic')
          break
        case 'spc':
          payload.spc = validateArray(raw, isSPCPoint, 'spc')
          break
        case 'pareto':
          payload.pareto = validateArray(raw, isParetoItem, 'pareto')
          break
        case 'rootCause':
          payload.rootCause = validateArray(raw, isRootCauseNode, 'rootCause')
          break
      }
    }
    return payload
  } catch (err) {
    return rejectWithValue(
      err instanceof Error ? err.message : 'Failed to load modules',
    )
  }
})

export const saveModuleData = createAsyncThunk<
  ModuleKey,
  ModuleKey,
  { state: WithModules; rejectValue: string }
>('modules/save', async (key, { getState, rejectWithValue }) => {
  try {
    const slice = getState().modules[key]
    // Safe cast: all STORAGE_KEYS map to EntityState<SomeRow, string>.
    const items = getOrderedItems(slice as EntityState<unknown, string>)
    await persist(STORAGE_KEYS[key], items)
    return key
  } catch (err) {
    return rejectWithValue(
      err instanceof Error ? err.message : `Failed to save ${key}`,
    )
  }
})

// ─────────────────────────────────────────────────────────────
// Slice
// ─────────────────────────────────────────────────────────────

const moduleSlice = createSlice({
  name: 'modules',
  initialState,
  reducers: {
    // ---- FMEA ----
    addFMEARow: (state, action: PayloadAction<FMEARow>) => {
      fmeaAdapter.addOne(state.fmea, action.payload)
    },
    updateFMEARow: (state, action: PayloadAction<FMEARow>) => {
      fmeaAdapter.upsertOne(state.fmea, action.payload)
    },
    deleteFMEARow: (state, action: PayloadAction<string>) => {
      fmeaAdapter.removeOne(state.fmea, action.payload)
    },
    setFMEA: (state, action: PayloadAction<FMEARow[]>) => {
      fmeaAdapter.setAll(state.fmea, action.payload)
    },

    // ---- DMAIC ----
    addDMAICTask: (state, action: PayloadAction<DMAICTask>) => {
      dmaicAdapter.addOne(state.dmaic, action.payload)
    },
    updateDMAICTask: (state, action: PayloadAction<DMAICTask>) => {
      dmaicAdapter.upsertOne(state.dmaic, action.payload)
    },
    deleteDMAICTask: (state, action: PayloadAction<string>) => {
      dmaicAdapter.removeOne(state.dmaic, action.payload)
    },
    setDMAIC: (state, action: PayloadAction<DMAICTask[]>) => {
      dmaicAdapter.setAll(state.dmaic, action.payload)
    },

    // ---- SPC ----
    addSPCPoint: (state, action: PayloadAction<SPCPoint>) => {
      spcAdapter.addOne(state.spc, action.payload)
    },
    updateSPCPoint: (state, action: PayloadAction<SPCPoint>) => {
      spcAdapter.upsertOne(state.spc, action.payload)
    },
    deleteSPCPoint: (state, action: PayloadAction<string>) => {
      spcAdapter.removeOne(state.spc, action.payload)
    },
    setSPC: (state, action: PayloadAction<SPCPoint[]>) => {
      spcAdapter.setAll(state.spc, action.payload)
    },

    // ---- Pareto ----
    addParetoItem: (state, action: PayloadAction<ParetoItem>) => {
      paretoAdapter.addOne(state.pareto, action.payload)
    },
    updateParetoItem: (state, action: PayloadAction<ParetoItem>) => {
      paretoAdapter.upsertOne(state.pareto, action.payload)
    },
    deleteParetoItem: (state, action: PayloadAction<string>) => {
      paretoAdapter.removeOne(state.pareto, action.payload)
    },
    setPareto: (state, action: PayloadAction<ParetoItem[]>) => {
      paretoAdapter.setAll(state.pareto, action.payload)
    },

    // ---- Root Cause ----
    addRootCauseNode: (state, action: PayloadAction<RootCauseNode>) => {
      rootCauseAdapter.addOne(state.rootCause, action.payload)
    },
    updateRootCauseNode: (state, action: PayloadAction<RootCauseNode>) => {
      rootCauseAdapter.upsertOne(state.rootCause, action.payload)
    },
    deleteRootCauseNode: (state, action: PayloadAction<string>) => {
      rootCauseAdapter.removeOne(state.rootCause, action.payload)
    },
    setRootCause: (state, action: PayloadAction<RootCauseNode[]>) => {
      rootCauseAdapter.setAll(state.rootCause, action.payload)
    },
    toggleNodeVerified: (state, action: PayloadAction<string>) => {
      const node = state.rootCause.entities[action.payload]
      if (node) node.verified = !node.verified
    },

    // ---- Meta ----
    markHydrated: (state) => {
      state.hydrated = true
    },
    /**
     * Reset all module data — but KEEP hydrated=true so the UI doesn't
     * flash a skeleton after the user clears their data.
     */
    clearAllModules: () => ({
      ...initialState,
      hydrated: true,
      hydratedAt: {},
      saving: {},
      error: null,
    }),
    clearError: (state) => {
      state.error = null
    },
  },
  extraReducers: (builder) => {
    builder
      // ---- load ----
      .addCase(loadModuleData.pending, (state) => {
        state.error = null
      })
      .addCase(loadModuleData.fulfilled, (state, action) => {
        const p = action.payload
        const now = Date.now()

        if (p.fmea) {
          fmeaAdapter.setAll(state.fmea, p.fmea)
          state.hydratedAt.fmea = now
        }
        if (p.dmaic) {
          dmaicAdapter.setAll(state.dmaic, p.dmaic)
          state.hydratedAt.dmaic = now
        }
        if (p.spc) {
          spcAdapter.setAll(state.spc, p.spc)
          state.hydratedAt.spc = now
        }
        if (p.pareto) {
          paretoAdapter.setAll(state.pareto, p.pareto)
          state.hydratedAt.pareto = now
        }
        if (p.rootCause) {
          rootCauseAdapter.setAll(state.rootCause, p.rootCause)
          state.hydratedAt.rootCause = now
        }

        state.hydrated = true
      })
      .addCase(loadModuleData.rejected, (state, action) => {
        // CRITICAL: mark hydrated even on failure — otherwise UI is stuck
        // showing a skeleton forever with no way to recover.
        state.hydrated = true
        state.error =
          action.payload ?? action.error.message ?? 'Failed to load modules'
      })

      // ---- save ----
      .addCase(saveModuleData.pending, (state, action) => {
        state.saving[action.meta.arg] = true
      })
      .addCase(saveModuleData.fulfilled, (state, action) => {
        state.saving[action.meta.arg] = false
      })
      .addCase(saveModuleData.rejected, (state, action) => {
        state.saving[action.meta.arg] = false
        state.error =
          action.payload ?? action.error.message ?? 'Failed to save module'
      })
  },
})

// ─────────────────────────────────────────────────────────────
// Actions
// ─────────────────────────────────────────────────────────────

export const {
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
  markHydrated,
  clearAllModules,
  clearError,
} = moduleSlice.actions

export default moduleSlice.reducer

// ─────────────────────────────────────────────────────────────
// Entity selectors (typed + memoized by RTK internally)
// ─────────────────────────────────────────────────────────────

export const fmeaSelectors = fmeaAdapter.getSelectors(
  (state: WithModules) => state.modules.fmea,
)
export const dmaicSelectors = dmaicAdapter.getSelectors(
  (state: WithModules) => state.modules.dmaic,
)
export const spcSelectors = spcAdapter.getSelectors(
  (state: WithModules) => state.modules.spc,
)
export const paretoSelectors = paretoAdapter.getSelectors(
  (state: WithModules) => state.modules.pareto,
)
export const rootCauseSelectors = rootCauseAdapter.getSelectors(
  (state: WithModules) => state.modules.rootCause,
)

// ─────────────────────────────────────────────────────────────
// Meta selectors
// ─────────────────────────────────────────────────────────────

export const selectIsHydrated = (state: WithModules): boolean =>
  state.modules.hydrated

/** Whether a specific slice has been hydrated (for per-panel skeletons). */
export const selectIsSliceHydrated = (
  state: WithModules,
  key: ModuleKey,
): boolean => state.modules.hydratedAt[key] !== undefined

/** Whether a specific slice is currently saving (for per-panel spinner). */
export const selectIsSaving = (
  state: WithModules,
  key: ModuleKey,
): boolean => state.modules.saving[key] === true

export const selectModuleError = (state: WithModules): string | null =>
  state.modules.error

/** 0..1 hydration progress — useful for a boot progress bar. */
export const selectHydrationProgress = (state: WithModules): number => {
  const total = Object.keys(STORAGE_KEYS).length
  const done = Object.keys(state.modules.hydratedAt).length
  return total === 0 ? 1 : done / total
}

// ─────────────────────────────────────────────────────────────
// Debounced persistence helper
// ─────────────────────────────────────────────────────────────

const saveTimers = new Map<ModuleKey, ReturnType<typeof setTimeout>>()

/**
 * Fire-and-forget debounced save. Rapid mutations to a slice collapse into
 * a single IDB write — avoids thrashing the storage on every keystroke.
 *
 * @example
 *   const dispatch = useAppDispatch()
 *   // after mutating fmea rows:
 *   persistDebounced(dispatch, 'fmea')
 */
export function persistDebounced(
  dispatch: (action: ReturnType<typeof saveModuleData>) => unknown,
  key: ModuleKey,
  delayMs = 400,
): void {
  const existing = saveTimers.get(key)
  if (existing) clearTimeout(existing)

  const timer = setTimeout(() => {
    saveTimers.delete(key)
    void dispatch(saveModuleData(key))
  }, delayMs)

  saveTimers.set(key, timer)
}

// ─────────────────────────────────────────────────────────────
// Public types
// ─────────────────────────────────────────────────────────────

export type { ModuleKey }
