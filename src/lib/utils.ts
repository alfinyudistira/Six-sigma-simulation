/**
 * ============================================================================
 * AURORA/OS v2.0 — UTILITIES
 * Type-safe helpers for classnames, debounce, format, CSV, clipboard, etc.
 * ============================================================================
 */

import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

// ─────────────────────────────────────────────────────────────
// Classnames
// ─────────────────────────────────────────────────────────────

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs))
}

// ─────────────────────────────────────────────────────────────
// Function timing
// ─────────────────────────────────────────────────────────────

export interface DebouncedFunction<T extends (...args: never[]) => unknown> {
  (...args: Parameters<T>): void
  cancel: () => void
  flush: () => void
}

/**
 * Debounce with optional immediate invocation. `immediate: true` fires on
 * the leading edge (first call), then ignores until quiet.
 */
export function debounce<T extends (...args: never[]) => unknown>(
  fn: T,
  delay: number,
  opts: { immediate?: boolean } = {},
): DebouncedFunction<T> {
  if (!Number.isFinite(delay) || delay < 0) {
    throw new TypeError('delay must be a non-negative finite number')
  }

  let timer: ReturnType<typeof setTimeout> | null = null
  let lastArgs: Parameters<T> | null = null
  let leadingFired = false

  const invoke = (args: Parameters<T>) => {
    try {
      fn(...args)
    } catch (err) {
      // Preserve error but avoid unhandled crash inside setTimeout callback
      console.error('[debounce] callback threw', err)
    }
  }

  const debounced = ((...args: Parameters<T>) => {
    const isFirstCall = timer === null
    lastArgs = args
    if (timer) clearTimeout(timer)

    if (opts.immediate && isFirstCall && !leadingFired) {
      leadingFired = true
      invoke(args)
    }

    timer = setTimeout(() => {
      timer = null
      leadingFired = false
      const argsToCall = lastArgs
      lastArgs = null
      if (!opts.immediate && argsToCall !== null) invoke(argsToCall)
    }, delay)
  }) as DebouncedFunction<T>

  debounced.cancel = () => {
    if (timer) {
      clearTimeout(timer)
      timer = null
      lastArgs = null
      leadingFired = false
    }
  }

  debounced.flush = () => {
    if (timer && lastArgs !== null) {
      clearTimeout(timer)
      const argsToCall = lastArgs
      timer = null
      lastArgs = null
      leadingFired = false
      invoke(argsToCall)
    }
  }

  return debounced
}

/**
 * Throttle with leading (default) and optional trailing call.
 */
export function throttle<T extends (...args: never[]) => unknown>(
  fn: T,
  limit: number,
  opts: { trailing?: boolean } = {},
): (...args: Parameters<T>) => void {
  if (!Number.isFinite(limit) || limit < 0) {
    throw new TypeError('limit must be a non-negative finite number')
  }

  let inThrottle = false
  let lastArgs: Parameters<T> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null

  return (...args: Parameters<T>) => {
    if (!inThrottle) {
      fn(...args)
      inThrottle = true
      timer = setTimeout(() => {
        inThrottle = false
        if (opts.trailing && lastArgs) {
          const a = lastArgs
          lastArgs = null
          fn(...a)
        }
      }, limit)
    } else if (opts.trailing) {
      lastArgs = args
    }
  }
}

/**
 * Memoize a pure function. Uses JSON.stringify on args for the cache key.
 * Good enough for small arg lists; avoid for complex objects.
 */
export function memoize<T extends (...args: never[]) => unknown>(
  fn: T,
  opts: { maxSize?: number } = {},
): T {
  const cache = new Map<string, ReturnType<T>>()
  const maxSize = opts.maxSize ?? 100

  return ((...args: Parameters<T>) => {
    const key = JSON.stringify(args)
    if (cache.has(key)) return cache.get(key) as ReturnType<T>

    const result = fn(...args) as ReturnType<T>
    cache.set(key, result)

    if (cache.size > maxSize) {
      const firstKey = cache.keys().next().value
      if (firstKey !== undefined) cache.delete(firstKey)
    }

    return result
  }) as T
}

