/**
 * ============================================================================
 * AURORA/OS v2.0 — SECURITY UTILITIES
 * Sanitization, validation, rate limiting, CSP injection, safe execution.
 * ============================================================================
 */

const MAX_STRING_LENGTH = 10_000

/**
 * Default CSP injected as `<meta http-equiv>`. Note:
 *   - `frame-ancestors` is NOT honored in meta CSP per spec (use HTTP header).
 *   - `report-uri` also ignores meta CSP.
 * Configure those via `vercel.json` / `_headers` / server middleware.
 */
const DEFAULT_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://api.anthropic.com https://generativelanguage.googleapis.com https://vitals.vercel-insights.com",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

// ─────────────────────────────────────────────────────────────
// STRING NORMALIZATION
// ─────────────────────────────────────────────────────────────

function normalizeString(input: unknown): string {
  let str = typeof input === 'string' ? input : String(input ?? '')
  if (str.length > MAX_STRING_LENGTH) {
    console.warn('[security] input truncated')
    str = str.slice(0, MAX_STRING_LENGTH)
  }
  return str.trim()
}

/** HTML-escape for safe insertion into innerHTML / text content. */
export function sanitizeText(input: unknown): string {
  const str = normalizeString(input)
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;')
}

/** Remove all HTML tags and comments. */
export function stripTags(input: unknown): string {
  const str = normalizeString(input)
  return str.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]*>/g, '')
}

/** Escape single attributes (for `attr="..."` contexts). */
export function escapeAttr(input: unknown): string {
  return normalizeString(input)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** Escape for URL query parameters (RFC 3986). */
export function escapeUrl(input: unknown): string {
  return encodeURIComponent(normalizeString(input))
}

export function clampString(input: string, max = 255): string {
  return input.slice(0, max)
}

// ─────────────────────────────────────────────────────────────
// TYPE GUARDS
// ─────────────────────────────────────────────────────────────

export function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0
}

export function isPositiveNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0
}

export function isValidEmail(email: string): boolean {
  // Simple, practical — not RFC 5322 exhaustive.
  return /^[^\s@]+@([^\s@]+\.)+[^\s@]+$/.test(email)
}

export function isValidUUID(uuid: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    uuid,
  )
}

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return (
    typeof v === 'object' &&
    v !== null &&
    Object.getPrototypeOf(v) === Object.prototype
  )
}

/** Fast non-cryptographic hash — DO NOT use for passwords/tokens. */
export function simpleHash(str: string): number {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i)
    hash |= 0
  }
  return hash
}

// ─────────────────────────────────────────────────────────────
// NUMBER SAFETY
// ─────────────────────────────────────────────────────────────

interface SafeNumberOptions {
  min?: number
  max?: number
  fallback?: number
  allowNaN?: boolean
}

export function safeNumber(
  input: unknown,
  {
    min = -Infinity,
    max = Infinity,
    fallback = 0,
    allowNaN = false,
  }: SafeNumberOptions = {},
): number {
  const n = typeof input === 'number' ? input : Number(String(input).trim())
  if (!Number.isFinite(n)) {
    return allowNaN && Number.isNaN(n) ? NaN : fallback
  }
  const clamped = Math.min(max, Math.max(min, n))
  return Number.isFinite(clamped) ? clamped : fallback
}

// ─────────────────────────────────────────────────────────────
// JSON SAFETY
// ─────────────────────────────────────────────────────────────

export function safeJSONParse<T>(
  raw: string | null | undefined,
  fallback: T,
  validate?: (data: unknown) => data is T,
): T {
  if (raw === null || raw === undefined) return fallback
  try {
    const parsed = JSON.parse(raw) as unknown
    if (validate && !validate(parsed)) {
      console.warn('[security] JSON validation failed')
      return fallback
    }
    return parsed as T
  } catch {
    return fallback
  }
}

// ─────────────────────────────────────────────────────────────
// PII REDACTION (for logs)
// ─────────────────────────────────────────────────────────────

