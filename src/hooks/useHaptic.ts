// src/hooks/useHaptic.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — useHaptic
 * Haptic feedback wrapper. Respects config toggle, safely no-ops on
 * unsupported devices. Includes pattern validation.
 * ============================================================================
 */

import { useCallback, useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useConfigStore } from '@/lib/config'
import { haptic as baseHaptic } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────
// Support detection — computed once at module load.
// navigator.vibrate availability can't change at runtime, so caching
// at module level avoids redundant property access per hook call.
// ─────────────────────────────────────────────────────────────

const isHapticSupported: boolean =
  typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function'

function safeTrigger(fn: () => void, enabled: boolean): void {
  if (!enabled || !isHapticSupported) return
  try {
    fn()
  } catch {
    // Haptics are non-critical UX enhancement — silently ignore failures.
  }
}

/** Sanitize a user-supplied pattern. Returns null if invalid. */
function sanitizePattern(pattern: number | number[]): number | number[] | null {
  if (typeof pattern === 'number') {
    return Number.isFinite(pattern) && pattern >= 0 ? Math.round(pattern) : null
  }
  if (Array.isArray(pattern) && pattern.length > 0) {
    const cleaned = pattern
      .filter((v) => Number.isFinite(v) && v >= 0)
      .map((v) => Math.round(v))
    return cleaned.length > 0 ? cleaned : null
  }
  return null
}

// ─────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────

export interface UseHapticResult {
  /** Whether haptic feedback is enabled in user config. */
  enabled: boolean
  /** Whether the device supports vibration. */
  isSupported: boolean

  // Intensity presets
  light: () => void
  medium: () => void
  heavy: () => void
  success: () => void
  error: () => void
  warning: () => void

  // Smart helpers
  impact: (level: 'low' | 'medium' | 'high') => void
  notify: (type: 'success' | 'error' | 'warning' | 'info') => void

  // Custom pattern
  pattern: (vibrationPattern: number | number[]) => void
  /** Alias for `pattern`. */
  vibrate: (vibrationPattern: number | number[]) => void
}

export function useHaptic(): UseHapticResult {
  const hapticsEnabled = useConfigStore(
    useShallow((state) => state.config.ui.hapticsEnabled),
  )

  // ── Basic presets ─────────────────────────────────────────
  const light = useCallback(
    () => safeTrigger(baseHaptic.light, hapticsEnabled),
    [hapticsEnabled],
  )
  const medium = useCallback(
    () => safeTrigger(baseHaptic.medium, hapticsEnabled),
    [hapticsEnabled],
  )
  const heavy = useCallback(
    () => safeTrigger(baseHaptic.heavy, hapticsEnabled),
    [hapticsEnabled],
  )
  const success = useCallback(
    () => safeTrigger(baseHaptic.success, hapticsEnabled),
    [hapticsEnabled],
  )
  const error = useCallback(
    () => safeTrigger(baseHaptic.error, hapticsEnabled),
    [hapticsEnabled],
  )
  const warning = useCallback(
    () => safeTrigger(baseHaptic.warning, hapticsEnabled),
    [hapticsEnabled],
  )

  // ── Smart helpers ─────────────────────────────────────────
  const impact = useCallback(
    (level: 'low' | 'medium' | 'high') => {
      if (!hapticsEnabled || !isHapticSupported) return
      switch (level) {
        case 'low':
          safeTrigger(baseHaptic.light, true)
          break
        case 'medium':
          safeTrigger(baseHaptic.medium, true)
          break
        case 'high':
          safeTrigger(baseHaptic.heavy, true)
          break
      }
    },
    [hapticsEnabled],
  )

  const notify = useCallback(
    (type: 'success' | 'error' | 'warning' | 'info') => {
      if (!hapticsEnabled || !isHapticSupported) return
      switch (type) {
        case 'success':
          safeTrigger(baseHaptic.success, true)
          break
        case 'error':
          safeTrigger(baseHaptic.error, true)
          break
        case 'warning':
          safeTrigger(baseHaptic.warning, true)
          break
        case 'info':
          safeTrigger(baseHaptic.light, true)
          break
      }
    },
    [hapticsEnabled],
  )

  // ── Pattern (with sanitization) ───────────────────────────
  const pattern = useCallback(
    (vibrationPattern: number | number[]) => {
      if (!hapticsEnabled || !isHapticSupported) return
      const clean = sanitizePattern(vibrationPattern)
      if (clean === null) {
        if (import.meta.env.DEV) {
          console.warn('[haptic] invalid pattern:', vibrationPattern)
        }
        return
      }
      try {
        navigator.vibrate(clean)
      } catch {
        /* silent */
      }
    },
    [hapticsEnabled],
  )

  // ── Stable return object ──────────────────────────────────
  return useMemo<UseHapticResult>(
    () => ({
      enabled: hapticsEnabled,
      isSupported: isHapticSupported,

      light,
      medium,
      heavy,
      success,
      error,
      warning,

      impact,
      notify,

      pattern,
      vibrate: pattern,
    }),
    [
      hapticsEnabled,
      light,
      medium,
      heavy,
      success,
      error,
      warning,
      impact,
      notify,
      pattern,
    ],
  )
}