/** Retry a promise-returning function with exponential backoff. */
export async function retry<T>(
  fn: () => Promise<T>,
  opts: { attempts?: number; baseDelayMs?: number; shouldRetry?: (err: unknown) => boolean } = {},
): Promise<T> {
  const attempts = opts.attempts ?? 3
  const baseDelay = opts.baseDelayMs ?? 200
  const shouldRetry = opts.shouldRetry ?? (() => true)

  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (err) {
      lastError = err
      if (!shouldRetry(err) || i === attempts - 1) throw err
      await sleep(baseDelay * 2 ** i)
    }
  }
  throw lastError
}

// ─────────────────────────────────────────────────────────────
// Promise helpers
// ─────────────────────────────────────────────────────────────

export const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/** Poll a predicate until true or timeout. */
export async function waitFor(
  predicate: () => boolean | Promise<boolean>,
  opts: { timeoutMs?: number; intervalMs?: number; signal?: AbortSignal } = {},
): Promise<boolean> {
  const timeout = opts.timeoutMs ?? 5000
  const interval = opts.intervalMs ?? 50
  const deadline = Date.now() + timeout

  while (Date.now() < deadline) {
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (await predicate()) return true
    await sleep(interval, opts.signal)
  }
  return false
}

// ─────────────────────────────────────────────────────────────
// Haptic feedback
// ─────────────────────────────────────────────────────────────

const canVibrate =
  typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

const vibrate = (pattern: number | number[]) => {
  if (!canVibrate) return
  try {
    navigator.vibrate(pattern)
  } catch {
    /* ignored */
  }
}

export const haptic = {
  light: () => vibrate(10),
  medium: () => vibrate(25),
  heavy: () => vibrate(50),
  success: () => vibrate([10, 50, 10]),
  error: () => vibrate([50, 30, 50]),
  warning: () => vibrate([30]),
}

// ─────────────────────────────────────────────────────────────
// View Transition API
// ─────────────────────────────────────────────────────────────

type DocumentWithViewTransition = Document & {
  startViewTransition?: (
    cb: () => void | Promise<void>,
  ) => { finished?: Promise<void> }
}

export async function viewTransition(
  callback: () => void | Promise<void>,
): Promise<void> {
  if (typeof document !== 'undefined') {
    const doc = document as DocumentWithViewTransition
    if (typeof doc.startViewTransition === 'function') {
      const transition = doc.startViewTransition(callback)
      await transition?.finished
      return
    }
  }
  await callback()
}

// ─────────────────────────────────────────────────────────────
// Number / currency formatting
// ─────────────────────────────────────────────────────────────

const numberFormatterCache = new Map<string, Intl.NumberFormat>()

function getNumberFormatter(
  options: Intl.NumberFormatOptions,
  locale?: string,
): Intl.NumberFormat {
  const key = `${locale ?? 'default'}|${JSON.stringify(options)}`
  const cached = numberFormatterCache.get(key)
  if (cached) return cached
  const formatter = new Intl.NumberFormat(locale, options)
  numberFormatterCache.set(key, formatter)
  return formatter
}

export function formatNumber(
  n: number,
  decimals = 0,
  locale?: string,
): string {
  if (!Number.isFinite(n)) return '0'
  return getNumberFormatter(
    { minimumFractionDigits: decimals, maximumFractionDigits: decimals },
    locale,
  ).format(n)
}

export function formatCompact(n: number, locale?: string): string {
  if (!Number.isFinite(n)) return '0'
  return getNumberFormatter(
    { notation: 'compact', maximumFractionDigits: 1 },
    locale,
  ).format(n)
}

