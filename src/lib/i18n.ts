// src/lib/i18n.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — I18N
 * Locale management, formatters (Intl-based), translations, pluralization.
 * ============================================================================
 */

import { persist, retrieve } from '@/lib/storage'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type SupportedLocale =
  | 'id-ID'
  | 'en-US'
  | 'en-GB'
  | 'ja-JP'
  | 'de-DE'
  | 'fr-FR'
  | 'zh-CN'
  | 'ms-MY'

export type SupportedCurrency =
  | 'IDR'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'JPY'
  | 'MYR'
  | 'SGD'
  | 'AUD'
  | 'CNY'

export const LOCALE_META: Record<
  SupportedLocale,
  {
    label: string
    flag: string
    defaultCurrency: SupportedCurrency
    rtl: boolean
  }
> = {
  'id-ID': { label: 'Bahasa Indonesia', flag: '🇮🇩', defaultCurrency: 'IDR', rtl: false },
  'en-US': { label: 'English (US)', flag: '🇺🇸', defaultCurrency: 'USD', rtl: false },
  'en-GB': { label: 'English (UK)', flag: '🇬🇧', defaultCurrency: 'GBP', rtl: false },
  'ja-JP': { label: '日本語', flag: '🇯🇵', defaultCurrency: 'JPY', rtl: false },
  'de-DE': { label: 'Deutsch', flag: '🇩🇪', defaultCurrency: 'EUR', rtl: false },
  'fr-FR': { label: 'Français', flag: '🇫🇷', defaultCurrency: 'EUR', rtl: false },
  'zh-CN': { label: '中文 (简体)', flag: '🇨🇳', defaultCurrency: 'CNY', rtl: false },
  'ms-MY': { label: 'Bahasa Melayu', flag: '🇲🇾', defaultCurrency: 'MYR', rtl: false },
}

const STORAGE_KEY = 'ss_locale'
const DEFAULT_LOCALE: SupportedLocale = 'en-US'

let currentLocale: SupportedLocale = DEFAULT_LOCALE

// ─────────────────────────────────────────────────────────────
// Locale detection & persistence
// ─────────────────────────────────────────────────────────────

export function detectLocale(): SupportedLocale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved && saved in LOCALE_META) return saved as SupportedLocale
  } catch {
    /* ignore */
  }

  const browser =
    (typeof navigator !== 'undefined' &&
      (navigator.language || navigator.languages?.[0])) ||
    DEFAULT_LOCALE
  if (browser && browser in LOCALE_META) return browser as SupportedLocale

  const prefix = browser.split('-')[0] ?? ''
  if (prefix) {
    const match = (Object.keys(LOCALE_META) as SupportedLocale[]).find((l) =>
      l.startsWith(prefix),
    )
    if (match) return match
  }
  return DEFAULT_LOCALE
}

export async function getStoredLocale(): Promise<SupportedLocale | null> {
  try {
    return (await retrieve<SupportedLocale>(STORAGE_KEY)) ?? null
  } catch {
    return null
  }
}

export async function setLocale(locale: SupportedLocale): Promise<void> {
  if (locale === currentLocale) return

  // Always sync localStorage FIRST so `detectLocale()` on next cold-boot
  // returns the correct value even if IDB write fails.
  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    /* ignore */
  }

  try {
    await persist<SupportedLocale>(STORAGE_KEY, locale)
  } catch {
    /* localStorage already has it */
  }

  currentLocale = locale
  notifyLocaleChange(locale)
}

export function setLocaleSync(locale: SupportedLocale): void {
  if (locale === currentLocale) return
  currentLocale = locale
  notifyLocaleChange(locale)
}

export function getLocale(): SupportedLocale {
  return currentLocale
}

// ─────────────────────────────────────────────────────────────
// Listeners
// ─────────────────────────────────────────────────────────────

type LocaleListener = (locale: SupportedLocale) => void
const localeListeners = new Set<LocaleListener>()

function notifyLocaleChange(locale: SupportedLocale): void {
  localeListeners.forEach((fn) => {
    try {
      fn(locale)
    } catch (err) {
      console.error('[i18n] Listener error:', err)
    }
  })
}

