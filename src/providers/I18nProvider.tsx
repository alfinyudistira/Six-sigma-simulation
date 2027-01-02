// src/providers/I18nProvider.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — I18N PROVIDER
 * React context for locale, translations, and formatters.
 *
 * SSOT note: the authoritative locale lives in `ss_locale` (managed by
 * `@/lib/i18n`). `useConfigStore.config.locale` is a mirror for backwards
 * compat — synced on mount and on every setLocale call.
 * ============================================================================
 */

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react'

import {
  type SupportedLocale,
  type TranslationKey,
  LOCALE_META,
  initI18n,
  getLocale as getGlobalLocale,
  setLocale as setGlobalLocale,
  subscribeLocale,
  t as translateFn,
  fmtNumber as fmtNumberLib,
  fmtPercent as fmtPercentLib,
  fmtDate as fmtDateLib,
  fmtDateRange as fmtDateRangeLib,
  fmtRelative as fmtRelativeLib,
  fmtCompact as fmtCompactLib,
  fmtWithUnit as fmtWithUnitLib,
  parseNumber as parseNumberLib,
  sortString as sortStringLib,
  getTextDirection,
} from '@/lib/i18n'
import { formatCurrency } from '@/lib/utils'
import { useConfigStore } from '@/lib/config'
import { useAppStore } from '@/store/useAppStore'

// ─────────────────────────────────────────────────────────────
// Init — runs once on module load, before any render.
// Safe to call twice (idempotent).
// ─────────────────────────────────────────────────────────────

if (typeof window !== 'undefined') {
  initI18n()
}

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

const AVAILABLE_LOCALES = Object.keys(LOCALE_META) as readonly SupportedLocale[]

export interface I18nContextValue {
  locale: SupportedLocale
  availableLocales: readonly SupportedLocale[]
  dir: 'ltr' | 'rtl'
  isRTL: boolean
  currency: string

  setLocale: (locale: SupportedLocale) => void
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
  formatNumber: (n: number, dec?: number) => string

  // Formatters
  fmtNumber: (n: number, decimals?: number) => string
  fmtCurrency: (n: number, compact?: boolean) => string
  fmtPercent: (n: number, decimals?: number) => string
  fmtDate: (
    d: Date | string | number,
    style?: 'short' | 'medium' | 'long',
  ) => string
  fmtDateRange: (
    start: Date | string | number,
    end: Date | string | number,
    style?: 'short' | 'medium' | 'long',
  ) => string
  fmtRelative: (d: Date | string | number) => string
  fmtCompact: (n: number) => string
  fmtWithUnit: (n: number, unit: string, decimals?: number) => string
  parseNumber: (raw: string) => number
  sortString: (a: string, b: string) => number
}

const I18nContext = createContext<I18nContextValue | null>(null)

// ─────────────────────────────────────────────────────────────
// Provider
// ─────────────────────────────────────────────────────────────

export function I18nProvider({ children }: { children: ReactNode }) {
  const companyCurrency = useAppStore((state) => state.company.currency)
  const setConfig = useConfigStore((state) => state.setConfig)

  // Read the current i18n locale (already initialised from localStorage).
  const [locale, setLocaleState] = useState<SupportedLocale>(() =>
    getGlobalLocale(),
  )

  // Sync config store with i18n SSOT once on mount.
  // Handles the case where `aurora-config-v3.config.locale` diverged from
  // `ss_locale` (e.g. cleared one but not the other).
  useEffect(() => {
    const i18nLocale = getGlobalLocale()
    const cfg = useConfigStore.getState()
    if (cfg.config.locale !== i18nLocale) {
      cfg.setConfig({ locale: i18nLocale })
    }
  }, [])

  // Subscribe to external locale changes (from any other component that
  // calls `setGlobalLocale` directly).
  useEffect(() => {
    return subscribeLocale((newLocale) => {
      setLocaleState((prev) => (prev === newLocale ? prev : newLocale))
    })
  }, [])

  // Update <html lang> and <html dir> before paint.
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.lang = locale
    document.documentElement.dir = LOCALE_META[locale]?.rtl ? 'rtl' : 'ltr'
  }, [locale])

  // ── setLocale: optimistic UI + background persist ─────────
  const handleSetLocale = useCallback(
    (newLocale: SupportedLocale) => {
      setLocaleState((prev) => {
        if (prev === newLocale) return prev
        // Optimistic UI update — persist happens after
        setConfig({ locale: newLocale })
        void setGlobalLocale(newLocale)
        return newLocale
      })
    },
    [setConfig],
  )

  // ── t: memoized per locale ────────────────────────────────
  const t = useCallback(
    (key: TranslationKey, params?: Record<string, string | number>) => {
      return translateFn(key, params)
    },
    [locale],
  )

  // ── Context value ─────────────────────────────────────────
  const value = useMemo<I18nContextValue>(() => {
    const currency = companyCurrency || LOCALE_META[locale].defaultCurrency
    const rtl = getTextDirection(locale) === 'rtl'

    return {
      locale,
      availableLocales: AVAILABLE_LOCALES,
      dir: rtl ? 'rtl' : 'ltr',
      isRTL: rtl,
      currency,
      setLocale: handleSetLocale,
      t,

      fmtNumber: (n, dec) => fmtNumberLib(n, dec, locale),
      formatNumber: (n, dec) => fmtNumberLib(n, dec, locale),
      fmtCurrency: (n, compact = true) =>
        formatCurrency(n, currency, compact, locale),
      fmtPercent: (n, dec) => fmtPercentLib(n, dec, locale),
      fmtDate: (d, style) => fmtDateLib(d, style, locale),
      fmtDateRange: (s, e, style) => fmtDateRangeLib(s, e, style, locale),
      fmtRelative: (d) => fmtRelativeLib(d, locale),
      fmtCompact: (n) => fmtCompactLib(n, locale),
      fmtWithUnit: (n, unit, dec) => fmtWithUnitLib(n, unit, dec, locale),
      parseNumber: (raw) => parseNumberLib(raw, locale),
      sortString: (a, b) => sortStringLib(a, b, locale),
    }
  }, [locale, companyCurrency, handleSetLocale, t])

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

// ─────────────────────────────────────────────────────────────
// Consumer hooks
// ─────────────────────────────────────────────────────────────

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext)
  if (!ctx) {
    throw new Error('useI18n must be used within an I18nProvider')
  }
  return ctx
}

/**
 * Shorthand — locale + setter + dir. Use when you only need locale info.
 *
 * @example
 *   const { locale, setLocale, isRTL } = useLocale()
 */
export function useLocale(): {
  locale: SupportedLocale
  setLocale: (l: SupportedLocale) => void
  dir: 'ltr' | 'rtl'
  isRTL: boolean
} {
  const { locale, setLocale, dir, isRTL } = useI18n()
  return { locale, setLocale, dir, isRTL }
}

/**
 * Shorthand — just the translation function. Use when a component only
 * translates strings and doesn't need formatters.
 *
 * @example
 *   const { t } = useTranslation()
 *   return <h1>{t('nav.overview')}</h1>
 */
export function useTranslation(): {
  t: I18nContextValue['t']
  locale: SupportedLocale
} {
  const { t, locale } = useI18n()
  return { t, locale }
}

// ─────────────────────────────────────────────────────────────
// Dev diagnostics
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __i18nProvider?: {
      locale: () => SupportedLocale
      configLocale: () => string
      available: readonly SupportedLocale[]
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__i18nProvider = {
    locale: () => getGlobalLocale(),
    configLocale: () => useConfigStore.getState().config.locale,
    available: AVAILABLE_LOCALES,
  }
}