export function formatCurrency(
  n: number,
  currency: string,
  compact = true,
  locale?: string,
): string {
  if (!Number.isFinite(n)) return `${currency} 0`
  const options: Intl.NumberFormatOptions = {
    style: 'currency',
    currency,
    maximumFractionDigits: compact ? 1 : 0,
  }
  if (compact) options.notation = 'compact'
  return getNumberFormatter(options, locale).format(n)
}

export function formatIDR(n: number): string {
  if (!Number.isFinite(n)) return 'Rp0'
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  if (abs >= 1e12) return `${sign}Rp${(abs / 1e12).toFixed(1)}T`
  if (abs >= 1e9) return `${sign}Rp${(abs / 1e9).toFixed(1)}M`
  if (abs >= 1e6) return `${sign}Rp${Math.round(abs / 1e6)}Jt`
  if (abs >= 1e3) return `${sign}Rp${Math.round(abs / 1e3)}K`
  return `${sign}Rp${getNumberFormatter(
    { maximumFractionDigits: 0 },
    'id-ID',
  ).format(Math.round(abs))}`
}

export function createCurrencyFmt(currencyCode: string, locale?: string) {
  const sym =
    ({
      USD: '$',
      IDR: 'Rp',
      EUR: '€',
      GBP: '£',
      SGD: 'S$',
      AUD: 'A$',
      JPY: '¥',
      MYR: 'RM',
    } as Record<string, string>)[currencyCode] ?? `${currencyCode} `

  return {
    sym,
    fmt: (n: number) => formatCurrency(n, currencyCode, true, locale),
    fmtFull: (n: number) => formatCurrency(n, currencyCode, false, locale),
  }
}

