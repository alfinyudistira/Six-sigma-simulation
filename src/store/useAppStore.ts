/**
 * ============================================================================
 * AURORA/OS v2.0 — APP STORE (Zustand)
 * UI state, company profile, and cross-persistence (localStorage + IDB)
 * ============================================================================
 */

import { create } from 'zustand'
import {
  persist,
  createJSONStorage,
  devtools,
  type StateStorage,
} from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'
import { persist as idbPersist, retrieve } from '@/lib/storage'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface CompanyProfile {
  name: string
  dept: string
  industry: string
  country: string
  teamSize: number
  processName: string
  processUnit: string
  baselineMean: number
  baselineStdDev: number
  target: number
  usl: number
  lsl: number
  currency: string
  laborRate: number
  monthlyVolume: number
  customerLTV: number
  slaTarget: number
  isPulseDigital: boolean
  lastModified: number
  createdAt: number
}

export type TabId =
  | 'overview'
  | 'sigma'
  | 'dmaic'
  | 'fmea'
  | 'copq'
  | 'spc'
  | 'pareto'
  | 'rootcause'
  | 'triage'
  | 'universal'
  | 'ops'
  | 'settings'

export type Theme = 'dark' | 'light' | 'system'

export interface AppState {
  company: CompanyProfile
  activeTab: TabId
  showApp: boolean
  showCompanySetup: boolean
  savedFlash: boolean
  theme: Theme

  // --- setters ---
  setCompany: (partial: Partial<CompanyProfile>, opts?: { markCustom?: boolean }) => void
  resetCompany: () => void
  resetToDemo: () => void
  setActiveTab: (tab: TabId) => void
  setShowApp: (v: boolean) => void
  setShowCompanySetup: (v: boolean) => void
  setUI: (
    partial: Partial<Pick<AppState, 'showApp' | 'showCompanySetup' | 'savedFlash' | 'theme'>>,
  ) => void
  flashSaved: () => void
  reset: () => void
}

// ─────────────────────────────────────────────────────────────
// Constants (exported for tests / migration)
// ─────────────────────────────────────────────────────────────

export const PERSIST_KEY = 'aurora-os-v4' as const
export const PERSIST_VERSION = 4 as const
export const IDB_KEY_COMPANY = 'company_profile' as const

// ─────────────────────────────────────────────────────────────
// Default / Demo profiles
// ─────────────────────────────────────────────────────────────

const initNow = Date.now()

/** Blank company — used by `resetCompany()` (not to be confused with demo). */
export const BLANK_COMPANY: Readonly<CompanyProfile> = Object.freeze({
  name: '',
  dept: '',
  industry: 'Other',
  country: '',
  teamSize: 10,
  processName: '',
  processUnit: 'hrs',
  baselineMean: 0,
  baselineStdDev: 1,
  target: 0,
  usl: 0,
  lsl: 0,
  currency: 'USD',
  laborRate: 0,
  monthlyVolume: 0,
  customerLTV: 0,
  slaTarget: 0,
  isPulseDigital: false,
  lastModified: initNow,
  createdAt: initNow,
})

/** Demo company — used as initial state & by `resetToDemo()`. */
export const DEMO_COMPANY: Readonly<CompanyProfile> = Object.freeze({
  name: 'Pulse Digital',
  dept: 'Technical Support',
  industry: 'IT / Tech Support',
  country: 'Indonesia',
  teamSize: 27,
  processName: 'Customer Complaint Resolution',
  processUnit: 'hrs',
  baselineMean: 72.1,
  baselineStdDev: 17.4,
  target: 48,
  usl: 96,
  lsl: 0,
  currency: 'USD',
  laborRate: 45,
  monthlyVolume: 295,
  customerLTV: 3200,
  slaTarget: 48,
  isPulseDigital: true,
  lastModified: initNow,
  createdAt: initNow,
})

// ─────────────────────────────────────────────────────────────
// Options for form controls
// ─────────────────────────────────────────────────────────────