const PII_PATTERNS: readonly [RegExp, string][] = [
  [/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email]'],
  [/\b\d{16}\b/g, '[card]'],
  [/\b\d{3}-\d{2}-\d{4}\b/g, '[ssn]'],
  [/\b(?:\+?62|0)8\d{7,11}\b/g, '[phone]'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[ip]'],
] as const

/** Redact obvious PII from log lines before shipping to server. */
export function redactPII(input: string): string {
  let out = input
  for (const [pattern, replacement] of PII_PATTERNS) {
    out = out.replace(pattern, replacement)
  }
  return out
}

// ─────────────────────────────────────────────────────────────
// RATE LIMITER (SLIDING WINDOW)
// ─────────────────────────────────────────────────────────────

export interface RateLimiterOpts {
  maxCalls: number
  windowMs: number
}

export class RateLimiter {
  private calls: number[] = []
  private readonly maxCalls: number
  private readonly windowMs: number

  constructor(opts: RateLimiterOpts) {
    this.maxCalls = Math.max(1, Math.floor(opts.maxCalls))
    this.windowMs = Math.max(1, opts.windowMs)
  }

  private cleanup(now: number): void {
    this.calls = this.calls.filter((t) => now - t < this.windowMs)
  }

  check(): boolean {
    const now = Date.now()
    this.cleanup(now)
    if (this.calls.length >= this.maxCalls) return false
    this.calls.push(now)
    return true
  }

  remaining(): number {
    const now = Date.now()
    this.cleanup(now)
    return Math.max(0, this.maxCalls - this.calls.length)
  }

  resetIn(): number {
    if (!this.calls.length) return 0
    const oldest = Math.min(...this.calls)
    return Math.max(0, this.windowMs - (Date.now() - oldest))
  }

  reset(): void {
    this.calls = []
  }
}

export const aiCallLimiter = new RateLimiter({ maxCalls: 10, windowMs: 60_000 })
export const exportLimiter = new RateLimiter({ maxCalls: 20, windowMs: 60_000 })
export const storageWriteLimiter = new RateLimiter({
  maxCalls: 100,
  windowMs: 10_000,
})

// ─────────────────────────────────────────────────────────────
// URL SAFETY
// ─────────────────────────────────────────────────────────────

const SAFE_PROTOCOLS = ['http:', 'https:'] as const

export function isSafeURL(url: string, allowlist?: string[]): boolean {
  try {
    const base =
      typeof window !== 'undefined' ? window.location?.href : 'http://localhost/'
    const parsed = new URL(url, base)
    if (!(SAFE_PROTOCOLS as readonly string[]).includes(parsed.protocol)) {
      return false
    }
    if (Array.isArray(allowlist) && allowlist.length) {
      return allowlist.some(
        (a) => parsed.hostname === a || parsed.hostname.endsWith(`.${a}`),
      )
    }
    return true
  } catch {
    return false
  }
}

// ─────────────────────────────────────────────────────────────
// CSP + CLICKJACKING
// ─────────────────────────────────────────────────────────────

const CSP_META_ATTR = 'data-ss-csp'

/**
 * Inject CSP via `<meta>`. Only use for defense-in-depth — prefer real
 * HTTP response headers via `vercel.json` / `_headers`.
 * `nonce` replaces the first `'unsafe-inline'` occurrence.
 */
export function injectCSPMeta(content?: string, nonce?: string): void {
  try {
    if (typeof document === 'undefined') return
    if (document.querySelector(`meta[${CSP_META_ATTR}]`)) return

    let finalContent = content ?? DEFAULT_CSP
    if (nonce && !finalContent.includes("'nonce-")) {
      finalContent = finalContent.replace(/'unsafe-inline'/, `'nonce-${nonce}'`)
    }

    const meta = document.createElement('meta')
    meta.setAttribute(CSP_META_ATTR, '1')
    meta.httpEquiv = 'Content-Security-Policy'
    meta.content = finalContent
    document.head.prepend(meta)
  } catch {
    /* no-op in restricted environments */
  }
}

export function removeCSPMeta(): void {
  try {
    if (typeof document === 'undefined') return
    document.querySelector(`meta[${CSP_META_ATTR}]`)?.remove()
  } catch {
    /* no-op */
  }
}

export function preventClickjacking(replaceContent = true): void {
  try {
    if (typeof window === 'undefined' || typeof document === 'undefined') return
    if (window.top !== window.self) {
      if (replaceContent) {
        document.documentElement.innerHTML = `
          <meta charset="utf-8">
          <style>body{font-family:system-ui,monospace;color:#b00;padding:2rem}</style>
          <p>Access denied: frame embedding not permitted.</p>
        `
      }
      try {
        window.top?.location.replace(window.location.href)
      } catch {
        /* cross-origin, ignore */
      }
    }
  } catch {
    /* no-op */
  }
}

// ─────────────────────────────────────────────────────────────
// SAFE EXECUTION + NONCE
// ─────────────────────────────────────────────────────────────

export function safeExecute<T>(
  fn: () => T,
  fallback: T,
  label = 'safeExecute',
): T {
  try {
    return fn()
  } catch (err) {
    console.error(`[security:${label}]`, err)
    return fallback
  }
}

/** Cryptographically random hex nonce (16 bytes = 32 chars). */
export function generateNonce(bytes = 16): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const buffer = new Uint8Array(bytes)
    crypto.getRandomValues(buffer)
    return Array.from(buffer, (b) => b.toString(16).padStart(2, '0')).join('')
  }
  return Math.random().toString(36).substring(2, 18)
}
