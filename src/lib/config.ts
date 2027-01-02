// src/lib/config.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — CONFIG STORE (Zustand + persist)
 * Central feature-flag & threshold config. Prototype-pollution safe,
 * immutable updates, deep-merging migration.
 * ============================================================================
 */

import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { persist, createJSONStorage, devtools } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'

// ─────────────────────────────────────────────────────────────
// Colors
// ─────────────────────────────────────────────────────────────

export const CONFIG_COLORS = {
  worldClass: '#00FF9C',
  excellent: '#00D4FF',
  acceptable: '#FFD60A',
  marginal: '#FF8C00',
  poor: '#FF3B5C',
  critical: '#FF3B5C',
  high: '#FFD60A',
  medium: '#FF8C00',
  low: '#00FF9C',
  warn: '#FFD60A',
  ok: '#00FF9C',
} as const

// ─────────────────────────────────────────────────────────────
// Utility types
// ─────────────────────────────────────────────────────────────

export type DeepReadonly<T> = {
  readonly [K in keyof T]: T[K] extends object ? DeepReadonly<T[K]> : T[K]
}

export type DeepPartial<T> = T extends object
  ? { [P in keyof T]?: DeepPartial<T[P]> }
  : T

export type Status<T extends string> = {
  label: T
  color: string
}

// ─────────────────────────────────────────────────────────────
// AppConfig shape
// ─────────────────────────────────────────────────────────────

export interface AppConfig {
  sigma: { worldClass: number; excellent: number; acceptable: number; poor: number }
  ppk: { worldClass: number; capable: number; marginal: number }
  rpn: { critical: number; high: number; medium: number }
  copq: { criticalPct: number; warnPct: number }
  weco: { rule1: boolean; rule2: boolean; rule3: boolean; rule4: boolean }
  pareto: { cutoffPct: number; maxCategories: number }
  ui: {
    animationsEnabled: boolean
    hapticsEnabled: boolean
    compactMode: boolean
    autoSaveInterval: number
    chartAnimationDuration: number
    theme: 'light' | 'dark' | 'system'
    fontSize: number
  }
  locale: string
  features: {
    aiTriage: boolean
    liveOps: boolean
    webSockets: boolean
    exportPDF: boolean
    advancedAnalytics: boolean
    mobileOptimized: boolean
    mockRealtime: boolean
  }
  metadata: {
    version: number
    lastModified: number
  }
}

export const DEFAULT_CONFIG: AppConfig = {
  sigma: { worldClass: 5.0, excellent: 4.0, acceptable: 3.0, poor: 2.0 },
  ppk: { worldClass: 1.67, capable: 1.33, marginal: 1.0 },
  rpn: { critical: 200, high: 100, medium: 50 },
  copq: { criticalPct: 15, warnPct: 5 },
  weco: { rule1: true, rule2: true, rule3: true, rule4: false },
  pareto: { cutoffPct: 80, maxCategories: 20 },
  ui: {
    animationsEnabled: true,
    hapticsEnabled: true,
    compactMode: false,
    autoSaveInterval: 800,
    chartAnimationDuration: 1200,
    theme: 'system',
    fontSize: 1.0,
  },
  locale: 'auto',
  features: {
    aiTriage: true,
    liveOps: true,
    webSockets: true,
    exportPDF: false,
    advancedAnalytics: false,
    mobileOptimized: true,
    mockRealtime: false,
  },
  metadata: {
    version: 3,
    lastModified: Date.now(),
  },
}

/**
 * Freeze DEFAULT_CONFIG so accidental `DEFAULT_CONFIG.sigma.worldClass = 6`
 * throws in strict mode. All internal code paths already return new objects
 * via spread, so this is safe.
 */
function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj)
    for (const value of Object.values(obj as Record<string, unknown>)) {
      deepFreeze(value)
    }
  }
  return obj
}
deepFreeze(DEFAULT_CONFIG)