export const INDUSTRY_OPTIONS = [
  'IT / Tech Support',
  'Manufacturing',
  'Healthcare',
  'Financial Services',
  'Retail / E-Commerce',
  'Logistics & Supply Chain',
  'HR / People Ops',
  'Customer Service',
  'Food & Beverage',
  'Construction',
  'Education',
  'Other',
] as const

export const CURRENCY_OPTIONS = [
  'USD',
  'IDR',
  'EUR',
  'GBP',
  'SGD',
  'AUD',
  'JPY',
  'MYR',
] as const

/** Field labels/units for UI (settings page) — single source of truth. */
export const COMPANY_FIELD_META = {
  name: { label: 'Company name', kind: 'text' },
  dept: { label: 'Department', kind: 'text' },
  industry: { label: 'Industry', kind: 'select' },
  country: { label: 'Country', kind: 'text' },
  teamSize: { label: 'Team size', kind: 'number', unit: 'people' },
  processName: { label: 'Process name', kind: 'text' },
  processUnit: { label: 'Process unit', kind: 'text', unit: 'hrs/min/etc.' },
  baselineMean: { label: 'Baseline mean', kind: 'number' },
  baselineStdDev: { label: 'Baseline std dev', kind: 'number' },
  target: { label: 'Target', kind: 'number' },
  usl: { label: 'USL', kind: 'number' },
  lsl: { label: 'LSL', kind: 'number' },
  currency: { label: 'Currency', kind: 'select' },
  laborRate: { label: 'Labor rate', kind: 'number', unit: '/hr' },
  monthlyVolume: { label: 'Monthly volume', kind: 'number' },
  customerLTV: { label: 'Customer LTV', kind: 'number' },
  slaTarget: { label: 'SLA target', kind: 'number' },
} as const satisfies Partial<Record<keyof CompanyProfile, { label: string; kind: string; unit?: string }>>

// ─────────────────────────────────────────────────────────────
// Validators
// ─────────────────────────────────────────────────────────────

export const COMPANY_VALIDATORS = {
  name: (v: string): boolean => v.trim().length >= 2 && v.trim().length <= 100,
  teamSize: (v: number): boolean =>
    Number.isFinite(v) && v > 0 && v <= 100000,
  baselineStdDev: (v: number): boolean => Number.isFinite(v) && v > 0,
  laborRate: (v: number): boolean => Number.isFinite(v) && v >= 0,
} as const

// ─────────────────────────────────────────────────────────────
// Type guards (schema validation on load from IDB)
// ─────────────────────────────────────────────────────────────

function isStr(v: unknown): v is string {
  return typeof v === 'string'
}
function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}
function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean'
}

/** Validate + repair a partial CompanyProfile from storage. Returns null if core fields are unusable. */
function sanitizeCompany(raw: unknown): Partial<CompanyProfile> | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>

  const out: Partial<CompanyProfile> = {}
  let validCount = 0

  // strings
  const strFields: (keyof CompanyProfile)[] = [
    'name',
    'dept',
    'industry',
    'country',
    'processName',
    'processUnit',
    'currency',
  ]
  for (const k of strFields) {
    if (isStr(r[k])) {
      ;(out as Record<string, unknown>)[k] = r[k]
      validCount++
    }
  }

  // numbers
  const numFields: (keyof CompanyProfile)[] = [
    'teamSize',
    'baselineMean',
    'baselineStdDev',
    'target',
    'usl',
    'lsl',
    'laborRate',
    'monthlyVolume',
    'customerLTV',
    'slaTarget',
    'lastModified',
    'createdAt',
  ]
  for (const k of numFields) {
    if (isNum(r[k])) {
      ;(out as Record<string, unknown>)[k] = r[k]
      validCount++
    }
  }

  // booleans
  if (isBool(r.isPulseDigital)) {
    out.isPulseDigital = r.isPulseDigital
    validCount++
  }

  // Reject if almost everything is invalid (probably not a CompanyProfile)
  if (validCount < 3) return null
  return out
}

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

