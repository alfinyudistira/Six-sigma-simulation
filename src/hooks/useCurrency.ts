// src/hooks/useCurrency.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — useCurrency
 * Locale-aware currency & number formatting backed by Intl.
 * Single source of truth: i18n + company currency from Zustand.
 * ============================================================================
 */

import { useMemo, useCallback } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store/useAppStore'
import { useI18n } from '@/providers/I18nProvider'
import type { SupportedCurrency } from '@/lib/i18n'

// ─────────────────────────────────────────────────────────────
// Safe number coercion
// ─────────────────────────────────────────────────────────────

function safeNumber(n: unknown): number {
  if (typeof n === 'number' && Number.isFinite(n)) return n
  const coerced = Number(n)
  return Number.isFinite(coerced) ? coerced : 0
}

// ─────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────

export interface UseCurrencyResult {
  currency: SupportedCurrency
  locale: string

  /** Compact display (default). Locale-aware. `$1.3M` / `Rp1,3 jt`. */
  format: (n: number) => string
  /** Full number, no compact. `$1,250,000` / `Rp1.250.000`. */
  formatFull: (n: number) => string
  /** Signed delta. `+$1.5K` / `-$500` / `$0`. */
  formatDelta: (n: number) => string
  /** Range. `$1K — $2K`. */
  formatRange: (min: number, max: number) => string

  /** Non-compact Intl formatter (same as `formatFull`, kept for clarity). */
  formatIntl: (n: number, compact?: boolean) => string

  /** Plain number with decimals (no currency symbol). */
  formatNumber: (n: number, decimals?: number) => string
  /** Percent formatter (`n` in 0–100 range). */
  formatPercent: (n: number, decimals?: number) => string

  /** Helpers. */
  isZero: (n: number) => boolean
  isNegative: (n: number) => boolean
  isPositive: (n: number) => boolean

  /** Raw currency symbol. `$` / `Rp` / `€`. */
  symbol: string
}

const CURRENCY_SYMBOLS: Record<SupportedCurrency, string> = {
  USD: '$',
  IDR: 'Rp',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
  MYR: 'RM',
  SGD: 'S$',
  AUD: 'A$',
  CNY: '¥',
}

export function useCurrency(): UseCurrencyResult {
  const currency = useAppStore(
    useShallow((state) => state.company.currency),
  ) as SupportedCurrency

  const { locale, fmtCurrency, fmtNumber, fmtPercent } = useI18n()

  // ── Core formatters ───────────────────────────────────────
  const format = useCallback(
    (n: number): string => fmtCurrency(safeNumber(n), true),
    [fmtCurrency],
  )

  const formatFull = useCallback(
    (n: number): string => fmtCurrency(safeNumber(n), false),
    [fmtCurrency],
  )

  const formatIntl = useCallback(
    (n: number, compact = true): string =>
      fmtCurrency(safeNumber(n), compact),
    [fmtCurrency],
  )

  const formatDelta = useCallback(
    (n: number): string => {
      const val = safeNumber(n)
      if (val === 0) return format(0)
      const sign = val > 0 ? '+' : ''
      return `${sign}${format(Math.abs(val))}`
    },
    [format],
  )

  const formatRange = useCallback(
    (min: number, max: number): string =>
      `${format(safeNumber(min))} — ${format(safeNumber(max))}`,
    [format],
  )

  const formatNumberSafe = useCallback(
    (n: number, decimals = 0): string => fmtNumber(safeNumber(n), decimals),
    [fmtNumber],
  )

  const formatPercentSafe = useCallback(
    (n: number, decimals = 1): string => fmtPercent(safeNumber(n), decimals),
    [fmtPercent],
  )

  const isZero = useCallback((n: number): boolean => safeNumber(n) === 0, [])
  const isNegative = useCallback((n: number): boolean => safeNumber(n) < 0, [])
  const isPositive = useCallback((n: number): boolean => safeNumber(n) > 0, [])

  // ── Memoized return ───────────────────────────────────────
  return useMemo<UseCurrencyResult>(
    () => ({
      currency,
      locale,

      format,
      formatFull,
      formatIntl,
      formatDelta,
      formatRange,
      formatNumber: formatNumberSafe,
      formatPercent: formatPercentSafe,

      isZero,
      isNegative,
      isPositive,

      symbol: CURRENCY_SYMBOLS[currency] ?? `${currency} `,
    }),
    [
      currency,
      locale,
      format,
      formatFull,
      formatIntl,
      formatDelta,
      formatRange,
      formatNumberSafe,
      formatPercentSafe,
      isZero,
      isNegative,
      isPositive,
    ],
  )
}