/** Format file size — `formatBytes(1536) === '1.5 KB'`. */
export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${value.toFixed(decimals)} ${units[i]}`
}

/** Format duration — `formatDuration(125000) === '2m 5s'`. */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0s'
  const totalSeconds = Math.floor(ms / 1000)
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60

  const parts: string[] = []
  if (hours) parts.push(`${hours}h`)
  if (minutes) parts.push(`${minutes}m`)
  if (seconds || parts.length === 0) parts.push(`${seconds}s`)
  return parts.join(' ')
}

/** Relative time — `formatRelativeTime(-30_000) === '30 seconds ago'`. */
export function formatRelativeTime(
  timestampMs: number,
  nowMs: number = Date.now(),
  locale?: string,
): string {
  const deltaSeconds = Math.round((timestampMs - nowMs) / 1000)
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const thresholds: [Intl.RelativeTimeFormatUnit, number][] = [
    ['year', 60 * 60 * 24 * 365],
    ['month', 60 * 60 * 24 * 30],
    ['day', 60 * 60 * 24],
    ['hour', 60 * 60],
    ['minute', 60],
    ['second', 1],
  ]

  for (const [unit, secondsInUnit] of thresholds) {
    if (Math.abs(deltaSeconds) >= secondsInUnit) {
      return fmt.format(Math.round(deltaSeconds / secondsInUnit), unit)
    }
  }
  return fmt.format(deltaSeconds, 'second')
}

// ─────────────────────────────────────────────────────────────
// Math helpers
// ─────────────────────────────────────────────────────────────

export const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, n))

export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * clamp(t, 0, 1)

// ─────────────────────────────────────────────────────────────
// Array helpers
// ─────────────────────────────────────────────────────────────

export function chunk<T>(arr: readonly T[], size: number): T[][] {
  if (size <= 0) throw new RangeError('chunk size must be > 0')
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size))
  }
  return out
}

export function groupBy<T, K extends string | number>(
  arr: readonly T[],
  keyFn: (item: T) => K,
): Record<K, T[]> {
  const out = {} as Record<K, T[]>
  for (const item of arr) {
    const key = keyFn(item)
    if (!out[key]) out[key] = []
    out[key]!.push(item)
  }
  return out
}

export function unique<T>(arr: readonly T[]): T[] {
  return Array.from(new Set(arr))
}

export function uniqueBy<T, K>(
  arr: readonly T[],
  keyFn: (item: T) => K,
): T[] {
  const seen = new Set<K>()
  const out: T[] = []
  for (const item of arr) {
    const key = keyFn(item)
    if (!seen.has(key)) {
      seen.add(key)
      out.push(item)
    }
  }
  return out
}

// ─────────────────────────────────────────────────────────────
// Object helpers
// ─────────────────────────────────────────────────────────────

export function pick<T extends object, K extends keyof T>(
  obj: T,
  keys: readonly K[],
): Pick<T, K> {
  const out = {} as Pick<T, K>
  for (const k of keys) {
    if (k in obj) out[k] = obj[k]
  }
  return out
}

export function omit<T extends object, K extends keyof T>(
  obj: T,
  keys: readonly K[],
): Omit<T, K> {
  const keySet = new Set<keyof T>(keys)
  const out = { ...obj }
  for (const k of keySet) delete out[k]
  return out as Omit<T, K>
}

export function isEmpty(value: unknown): boolean {
  if (value == null) return true
  if (typeof value === 'string') return value.trim().length === 0
  if (Array.isArray(value)) return value.length === 0
  if (value instanceof Map || value instanceof Set) return value.size === 0
  if (typeof value === 'object') return Object.keys(value).length === 0
  return false
}

/** Type-safe `Object.entries` retaining key type. */
export function entriesOf<T extends Record<string, unknown>>(
  obj: T,
): [keyof T, T[keyof T]][] {
  return Object.entries(obj) as [keyof T, T[keyof T]][]
}

/** Type-safe `Object.keys`. */
export function keysOf<T extends Record<string, unknown>>(obj: T): (keyof T)[] {
  return Object.keys(obj) as (keyof T)[]
}

// ─────────────────────────────────────────────────────────────
// Fuzzy matching + typo correction
// ─────────────────────────────────────────────────────────────

export function normalizeHeader(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function bigrams(s: string): Set<string> {
  const set = new Set<string>()
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
  return set
}

export interface FuzzyMatch<T extends string = string> {
  match: T
  score: number
}

/**
 * Fuzzy-match a header against candidates using bigram Jaccard similarity.
 * Returns the best match above threshold, or `null`.
 */
export function fuzzyMatchHeader<T extends string>(
  header: string,
  candidates: readonly T[],
  threshold = 0.7,
): T | null {
  const h = normalizeHeader(header)
  if (!h) return null
  const A = bigrams(h)
  let best: T | null = null
  let bestScore = 0

  for (const c of candidates) {
    const n = normalizeHeader(c)
    const B = bigrams(n)
    let intersection = 0
    A.forEach((x) => {
      if (B.has(x)) intersection++
    })
    const union = new Set([...A, ...B]).size
    const score = union === 0 ? 0 : intersection / union
    if (score > bestScore && score >= threshold) {
      bestScore = score
      best = c
    }
  }
  return best
}

/** Same as `fuzzyMatchHeader` but returns score for UI confidence display. */
export function fuzzyMatchHeaderScored<T extends string>(
  header: string,
  candidates: readonly T[],
  threshold = 0.7,
): FuzzyMatch<T> | null {
  const h = normalizeHeader(header)
  if (!h) return null
  const A = bigrams(h)
  let best: FuzzyMatch<T> | null = null

  for (const c of candidates) {
    const n = normalizeHeader(c)
    const B = bigrams(n)
    let intersection = 0
    A.forEach((x) => {
      if (B.has(x)) intersection++
    })
    const union = new Set([...A, ...B]).size
    const score = union === 0 ? 0 : intersection / union
    if (score >= threshold && (!best || score > best.score)) {
      best = { match: c, score }
    }
  }
  return best
}

const TYPO_MAP: Record<string, string> = {
  sevrity: 'severity',
  occurance: 'occurrence',
  detectability: 'detection',
  liklyhood: 'likelihood',
  proability: 'probability',
  defenition: 'definition',
  mesure: 'measure',
  analsis: 'analysis',
  improvment: 'improvement',
  conrtol: 'control',
  proceess: 'process',
  eficiency: 'efficiency',
  mesurment: 'measurement',
}

export function autoCorrectTypo(text: string): string {
  if (typeof text !== 'string') return ''
  return text.replace(/\b\w+\b/g, (word) => TYPO_MAP[word.toLowerCase()] ?? word)
}

/** Escape regex special chars for use in `new RegExp(escaped)`. */
export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// ─────────────────────────────────────────────────────────────
// Storage key helpers
// ─────────────────────────────────────────────────────────────

const STORAGE_PREFIX = 'ss_v3'

export function storageKey(module: string, key: string): string {
  return `${STORAGE_PREFIX}:${module}:${key}`
}

// ─────────────────────────────────────────────────────────────
// CSV — safe against formula injection + generic file download
// ─────────────────────────────────────────────────────────────

const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/

function csvEscapeCell(value: unknown): string {
  if (value == null) return ''
  // Keep numbers as-is (negative numbers shouldn't be quoted)
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }

  let s = String(value)
  // Prevent Excel formula injection (`=cmd|...`, `+SUM(...)`, etc.)
  if (CSV_FORMULA_PREFIX.test(s)) s = `'${s}`
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