function safeMergeCompany(
  base: CompanyProfile,
  partial: Partial<CompanyProfile>,
  markCustom: boolean,
): CompanyProfile {
  return {
    ...base,
    ...partial,
    // If caller didn't explicitly pass isPulseDigital AND markCustom=true,
    // we treat this as "user edited → no longer demo".
    isPulseDigital:
      partial.isPulseDigital ?? (markCustom ? false : base.isPulseDigital),
    lastModified: Date.now(),
  }
}

/** Debounced IDB write — collapses rapid setCompany calls into one write. */
let idbTimer: ReturnType<typeof setTimeout> | null = null
function schedulePersistCompany(company: CompanyProfile, delayMs = 400): void {
  if (idbTimer) clearTimeout(idbTimer)
  idbTimer = setTimeout(() => {
    idbTimer = null
    void idbPersist(IDB_KEY_COMPANY, company).catch((err) => {
      console.warn('[useAppStore] Failed to persist company to IDB', err)
    })
  }, delayMs)
}

let savedFlashTimer: ReturnType<typeof setTimeout> | null = null
function clearAllTimers(): void {
  if (savedFlashTimer) {
    clearTimeout(savedFlashTimer)
    savedFlashTimer = null
  }
  if (idbTimer) {
    clearTimeout(idbTimer)
    idbTimer = null
  }
}

// ─────────────────────────────────────────────────────────────
// Store
// ─────────────────────────────────────────────────────────────

export const useAppStore = create<AppState>()(
  devtools(
    persist(
      (set, get) => {
        const applyCompany = (
          company: CompanyProfile,
          persistIdb: boolean,
        ) => {
          set({ company })
          if (persistIdb) schedulePersistCompany(company)
        }

        const applyDemo = () => {
          const fresh: CompanyProfile = {
            ...DEMO_COMPANY,
            lastModified: Date.now(),
          }
          applyCompany(fresh, true)
        }

        const applyBlank = () => {
          const fresh: CompanyProfile = {
            ...BLANK_COMPANY,
            lastModified: Date.now(),
            createdAt: Date.now(),
          }
          applyCompany(fresh, true)
        }

        return {
          company: DEMO_COMPANY,
          activeTab: 'overview',
          showApp: false,
          showCompanySetup: false,
          savedFlash: false,
          theme: 'dark',

          setCompany: (partial, opts) => {
            const markCustom = opts?.markCustom ?? true
            const nextCompany = safeMergeCompany(
              get().company,
              partial,
              markCustom,
            )
            set({ company: nextCompany })
            schedulePersistCompany(nextCompany)
          },

          resetCompany: applyBlank,
          resetToDemo: applyDemo,

          setActiveTab: (tab) => set({ activeTab: tab }),
          setShowApp: (v) => set({ showApp: v }),
          setShowCompanySetup: (v) => set({ showCompanySetup: v }),
          setUI: (partial) => set(partial),

          flashSaved: () => {
            if (savedFlashTimer) clearTimeout(savedFlashTimer)
            set({ savedFlash: true })
            savedFlashTimer = setTimeout(() => {
              savedFlashTimer = null
              set({ savedFlash: false })
            }, 2000)
          },

          reset: () => {
            clearAllTimers()
            set({
              company: DEMO_COMPANY,
              activeTab: 'overview',
              showApp: false,
              showCompanySetup: false,
              savedFlash: false,
              theme: 'dark',
            })
          },
        }
      },
      {
        name: PERSIST_KEY,
        version: PERSIST_VERSION,
        storage: createJSONStorage(() => localStorage),
        partialize: (state) => ({
          company: state.company,
          activeTab: state.activeTab,
          theme: state.theme,
          showApp: state.showApp,
        }),
        /**
         * Migration scaffold. When you bump PERSIST_VERSION to 5,
         * implement the 4→5 path here. Currently no-op.
         */
        migrate: (persisted, version) => {
          if (version === PERSIST_VERSION) return persisted as Partial<AppState>
          if (import.meta.env.DEV) {
            console.info(
              `[useAppStore] migrating persist ${version} → ${PERSIST_VERSION}`,
            )
          }
          return persisted as Partial<AppState>
        },
      },
    ),
    { name: 'Aurora/OS App Store', enabled: import.meta.env.DEV },
  ),
)