export function subscribeLocale(listener: LocaleListener): () => void {
  localeListeners.add(listener)
  return () => localeListeners.delete(listener)
}

// ─────────────────────────────────────────────────────────────
// Intl formatter caches
// ─────────────────────────────────────────────────────────────

const numberFormatterCache = new Map<string, Intl.NumberFormat>()
const dateFormatterCache = new Map<string, Intl.DateTimeFormat>()
const rtfCache = new Map<string, Intl.RelativeTimeFormat>()
const pluralCache = new Map<string, Intl.PluralRules>()
const collatorCache = new Map<string, Intl.Collator>()

function getNumberFormatter(
  locale: SupportedLocale,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  const cached = numberFormatterCache.get(key)
  if (cached) return cached
  const formatter = new Intl.NumberFormat(locale, options)
  numberFormatterCache.set(key, formatter)
  return formatter
}

function getDateFormatter(
  locale: SupportedLocale,
  options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  const cached = dateFormatterCache.get(key)
  if (cached) return cached
  const formatter = new Intl.DateTimeFormat(locale, options)
  dateFormatterCache.set(key, formatter)
  return formatter
}

function getRelativeTimeFormatter(
  locale: SupportedLocale,
): Intl.RelativeTimeFormat {
  const cached = rtfCache.get(locale)
  if (cached) return cached
  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  rtfCache.set(locale, formatter)
  return formatter
}

function getPluralRules(locale: SupportedLocale): Intl.PluralRules {
  const cached = pluralCache.get(locale)
  if (cached) return cached
  const rules = new Intl.PluralRules(locale)
  pluralCache.set(locale, rules)
  return rules
}

function getCollator(locale: SupportedLocale): Intl.Collator {
  const cached = collatorCache.get(locale)
  if (cached) return cached
  const collator = new Intl.Collator(locale)
  collatorCache.set(locale, collator)
  return collator
}

// ─────────────────────────────────────────────────────────────
// Currency
// ─────────────────────────────────────────────────────────────

export function getCurrency(locale?: SupportedLocale): SupportedCurrency {
  const loc = locale ?? currentLocale
  return LOCALE_META[loc].defaultCurrency
}

// ─────────────────────────────────────────────────────────────
// Number formatters
// ─────────────────────────────────────────────────────────────

export function fmtNumber(
  n: number,
  decimals: number = 0,
  locale?: SupportedLocale,
): string {
  if (!Number.isFinite(n)) return '0'
  const loc = locale ?? currentLocale
  return getNumberFormatter(loc, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n)
}

export function fmtCompact(n: number, locale?: SupportedLocale): string {
  if (!Number.isFinite(n)) return '0'
  const loc = locale ?? currentLocale
  return getNumberFormatter(loc, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n)
}

