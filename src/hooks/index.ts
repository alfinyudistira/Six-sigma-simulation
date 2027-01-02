// src/hooks/index.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — HOOKS BARREL
 * Central export for all React hooks. Keeps imports clean across components.
 * ============================================================================
 */

// ─────────────────────────────────────────────────────────────
// Local hooks
// ─────────────────────────────────────────────────────────────

export { useCurrency } from './useCurrency'
export { useHaptic } from './useHaptic'
export { useKeyboardNav } from './useKeyboardNav'
export { useOnboarding } from './useOnboarding'
export { useModulePersist } from './useModulePersist'

export {
  useDebounce,
  useDebounceValue,
  useDebouncedCallback,
} from './useDebounce'

export {
  useURLState,
  useURLParam,
  URLCodecs,
  VALID_TAB_IDS,
} from './useURLState'

// ─────────────────────────────────────────────────────────────
// Provider hooks
// ─────────────────────────────────────────────────────────────

export {
  useRealtime,
  useRealtimeEvent,
  useRealtimeSelector,
  useRealtimeValue,
  useRealtimeHealth,
  useRealtimeMetrics,
} from '@/providers/RealtimeProvider'

export {
  useI18n,
  useLocale,
  useTranslation,
} from '@/providers/I18nProvider'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type {
  DebouncedFunction,
  DebouncedCallbackOptions,
} from './useDebounce'

export type {
  UseModulePersistOptions,
  UseModulePersistResult,
} from './useModulePersist'

export type {
  KeyboardNavOptions,
} from './useKeyboardNav'

export type {
  UseOnboardingOptions,
  UseOnboardingResult,
} from './useOnboarding'

export type {
  UseCurrencyResult,
} from './useCurrency'

export type {
  UseHapticResult,
} from './useHaptic'

export type {
  UseURLStateResult,
  URLParamCodec,
} from './useURLState'

export type {
  RealtimeContextValue,
  RealtimeHealth,
} from '@/providers/RealtimeProvider'

export type {
  I18nContextValue,
} from '@/providers/I18nProvider'

// ─────────────────────────────────────────────────────────────
// Dev banner
// ─────────────────────────────────────────────────────────────

if (import.meta.env.DEV) {
  console.log(
    '%c[hooks] barrel ready — currency, debounce, haptic, keyboard, onboarding, persist, url, realtime, i18n',
    'color: #00D4FF',
  )
}