/**
 * Convert rows to CSV string. Supports either:
 *   - array of plain objects (columns inferred from first row keys), or
 *   - array of arrays + explicit header list.
 */
export function toCSV(
  rows: readonly Record<string, unknown>[],
  headers?: readonly string[],
): string {
  if (!rows.length) return ''
  const first = rows[0]
  if (!first) return ''
  const cols = headers ?? Object.keys(first)

  const lines = [
    cols.map((c) => csvEscapeCell(c)).join(','),
    ...rows.map((r) => cols.map((c) => csvEscapeCell(r[c])).join(',')),
  ]
  return lines.join('\n')
}

/** Download a Blob as a file. Returns true on success. */
export function downloadBlob(blob: Blob, filename: string): boolean {
  try {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    // Safari sometimes cancels download if we revoke immediately
    setTimeout(() => URL.revokeObjectURL(url), 100)
    return true
  } catch {
    return false
  }
}

export function downloadCSV(
  rows: readonly Record<string, unknown>[],
  filename: string,
  headers?: readonly string[],
): boolean {
  const csv = toCSV(rows, headers)
  if (!csv) return false
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
  return downloadBlob(blob, filename)
}

// ─────────────────────────────────────────────────────────────
// Clipboard
// ─────────────────────────────────────────────────────────────

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined') return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'absolute'
    textarea.style.left = '-9999px'
    document.body.appendChild(textarea)
    const selection = document.getSelection()
    const currentRange =
      selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    textarea.select()
    const success = document.execCommand('copy')
    textarea.remove()
    if (currentRange) {
      selection?.removeAllRanges()
      selection?.addRange(currentRange)
    }
    return success
  } catch {
    return false
  }
}

// ─────────────────────────────────────────────────────────────
// Misc
// ─────────────────────────────────────────────────────────────

export function randomId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
}

export function capitalize(str: string): string {
  if (!str) return ''
  return str.charAt(0).toUpperCase() + str.slice(1)
}

export function truncate(
  str: string,
  maxLength: number,
  ellipsis = '…',
): string {
  if (maxLength <= 0) return ''
  if (str.length <= maxLength) return str
  if (maxLength <= ellipsis.length) return ellipsis.slice(0, maxLength)
  return str.slice(0, maxLength - ellipsis.length) + ellipsis
}

export const isBrowser =
  typeof window !== 'undefined' && typeof document !== 'undefined'

export const noop = (): void => {}
