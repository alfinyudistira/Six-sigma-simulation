/**
 * ============================================================================
 * AURORA/OS v2.0 — DESIGN TOKENS
 * Single source of truth for JS-side design values.
 * Mirrors CSS custom properties from `src/index.css`.
 * ============================================================================
 */

// ─────────────────────────────────────────────────────────────
// Fonts
// ─────────────────────────────────────────────────────────────

const FONT = {
  mono: "'Space Mono', ui-monospace, SFMono-Regular, Menlo, monospace",
  sans: "'DM Sans', ui-sans-serif, system-ui, -apple-system, sans-serif",
  display: "'Syne', ui-sans-serif, system-ui, sans-serif",
} as const

// ─────────────────────────────────────────────────────────────
// Colors
// ─────────────────────────────────────────────────────────────

const COLOR = {
  // Backgrounds
  bg: '#050A0F',
  bgDeep: '#020508',
  panel: '#080E14',
  surface: '#0D1520',
  surface2: '#131D2B',

  // Borders
  border: '#112233',
  borderHi: '#1D4268',

  // Brand / status
  cyan: '#00D4FF',
  cyanDeep: '#0099FF',
  cyanDim: '#00D4FF44',
  green: '#00FF9C',
  greenDim: '#00FF9C33',
  red: '#FF3B5C',
  redDim: '#FF3B5C44',
  yellow: '#FFD60A',
  yellowDim: '#FFD60A44',
  orange: '#FF9500',
  amber: '#FF8C00',
  violet: '#A78BFA',

  // Ink / text — kontras selaras dengan CSS
  text: '#E2EEF9',
  textMid: '#8AA8C6',
  textDim: '#6E8DAD',
  textLow: '#4A6785',
} as const

// ─────────────────────────────────────────────────────────────
// Chart palette (for recharts / chart.js / d3)
// ─────────────────────────────────────────────────────────────

const CHART = {
  series: [
    '#00D4FF', // cyan
    '#00FF9C', // green
    '#FFD60A', // yellow
    '#FF8C00', // amber
    '#FF3B5C', // red
    '#A78BFA', // violet
    '#0099FF', // cyanDeep
  ] as const,
  gradient: {
    cyan: ['#00D4FF', '#0099FF'] as const,
    green: ['#00FF9C', '#00C97D'] as const,
    red: ['#FF3B5C', '#FF6B81'] as const,
    violet: ['#A78BFA', '#7C3AED'] as const,
  },
  grid: '#112233',
  axis: '#6E8DAD',
  tooltipBg: '#080E14',
  tooltipBorder: '#1D4268',
} as const

// ─────────────────────────────────────────────────────────────
// CSS variable bridge — map JS keys → CSS var names
// ─────────────────────────────────────────────────────────────

const CSS_VARS = {
  // these match `src/index.css`
  bg: '--bg',
  bgDeep: '--bg-deep',
  panel: '--panel',
  surface: '--surface',
  surface2: '--surface-2',
  border: '--border',
  borderHi: '--border-hi',
  cyan: '--cyan',
  cyanDeep: '--cyan-deep',
  green: '--emerald',
  red: '--danger',
  yellow: '--warn',
  amber: '--amber',
  violet: '--violet',
  text: '--ink',
  textMid: '--ink-mid',
  textDim: '--ink-dim',
  textLow: '--ink-low',
} as const satisfies Partial<Record<keyof typeof COLOR, string>>

// ─────────────────────────────────────────────────────────────
// Breakpoints — sync with Tailwind config
// ─────────────────────────────────────────────────────────────

const BREAKPOINT = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1536,
} as const

// ─────────────────────────────────────────────────────────────
// Tokens
// ─────────────────────────────────────────────────────────────