// ─────────────────────────────────────────────────────────────
// Merge + validation + migration
// ─────────────────────────────────────────────────────────────

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function deepMerge<T extends object>(base: T, override: DeepPartial<T>): T {
  const result: Record<string, unknown> = {
    ...(base as Record<string, unknown>),
  }
  const overrideRecord = override as Record<string, unknown>

  for (const key of Object.keys(overrideRecord)) {
    if (UNSAFE_KEYS.has(key)) continue
    const baseVal = result[key]
    const overrideVal = overrideRecord[key]

    if (isPlainObject(baseVal) && isPlainObject(overrideVal)) {
      result[key] = deepMerge(baseVal, overrideVal)
    } else if (overrideVal !== undefined) {
      result[key] = overrideVal
    }
  }

  return result as T
}

/**
 * Immutable validation — normalises invariants without mutating input.
 * Currently enforces `sigma.poor < sigma.acceptable`.
 */
function validateConfig(config: AppConfig): AppConfig {
  const poor =
    config.sigma.poor >= config.sigma.acceptable
      ? config.sigma.acceptable - 0.5
      : config.sigma.poor

  return {
    ...config,
    sigma: {
      ...config.sigma,
      poor,
    },
    metadata: {
      ...config.metadata,
      lastModified: Date.now(),
    },
  }
}

function migrateConfig(
  persistedState: unknown,
  currentVersion: number,
): { config: AppConfig } {
  if (!isPlainObject(persistedState) || !isPlainObject(persistedState.config)) {
    return { config: validateConfig(DEFAULT_CONFIG) }
  }

  const oldConfig = persistedState.config as DeepPartial<AppConfig>
  const oldVersion =
    isPlainObject(oldConfig.metadata) &&
    typeof oldConfig.metadata.version === 'number'
      ? oldConfig.metadata.version
      : 0

  // Always deep-merge with defaults to fill any missing fields.
  const merged = deepMerge(DEFAULT_CONFIG, oldConfig)

  return {
    config: validateConfig({
      ...merged,
      metadata: {
        version: currentVersion,
        lastModified: Date.now(),
      },
    }),
  }
}

// ─────────────────────────────────────────────────────────────
// Store
// ─────────────────────────────────────────────────────────────

interface ConfigState {
  config: AppConfig
  setConfig: (partial: DeepPartial<AppConfig>) => void
  resetConfig: () => void
}

export const PERSIST_KEY = 'aurora-config-v3' as const
export const PERSIST_VERSION = 3 as const

export const useConfigStore = create<ConfigState>()(
  devtools(
    persist(
      (set) => ({
        config: DEFAULT_CONFIG,
        setConfig: (partial) =>
          set((state) => ({
            config: validateConfig(deepMerge(state.config, partial)),
          })),
        resetConfig: () =>
          set({ config: validateConfig(DEFAULT_CONFIG) }),
      }),
      {
        name: PERSIST_KEY,
        storage: createJSONStorage(() => localStorage),
        version: PERSIST_VERSION,
        migrate: (persistedState, version) =>
          migrateConfig(persistedState, version),
      },
    ),
    { name: 'Aurora Config Store' },
  ),
)

// ─────────────────────────────────────────────────────────────
// Convenience hooks (Zustand v5 compatible via useShallow)
// ─────────────────────────────────────────────────────────────

/** Returns the full config. Re-renders on any config change. */
export const useConfig = () => useConfigStore((state) => state.config)

/** Returns the `sigma` slice — shallow-compared. */
export const useSigmaConfig = () =>
  useConfigStore(useShallow((state) => state.config.sigma))

/** Returns a feature flag. */
export function useFeature<K extends keyof AppConfig['features']>(
  flag: K,
): boolean {
  return useConfigStore((state) => state.config.features[flag])
}

/**
 * Generic config selector hook. For object returns, memoize your selector
 * or use `useSigmaConfig`-style dedicated hooks.
 */
export function useConfigSelector<T>(selector: (c: AppConfig) => T): T {
  return useConfigStore((state) => selector(state.config))
}

// ─────────────────────────────────────────────────────────────
// Theme resolution
// ─────────────────────────────────────────────────────────────