export function fmtCurrency(
  n: number,
  compact: boolean = true,
  locale?: SupportedLocale,
): string {
  const loc = locale ?? currentLocale
  const currency = getCurrency(loc)
  if (!Number.isFinite(n)) {
    return getNumberFormatter(loc, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(0)
  }

  if (!compact || Math.abs(n) < 1000) {
    return getNumberFormatter(loc, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(n)
  }

  return getNumberFormatter(loc, {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(n)
}

export function fmtPercent(
  n: number,
  decimals: number = 1,
  locale?: SupportedLocale,
): string {
  if (!Number.isFinite(n)) return '0%'
  const loc = locale ?? currentLocale
  return getNumberFormatter(loc, {
    style: 'percent',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(n / 100)
}

/** Format a number with a custom unit suffix, e.g. `fmtWithUnit(5.2, '%')`. */
export function fmtWithUnit(
  n: number,
  unit: string,
  decimals: number = 1,
  locale?: SupportedLocale,
): string {
  return `${fmtNumber(n, decimals, locale)}${unit}`
}

/**
 * Parse a locale-formatted number string (e.g. `"1.234,56"` in id-ID) into
 * a JS number. Returns `NaN` if unparseable.
 */
export function parseNumber(
  raw: string,
  locale?: SupportedLocale,
): number {
  const loc = locale ?? currentLocale
  const formatter = getNumberFormatter(loc, {})
  const parts = formatter.formatToParts(1234.5)
  const groupSep = parts.find((p) => p.type === 'group')?.value ?? ','
  const decimalSep = parts.find((p) => p.type === 'decimal')?.value ?? '.'

  // Strip everything except digits, decimal sep, and minus.
  const normalized = raw
    .replace(new RegExp(`\\s`, 'g'), '')
    .replace(new RegExp(`\\${groupSep}`, 'g'), '')
    .replace(decimalSep, '.')
    .replace(/[^\d.-]/g, '')

  return Number(normalized)
}

// ─────────────────────────────────────────────────────────────
// Date formatters
// ─────────────────────────────────────────────────────────────

const DATE_STYLE_OPTIONS: Record<
  'short' | 'medium' | 'long',
  Intl.DateTimeFormatOptions
> = {
  short: { year: '2-digit', month: 'numeric', day: 'numeric' },
  medium: { year: 'numeric', month: 'short', day: 'numeric' },
  long: { year: 'numeric', month: 'long', day: 'numeric', weekday: 'long' },
}

export function fmtDate(
  d: Date | string | number,
  style: 'short' | 'medium' | 'long' = 'medium',
  locale?: SupportedLocale,
): string {
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '—'
  const loc = locale ?? currentLocale
  return getDateFormatter(loc, DATE_STYLE_OPTIONS[style]).format(date)
}

export function fmtDateRange(
  start: Date | string | number,
  end: Date | string | number,
  style: 'short' | 'medium' | 'long' = 'medium',
  locale?: SupportedLocale,
): string {
  const s = start instanceof Date ? start : new Date(start)
  const e = end instanceof Date ? end : new Date(end)
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '—'
  const loc = locale ?? currentLocale
  return getDateFormatter(loc, DATE_STYLE_OPTIONS[style]).formatRange(s, e)
}

export function fmtRelative(
  d: Date | string | number,
  locale?: SupportedLocale,
): string {
  const date = d instanceof Date ? d : new Date(d)
  if (Number.isNaN(date.getTime())) return '—'

  const loc = locale ?? currentLocale
  const diffMs = date.getTime() - Date.now()
  const rtf = getRelativeTimeFormatter(loc)

  const minutes = Math.round(diffMs / 60000)
  if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute')

  const hours = Math.round(diffMs / 3600000)
  if (Math.abs(hours) < 24) return rtf.format(hours, 'hour')

  const days = Math.round(diffMs / 86400000)
  if (Math.abs(days) < 30) return rtf.format(days, 'day')

  const months = Math.round(days / 30)
  return rtf.format(months, 'month')
}

// ─────────────────────────────────────────────────────────────
// Locale-aware sorting & direction
// ─────────────────────────────────────────────────────────────

/** Compare two strings using locale-aware collation. */
export function sortString(
  a: string,
  b: string,
  locale?: SupportedLocale,
): number {
  const loc = locale ?? currentLocale
  return getCollator(loc).compare(a, b)
}

/** Returns 'rtl' or 'ltr' for the current (or given) locale. */
export function getTextDirection(locale?: SupportedLocale): 'rtl' | 'ltr' {
  const loc = locale ?? currentLocale
  return LOCALE_META[loc].rtl ? 'rtl' : 'ltr'
}

// ─────────────────────────────────────────────────────────────
// Translations
// ─────────────────────────────────────────────────────────────

export type TranslationKey =
  | 'nav.overview'
  | 'nav.sigma'
  | 'nav.dmaic'
  | 'nav.fmea'
  | 'nav.copq'
  | 'nav.spc'
  | 'nav.pareto'
  | 'nav.rootcause'
  | 'nav.triage'
  | 'nav.universal'
  | 'nav.ops'
  | 'common.save'
  | 'common.cancel'
  | 'common.reset'
  | 'common.add'
  | 'common.delete'
  | 'common.edit'
  | 'common.export'
  | 'common.loading'
  | 'common.error'
  | 'common.retry'
  | 'common.demo'
  | 'common.configure'
  | 'common.search'
  | 'common.filter'
  | 'kpi.sigma'
  | 'kpi.ppk'
  | 'kpi.dpmo'
  | 'kpi.copq'
  | 'kpi.yield'
  | 'status.worldClass'
  | 'status.capable'
  | 'status.marginal'
  | 'status.incapable'
  | 'risk.critical'
  | 'risk.high'
  | 'risk.medium'
  | 'risk.low'
  | 'onboarding.welcome'
  | 'onboarding.start'
  | 'onboarding.skip'
  | 'feedback.saved'
  | 'feedback.copied'
  | 'feedback.exported'
  | 'feedback.error'

type TranslationMap = Record<TranslationKey, string>

const translations: Record<SupportedLocale, Partial<TranslationMap>> = {
  'en-US': {
    'nav.overview': 'Overview',
    'nav.sigma': 'Sigma Calc',
    'nav.dmaic': 'DMAIC',
    'nav.fmea': 'FMEA',
    'nav.copq': 'COPQ',
    'nav.spc': 'SPC Charts',
    'nav.pareto': 'Pareto',
    'nav.rootcause': 'Root Cause',
    'nav.triage': 'AI Triage',
    'nav.universal': 'Universal',
    'nav.ops': 'Live Ops',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.reset': 'Reset',
    'common.add': 'Add',
    'common.delete': 'Delete',
    'common.edit': 'Edit',
    'common.export': 'Export',
    'common.loading': 'Loading…',
    'common.error': 'Error',
    'common.retry': 'Retry',
    'common.demo': 'Demo',
    'common.configure': 'Configure',
    'common.search': 'Search',
    'common.filter': 'Filter',
    'kpi.sigma': 'Sigma Level',
    'kpi.ppk': 'Process Capability',
    'kpi.dpmo': 'Defects per Million',
    'kpi.copq': 'Cost of Poor Quality',
    'kpi.yield': 'Yield',
    'status.worldClass': 'World Class',
    'status.capable': 'Capable',
    'status.marginal': 'Marginal',
    'status.incapable': 'Incapable',
    'risk.critical': 'Critical',
    'risk.high': 'High',
    'risk.medium': 'Medium',
    'risk.low': 'Low',
    'onboarding.welcome': 'Welcome to AURORA/OS',
    'onboarding.start': 'Get Started',
    'onboarding.skip': 'Skip',
    'feedback.saved': 'Saved',
    'feedback.copied': 'Copied!',
    'feedback.exported': 'Exported',
    'feedback.error': 'Something went wrong',
  },
  'id-ID': {
    'nav.overview': 'Ringkasan',
    'nav.sigma': 'Kalkulator Sigma',
    'nav.dmaic': 'DMAIC',
    'nav.fmea': 'FMEA',
    'nav.copq': 'COPQ',
    'nav.spc': 'Grafik SPC',
    'nav.pareto': 'Pareto',
    'nav.rootcause': 'Akar Masalah',
    'nav.triage': 'AI Triage',
    'nav.universal': 'Universal',
    'nav.ops': 'Operasi Langsung',
    'common.save': 'Simpan',
    'common.cancel': 'Batal',
    'common.reset': 'Reset',
    'common.add': 'Tambah',
    'common.delete': 'Hapus',
    'common.edit': 'Edit',
    'common.export': 'Ekspor',
    'common.loading': 'Memuat…',
    'common.error': 'Error',
    'common.retry': 'Coba Lagi',
    'common.demo': 'Demo',
    'common.configure': 'Konfigurasi',
    'common.search': 'Cari',
    'common.filter': 'Filter',
    'kpi.sigma': 'Level Sigma',
    'kpi.ppk': 'Kapabilitas Proses',
    'kpi.dpmo': 'Cacat per Juta',
    'kpi.copq': 'Biaya Kualitas Buruk',
    'kpi.yield': 'Hasil',
    'status.worldClass': 'Kelas Dunia',
    'status.capable': 'Mampu',
    'status.marginal': 'Marginal',
    'status.incapable': 'Tidak Mampu',
    'risk.critical': 'Kritis',
    'risk.high': 'Tinggi',
    'risk.medium': 'Sedang',
    'risk.low': 'Rendah',
    'onboarding.welcome': 'Selamat Datang di AURORA/OS',
    'onboarding.start': 'Mulai',
    'onboarding.skip': 'Lewati',
    'feedback.saved': 'Tersimpan',
    'feedback.copied': 'Disalin!',
    'feedback.exported': 'Diekspor',
    'feedback.error': 'Terjadi kesalahan',
  },
  'ja-JP': {
    'common.save': '保存',
    'common.cancel': 'キャンセル',
    'common.add': '追加',
    'common.delete': '削除',
    'common.loading': '読み込み中…',
    'nav.overview': '概要',
    'nav.dmaic': 'DMAIC',
    'nav.fmea': 'FMEA',
    'feedback.saved': '保存しました',
    'feedback.error': 'エラーが発生しました',
  },
  'de-DE': {
    'common.save': 'Speichern',
    'common.cancel': 'Abbrechen',
    'common.add': 'Hinzufügen',
    'common.delete': 'Löschen',
    'common.loading': 'Laden…',
    'feedback.saved': 'Gespeichert',
    'feedback.error': 'Ein Fehler ist aufgetreten',
  },
  'fr-FR': {
    'common.save': 'Enregistrer',
    'common.cancel': 'Annuler',
    'common.add': 'Ajouter',
    'common.loading': 'Chargement…',
    'feedback.saved': 'Enregistré',
    'feedback.error': "Une erreur s'est produite",
  },
  'en-GB': {},
  'zh-CN': {
    'common.save': '保存',
    'common.cancel': '取消',
    'common.loading': '加载中…',
    'feedback.saved': '已保存',
  },
  'ms-MY': {
    'common.save': 'Simpan',
    'common.cancel': 'Batal',
    'common.loading': 'Memuatkan…',
    'feedback.saved': 'Disimpan',
  },
}

// ─────────────────────────────────────────────────────────────
// Missing key tracking (dev only)
// ─────────────────────────────────────────────────────────────

const missingKeys = new Map<TranslationKey, Set<SupportedLocale>>()

function reportMissing(key: TranslationKey, locale: SupportedLocale): void {
  if (!import.meta.env.DEV) return
  let set = missingKeys.get(key)
  if (!set) {
    set = new Set()
    missingKeys.set(key, set)
  }
  set.add(locale)
}

// ─────────────────────────────────────────────────────────────
// Interpolation
// ─────────────────────────────────────────────────────────────

const INTERP_RE = /\{\{\s*([\w.]+)\s*\}\}/g

/** Escape HTML-sensitive characters in interpolation values. */
function escapeValue(v: string): string {
  return v.replace(/[&<>"']/g, (c) => {
    switch (c) {
      case '&':
        return '&amp;'
      case '<':
        return '&lt;'
      case '>':
        return '&gt;'
      case '"':
        return '&quot;'
      case "'":
        return '&#39;'
      default:
        return c
    }
  })
}

function interpolate(
  template: string,
  params: Record<string, unknown> | undefined,
  escapeHtml: boolean,
): string {
  if (!params) return template
  return template.replace(INTERP_RE, (_, path: string) => {
    const parts = path.split('.')
    let cur: unknown = params
    for (const part of parts) {
      if (cur && typeof cur === 'object' && part in (cur as object)) {
        cur = (cur as Record<string, unknown>)[part]
      } else {
        return `{{${path}}}`
      }
    }
    if (cur === undefined || cur === null) return `{{${path}}}`
    const s = String(cur)
    return escapeHtml ? escapeValue(s) : s
  })
}

// ─────────────────────────────────────────────────────────────
// Translation function
// ─────────────────────────────────────────────────────────────

export interface TranslateOptions {
  params?: Record<string, unknown>
  locale?: SupportedLocale
  /** When true (default), HTML-escape interpolated values to prevent XSS. */
  escapeHtml?: boolean
  /**
   * Count for pluralization. Uses Intl.PluralRules to select a form.
   * Key lookup tries `${key}_${category}` first (e.g. `items_one`,
   * `items_other`), falls back to `key`.
   */
  count?: number
}

/**
 * Translate `key` with optional params and pluralization.
 *
 * Fallback chain:
 *   exact locale → locale prefix → en-US → key itself
 */
export function t(
  key: TranslationKey,
  paramsOrOptions?: Record<string, unknown> | TranslateOptions,
): string {
  let params: Record<string, unknown> | undefined
  let locale: SupportedLocale | undefined
  let escapeHtml = true
  let count: number | undefined

  if (paramsOrOptions) {
    // Distinguish TranslateOptions from plain params by presence of known keys
    if (
      'params' in paramsOrOptions ||
      'locale' in paramsOrOptions ||
      'count' in paramsOrOptions ||
      'escapeHtml' in paramsOrOptions
    ) {
      const opts = paramsOrOptions as TranslateOptions
      params = opts.params
      locale = opts.locale
      escapeHtml = opts.escapeHtml ?? true
      count = opts.count
    } else {
      params = paramsOrOptions as Record<string, unknown>
    }
  }

  const loc = locale ?? currentLocale
  const map = translations[loc]

  // Pluralization: try `${key}_${category}` first
  let lookupKey: string = key
  if (count !== undefined) {
    const category = getPluralRules(loc).select(count)
    const pluralKey = `${key}_${category}` as TranslationKey
    if (map?.[pluralKey] !== undefined || translations['en-US'][pluralKey] !== undefined) {
      lookupKey = pluralKey
    }
  }

  // Fallback chain
  const exactLocaleKey = lookupKey as TranslationKey
  let template: string | undefined = map?.[exactLocaleKey]

  if (template === undefined) {
    reportMissing(exactLocaleKey, loc)
    // Try language prefix (e.g. 'en' from 'en-GB' → 'en-US')
    const prefix = loc.split('-')[0]
    if (prefix) {
      const sibling = (Object.keys(LOCALE_META) as SupportedLocale[]).find(
        (l) => l !== loc && l.startsWith(prefix),
      )
      if (sibling) template = translations[sibling]?.[exactLocaleKey]
    }
  }

  if (template === undefined) {
    template = translations['en-US'][exactLocaleKey]
  }

  if (template === undefined) {
    template = exactLocaleKey
  }

  // Inject count into params for interpolation if provided
  const mergedParams =
    count !== undefined ? { ...params, count } : params

  return interpolate(template, mergedParams, escapeHtml)
}

// ─────────────────────────────────────────────────────────────
// React integration
// ─────────────────────────────────────────────────────────────

/**
 * React hook — re-renders when locale changes.
 *
 * @example
 *   const { locale, setLocale, t } = useLocale()
 */
export function useLocale(): {
  locale: SupportedLocale
  setLocale: (l: SupportedLocale) => Promise<void>
  t: typeof t
} {
  // Import React only in this function — avoids bloating bundle if unused.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const React = require('react') as typeof import('react')
  const [locale, setLocaleState] = React.useState<SupportedLocale>(getLocale)

  React.useEffect(() => subscribeLocale(setLocaleState), [])

  return {
    locale,
    setLocale,
    t,
  }
}

// ─────────────────────────────────────────────────────────────
// Public frozen API
// ─────────────────────────────────────────────────────────────

export const i18n = Object.freeze({
  getLocale,
  setLocale,
  setLocaleSync,
  detectLocale,
  subscribeLocale,
  getCurrency,
  getTextDirection,

  fmtNumber,
  fmtCurrency,
  fmtPercent,
  fmtCompact,
  fmtWithUnit,
  parseNumber,
  fmtDate,
  fmtDateRange,
  fmtRelative,
  sortString,

  t,

  meta: LOCALE_META,

  /** Dev helper — returns missing translation keys seen so far. */
  getMissingKeys: (): ReadonlyMap<TranslationKey, Set<SupportedLocale>> =>
    new Map(missingKeys),
})

// ─────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────

export function initI18n(): void {
  const detected = detectLocale()
  currentLocale = detected
  if (import.meta.env.DEV) {
    console.log(
      `%c[i18n] Initialized with locale: ${detected}`,
      'color: #00D4FF',
    )
  }
}

// ─────────────────────────────────────────────────────────────
// Test helpers
// ─────────────────────────────────────────────────────────────

if (import.meta.env.DEV) {
  ;(globalThis as Record<string, unknown>).__i18n = {
    __setLocaleForTest: (l: SupportedLocale) => {
      currentLocale = l
    },
    __resetForTest: () => {
      currentLocale = DEFAULT_LOCALE
      missingKeys.clear()
    },
    __missing: () => missingKeys,
  }
}