export const tokens = {
  ...COLOR,

  // Chart palette (new)
  chart: CHART,

  // Typography
  /** @deprecated Gunakan `tokens.font.mono` */
  mono: FONT.mono,
  /** @deprecated Gunakan `tokens.font.sans` */
  sans: FONT.sans,
  font: FONT,

  fontSize: {
    xs: '0.75rem',
    sm: '0.875rem',
    base: '1rem',
    lg: '1.125rem',
    xl: '1.25rem',
    '2xl': '1.5rem',
    '3xl': '1.875rem',
    '4xl': '2.25rem',
  },

  lineHeight: {
    tight: '1.15',
    normal: '1.5',
    relaxed: '1.7',
  },

  // Shapes & spacing
  borderRadius: {
    sm: '4px',
    md: '8px',
    lg: '12px',
    xl: '16px',
    '2xl': '18px',
    full: '9999px',
  },

  spacing: {
    0: '0rem',
    1: '0.25rem',
    2: '0.5rem',
    3: '0.75rem',
    4: '1rem',
    5: '1.25rem',
    6: '1.5rem',
    8: '2rem',
    10: '2.5rem',
    12: '3rem',
    16: '4rem',
  },

  // Elevation — sinkron dengan `--z-*` di index.css
  zIndex: {
    base: 1,
    dropdown: 100,
    sticky: 200,
    onboarding: 250,
    modal: 300,
    popover: 320,
    tooltip: 350,
    toast: 400,
    cursor: 600,
    max: 9999,
  },

  // Timing (mirrors CSS transitions)
  duration: {
    fast: 140,
    smooth: 240,
    slow: 420,
  },

  breakpoint: BREAKPOINT,
} as const

// ─────────────────────────────────────────────────────────────
// Type helpers
// ─────────────────────────────────────────────────────────────

export type Token = typeof tokens
export type ColorToken = keyof typeof COLOR
export type BreakpointToken = keyof typeof BREAKPOINT

export type CSSVarToken = keyof typeof CSS_VARS

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

/** Runtime accessor — useful when token key is dynamic. */
export function getTokenValue<T extends keyof Token>(tokenPath: T): Token[T] {
  return tokens[tokenPath]
}

/**
 * Get the CSS var reference for a color token. Falls back to the raw hex
 * if there's no CSS var mapping.
 *
 * @example
 *   cssVar('cyan')  // → 'var(--cyan)'
 *   cssVar('chart') // → undefined (not a color)
 */
export function cssVar(name: CSSVarToken): string
export function cssVar(name: ColorToken): string
export function cssVar(name: string): string {
  const mapped = (CSS_VARS as Record<string, string | undefined>)[name]
  if (mapped) return `var(${mapped})`
  const hex = (COLOR as Record<string, string | undefined>)[name]
  return hex ?? name
}

/**
 * Apply alpha to a hex color. Returns `rgba()` string.
 *
 * @example
 *   alpha('#00D4FF', 0.5)  // → 'rgba(0, 212, 255, 0.5)'
 */
export function alpha(hex: string, opacity: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return hex
  const raw = m[1]
  if (!raw) return hex

  const expanded =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw

  const num = parseInt(expanded, 16)
  const r = (num >> 16) & 255
  const g = (num >> 8) & 255
  const b = num & 255
  const a = Math.max(0, Math.min(1, opacity))

  return `rgba(${r}, ${g}, ${b}, ${a})`
}

/**
 * Convert a hex color to `[r, g, b]` tuple — useful for canvas / WebGL.
 */
export function hexToRgb(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const raw = m[1]
  if (!raw) return null

  const expanded =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw

  const num = parseInt(expanded, 16)
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

/**
 * Media query helper — JS-side breakpoint check.
 *
 * @example
 *   isBreakpoint('md')  // → true if viewport >= 768px
 *   isBreakpoint('md', 'down')  // → true if viewport < 768px
 */
export function isBreakpoint(
  bp: BreakpointToken,
  direction: 'up' | 'down' = 'up',
): boolean {
  if (typeof window === 'undefined') return false
  const px = BREAKPOINT[bp]
  return direction === 'up'
    ? window.matchMedia(`(min-width: ${px}px)`).matches
    : window.matchMedia(`(max-width: ${px - 1}px)`).matches
}