function resolveTheme(theme: 'light' | 'dark' | 'system'): 'light' | 'dark' {
  if (theme !== 'system') return theme
  if (typeof window === 'undefined') return 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

/**
 * Returns the resolved theme ('light' or 'dark'). Subscribes to system
 * preference changes when the user has `theme: 'system'`.
 */
export function useTheme(): 'light' | 'dark' {
  const theme = useConfigStore((state) => state.config.ui.theme)
  const [resolved, setResolved] = useState<'light' | 'dark'>(() =>
    resolveTheme(theme),
  )

  useEffect(() => {
    if (theme !== 'system') {
      setResolved(theme)
      return
    }
    if (typeof window === 'undefined') return

    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setResolved(mq.matches ? 'dark' : 'light')
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [theme])

  return resolved
}

// ─────────────────────────────────────────────────────────────
// Non-hook helpers
// ─────────────────────────────────────────────────────────────

/** Read a feature flag outside React. */
export function hasFeature<K extends keyof AppConfig['features']>(
  flag: K,
  config?: AppConfig,
): boolean {
  const c = config ?? useConfigStore.getState().config
  return c.features[flag]
}

/** Toggle a feature flag. */
export function setFeature<K extends keyof AppConfig['features']>(
  flag: K,
  enabled: boolean,
): void {
  useConfigStore.getState().setConfig({ features: { [flag]: enabled } })
}

/** Update `sigma` thresholds (shorthand). */
export function updateSigmaConfig(
  partial: DeepPartial<AppConfig['sigma']>,
): void {
  useConfigStore.getState().setConfig({ sigma: partial })
}

/** Set theme programmatically. */
export function setTheme(theme: AppConfig['ui']['theme']): void {
  useConfigStore.getState().setConfig({ ui: { theme } })
}

/** Reset config to defaults. */
export function resetConfig(): void {
  useConfigStore.getState().resetConfig()
}

// ─────────────────────────────────────────────────────────────
// Derived status helpers
// ─────────────────────────────────────────────────────────────

export function getSigmaColor(
  sigma: number,
  config: AppConfig = DEFAULT_CONFIG,
): Status<string> {
  const { worldClass, excellent, acceptable, poor } = config.sigma
  const c = CONFIG_COLORS

  if (sigma >= worldClass) return { label: 'WORLD CLASS', color: c.worldClass }
  if (sigma >= excellent) return { label: 'EXCELLENT', color: c.excellent }
  if (sigma >= acceptable) return { label: 'ACCEPTABLE', color: c.acceptable }
  if (sigma >= poor) return { label: 'POOR', color: c.marginal }
  return { label: 'CRITICAL', color: c.poor }
}

export function getPpkStatus(
  ppk: number,
  config: AppConfig = DEFAULT_CONFIG,
): Status<'WORLD CLASS' | 'CAPABLE' | 'MARGINAL' | 'INCAPABLE'> {
  const { worldClass, capable, marginal } = config.ppk
  const c = CONFIG_COLORS
  if (ppk >= worldClass) return { label: 'WORLD CLASS', color: c.worldClass }
  if (ppk >= capable) return { label: 'CAPABLE', color: c.excellent }
  if (ppk >= marginal) return { label: 'MARGINAL', color: c.acceptable }
  return { label: 'INCAPABLE', color: c.poor }
}

export function getRpnSeverity(
  rpn: number,
  config: AppConfig = DEFAULT_CONFIG,
): Status<'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'> {
  const { critical, high, medium } = config.rpn
  const c = CONFIG_COLORS
  if (rpn >= critical) return { label: 'CRITICAL', color: c.critical }
  if (rpn >= high) return { label: 'HIGH', color: c.high }
  if (rpn >= medium) return { label: 'MEDIUM', color: c.medium }
  return { label: 'LOW', color: c.low }
}

export function getCopqAlert(
  copqPct: number,
  config: AppConfig = DEFAULT_CONFIG,
): { level: 'critical' | 'warn' | 'ok'; color: string } {
  const { criticalPct, warnPct } = config.copq
  const c = CONFIG_COLORS
  if (copqPct >= criticalPct) return { level: 'critical', color: c.critical }
  if (copqPct >= warnPct) return { level: 'warn', color: c.warn }
  return { level: 'ok', color: c.ok }
}

// ─────────────────────────────────────────────────────────────
// Dev diagnostics
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __configStore?: typeof useConfigStore
  }
}
if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__configStore = useConfigStore
}
