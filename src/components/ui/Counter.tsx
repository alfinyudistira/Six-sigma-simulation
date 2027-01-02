// src/components/ui/Counter.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Counter
 * Animated number with reduced-motion, i18n locale, stable animation state.
 * ============================================================================
 */

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useHaptic } from '@/hooks'
import { useI18n } from '@/providers/I18nProvider'
import { tokens } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Reduced motion (single subscription, no double render)
// ─────────────────────────────────────────────────────────────

function subscribeReducedMotion(cb: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

function getReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    () => false,
  )
}

// ─────────────────────────────────────────────────────────────
// Easing
// ─────────────────────────────────────────────────────────────

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3)
export const easeOutQuart = (t: number): number => 1 - Math.pow(1 - t, 4)

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface CounterProps {
  /** Target value to display. */
  value: number
  /** Decimal places. Default: 0. */
  decimals?: number
  /** Animation duration in ms. Default: 1000. Use 0 to skip animation. */
  duration?: number
  /** Text color. Default: tokens.cyan. */
  color?: string
  /** Text before number. */
  prefix?: string
  /** Text after number. */
  suffix?: string
  className?: string
  /** Minimum delta to trigger animation. Default: 0.001. */
  minDelta?: number
  /** Easing function. Default: easeOutCubic. */
  easing?: (t: number) => number
  /** Locale for formatting. Default: i18n current locale. */
  locale?: string
  /** Fired when animation completes (or immediately if skipped). */
  onComplete?: (finalValue: number) => void
  /** Fire haptic when animation completes. Default: false. */
  hapticOnComplete?: boolean
  /** Override aria-label. */
  ariaLabel?: string
  /** Announce live changes to screen readers. Default: false. */
  live?: boolean
}

// ─────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────

export function Counter({
  value,
  decimals = 0,
  duration = 1000,
  color,
  prefix = '',
  suffix = '',
  className,
  minDelta = 0.001,
  easing = easeOutCubic,
  locale: localeProp,
  onComplete,
  hapticOnComplete = false,
  ariaLabel,
  live = false,
}: CounterProps) {
  // Use i18n locale if not provided
  const { locale: i18nLocale } = useI18n()
  const locale = localeProp ?? i18nLocale ?? 'en-US'

  const [display, setDisplay] = useState(value)
  const rafRef = useRef<number | null>(null)
  const displayedRef = useRef(value)
  const startTimeRef = useRef<number | null>(null)

  // Refs for callbacks — avoid restarting animation on identity change
  const onCompleteRef = useRef(onComplete)
  const hapticOnCompleteRef = useRef(hapticOnComplete)
  useEffect(() => {
    onCompleteRef.current = onComplete
  }, [onComplete])
  useEffect(() => {
    hapticOnCompleteRef.current = hapticOnComplete
  }, [hapticOnComplete])

  const { light } = useHaptic()
  const lightRef = useRef(light)
  useEffect(() => {
    lightRef.current = light
  }, [light])

  const prefersReducedMotion = usePrefersReducedMotion()
  const shouldAnimate = !prefersReducedMotion && duration > 0

  const formatter = useMemo(
    () =>
      new Intl.NumberFormat(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }),
    [locale, decimals],
  )

  const cancelAnimation = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    startTimeRef.current = null
  }, [])

  // ── Animation effect ──────────────────────────────────────
  useEffect(() => {
    const current = displayedRef.current
    const delta = Math.abs(value - current)

    // Skip animation for tiny change or reduced motion
    if (delta < minDelta || !shouldAnimate) {
      cancelAnimation()
      displayedRef.current = value
      setDisplay(value)
      onCompleteRef.current?.(value)
      if (hapticOnCompleteRef.current && delta > 0) {
        lightRef.current()
      }
      return
    }

    cancelAnimation()
    const baseValue = current
    const startTime = performance.now()

    const animate = (time: number) => {
      const elapsed = time - startTime
      const progress = Math.min(elapsed / duration, 1)
      const eased = easing(progress)
      const next = baseValue + (value - baseValue) * eased

      displayedRef.current = next
      setDisplay(next)

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(animate)
      } else {
        displayedRef.current = value
        setDisplay(value)
        rafRef.current = null
        startTimeRef.current = null
        onCompleteRef.current?.(value)
        if (hapticOnCompleteRef.current) {
          lightRef.current()
        }
      }
    }

    rafRef.current = requestAnimationFrame(animate)
    return cancelAnimation
    // Only animate when value/duration/easing/minDelta/shouldAnimate change
    // Callbacks are accessed via refs — no restarts on identity change
  }, [value, duration, easing, minDelta, shouldAnimate, cancelAnimation])

  // ── Cleanup on unmount ────────────────────────────────────
  useEffect(() => cancelAnimation, [cancelAnimation])

  const formatted = useMemo(() => formatter.format(display), [display, formatter])

  return (
    <span
      className={className}
      style={{
        color: color ?? tokens.cyan,
        fontWeight: 700,
        fontVariantNumeric: 'tabular-nums',
      }}
      aria-label={ariaLabel ?? `${prefix}${value}${suffix}`}
      // Only announce live updates when explicitly opted in
      role={live ? 'status' : undefined}
      aria-live={live ? 'polite' : undefined}
      aria-atomic={live ? 'true' : undefined}
    >
      {prefix}
      {/* aria-hidden on formatted text so screen reader uses aria-label */}
      <span aria-hidden="true">{formatted}</span>
      {suffix}
    </span>
  )
}