// ─────────────────────────────────────────────────────────────
// Selectors + hooks (Zustand v5 — useShallow as function, not 2nd arg)
// ─────────────────────────────────────────────────────────────

export const appSelectors = {
  company: (state: AppState) => state.company,
  activeTab: (state: AppState) => state.activeTab,
  ui: (state: AppState) => ({
    showApp: state.showApp,
    showCompanySetup: state.showCompanySetup,
    savedFlash: state.savedFlash,
  }),
  theme: (state: AppState) => state.theme,
  /** Derived: user has modified company away from demo. */
  hasCustomCompany: (state: AppState) => !state.company.isPulseDigital,
}

export const useAppCompany = () =>
  useAppStore(useShallow(appSelectors.company))
export const useAppActiveTab = () => useAppStore(appSelectors.activeTab)
export const useAppUI = () => useAppStore(useShallow(appSelectors.ui))
export const useAppTheme = () => useAppStore(appSelectors.theme)
export const useHasCustomCompany = () =>
  useAppStore(appSelectors.hasCustomCompany)

// ─────────────────────────────────────────────────────────────
// Hydration from IndexedDB
// ─────────────────────────────────────────────────────────────

export type HydrateResult =
  | { ok: true; source: 'idb' | 'localStorage'; reason: string }
  | { ok: false; reason: string }

/**
 * Pull company profile from IDB and merge into Zustand.
 *
 * Resolution: whichever has the newer `lastModified` wins.
 *   - IDB newer → adopt IDB
 *   - localStorage newer → keep localStorage (skip)
 *   - IDB corrupt / missing → keep current
 */
export async function hydrateFromIDB(): Promise<HydrateResult> {
  try {
    const raw = await retrieve<unknown>(IDB_KEY_COMPANY)

    if (raw === undefined || raw === null) {
      return { ok: false, reason: 'no idb record' }
    }

    const sanitized = sanitizeCompany(raw)
    if (!sanitized) {
      console.warn('[useAppStore] IDB company record is corrupt — ignoring')
      return { ok: false, reason: 'corrupt idb record' }
    }

    const current = useAppStore.getState().company
    const storedModified = sanitized.lastModified ?? 0
    const currentModified = current.lastModified ?? 0

    if (storedModified < currentModified) {
      return { ok: false, reason: 'localStorage is newer' }
    }

    const mergedCompany: CompanyProfile = {
      ...DEMO_COMPANY,
      ...sanitized,
      // Explicit: don't accidentally inherit demo flag when custom data loads.
      isPulseDigital: sanitized.isPulseDigital ?? false,
    }

    useAppStore.setState({ company: mergedCompany })

    if (import.meta.env.DEV) {
      console.log(
        '%c[useAppStore] company profile hydrated from IDB',
        'color:#00FF9C',
      )
    }
    return { ok: true, source: 'idb', reason: 'idb newer' }
  } catch (err) {
    console.warn('[useAppStore] hydration failed', err)
    return { ok: false, reason: 'exception' }
  }
}

// ─────────────────────────────────────────────────────────────
// Utility: wipe persisted data (logout / "reset everything")
// ─────────────────────────────────────────────────────────────

export async function clearPersisted(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PERSIST_KEY)
    }
    await idbPersist(IDB_KEY_COMPANY, null as unknown as CompanyProfile).catch(
      () => {},
    )
    clearAllTimers()
  } catch (err) {
    console.warn('[useAppStore] clearPersisted failed', err)
  }
}

// ─────────────────────────────────────────────────────────────
// Dev invariant: warn about accidental demo-flag mutations
// ─────────────────────────────────────────────────────────────

if (import.meta.env.DEV) {
  useAppStore.subscribe((state, prev) => {
    if (
      prev.company.isPulseDigital &&
      !state.company.isPulseDigital &&
      state.company.name === DEMO_COMPANY.name
    ) {
      console.warn(
        '[useAppStore] isPulseDigital flipped to false but name is still "Pulse Digital" — intentional?',
      )
    }
  })
}
