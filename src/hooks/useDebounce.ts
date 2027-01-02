
// src/hooks/useDebounce.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — useDebounce
 * Value debounce + callback debounce with leading/trailing/maxWait support.
 * ============================================================================
 */

import { useState, useEffect, useRef, useCallback } from 'react'

// ─────────────────────────────────────────────────────────────
// Value debounce (simple)
// ─────────────────────────────────────────────────────────────

/**
 * Debounce a value — returns the previous value until `delay` ms has passed
 * since the last change.
 */
export function useDebounce<T>(value: T, delay: number = 300): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value)

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedValue(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])

  return debouncedValue
}

export const useDebounceValue = useDebounce

// ─────────────────────────────────────────────────────────────
// Callback debounce
// ─────────────────────────────────────────────────────────────

export interface DebouncedCallbackOptions {
  /** Fire immediately on leading edge. Default: false. */
  leading?: boolean
  /** Fire on trailing edge after last call. Default: true. */
  trailing?: boolean
  /**
   * Guarantee invocation at least every `maxWait` ms during a burst.
   * Works for both leading-only and trailing-only modes.
   */
  maxWait?: number
}

export interface DebouncedFunction<T extends (...args: never[]) => unknown> {
  (...args: Parameters<T>): void
  cancel: () => void
  flush: () => ReturnType<T> | undefined
  isPending: () => boolean
}

interface DebounceState<T extends (...args: never[]) => unknown> {
  timer: ReturnType<typeof setTimeout> | null
  lastArgs: Parameters<T> | null
  lastInvokeTime: number
  firstCallInBurst: number
  isPending: boolean
}

/**
 * Debounce a callback with full leading/trailing/maxWait semantics.
 *
 * - `leading: true` → invoke immediately, then wait `wait` ms.
 * - `trailing: true` (default) → invoke after `wait` ms of silence.
 * - `maxWait` → force invoke if `maxWait` ms elapsed since first call in
 *   the current burst, even if calls keep arriving.
 *
 * @example
 *   const search = useDebouncedCallback((q: string) => fetch(q), 300)
 *   search('six sigma')  // fires once after 300ms of silence
 */
export function useDebouncedCallback<T extends (...args: never[]) => unknown>(
  fn: T,
  wait: number = 300,
  options: DebouncedCallbackOptions = {},
): DebouncedFunction<T> {
  const { leading = false, trailing = true, maxWait } = options

  const fnRef = useRef(fn)
  useEffect(() => {
    fnRef.current = fn
  }, [fn])

  const stateRef = useRef<DebounceState<T>>({
    timer: null,
    lastArgs: null,
    lastInvokeTime: 0,
    firstCallInBurst: 0,
    isPending: false,
  })

  const invoke = useCallback((time: number): ReturnType<T> | undefined => {
    const s = stateRef.current
    s.lastInvokeTime = time
    s.firstCallInBurst = 0
    if (s.lastArgs) {
      const args = s.lastArgs
      s.lastArgs = null
      return fnRef.current(...args) as ReturnType<T>
    }
    return undefined
  }, [])

  const startTimer = useCallback(
    (cb: () => void, ms: number) => {
      const s = stateRef.current
      if (s.timer) clearTimeout(s.timer)
      s.timer = setTimeout(cb, ms)
    },
    [],
  )

  const timerExpired = useCallback(() => {
    const s = stateRef.current
    s.timer = null
    if (trailing && s.lastArgs) {
      invoke(Date.now())
    }
    s.isPending = false
  }, [trailing, invoke])

  const debounced = useCallback(
    (...args: Parameters<T>) => {
      const s = stateRef.current
      const time = Date.now()
      const isFirstCallInBurst = !s.isPending

      if (isFirstCallInBurst) {
        s.firstCallInBurst = time
      }

      s.lastArgs = args
      s.isPending = true

      // Leading edge
      if (leading && isFirstCallInBurst) {
        invoke(time)
        startTimer(timerExpired, wait)
        return
      }

      // Compute remaining wait, accounting for maxWait
      let remaining = wait
      if (maxWait !== undefined && s.firstCallInBurst > 0) {
        const elapsed = time - s.firstCallInBurst
        const maxWaitRemaining = maxWait - elapsed
        if (maxWaitRemaining <= 0) {
          // Force invoke now — burst has exceeded maxWait
          if (s.timer) {
            clearTimeout(s.timer)
            s.timer = null
          }
          invoke(time)
          // Reset burst timer if trailing (next call starts a new burst)
          s.isPending = false
          return
        }
        remaining = Math.min(wait, maxWaitRemaining)
      }

      startTimer(timerExpired, remaining)
    },
    [wait, leading, maxWait, invoke, startTimer, timerExpired],
  )

  const cancel = useCallback(() => {
    const s = stateRef.current
    if (s.timer) {
      clearTimeout(s.timer)
      s.timer = null
    }
    s.lastArgs = null
    s.isPending = false
    s.firstCallInBurst = 0
    s.lastInvokeTime = 0
  }, [])

  const flush = useCallback((): ReturnType<T> | undefined => {
    const s = stateRef.current
    if (!s.isPending) return undefined
    if (s.timer) {
      clearTimeout(s.timer)
      s.timer = null
    }
    s.isPending = false
    if (s.lastArgs) {
      return invoke(Date.now())
    }
    return undefined
  }, [invoke])

  const isPending = useCallback(() => stateRef.current.isPending, [])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      const s = stateRef.current
      if (s.timer) clearTimeout(s.timer)
    }
  }, [])

  const result = debounced as DebouncedFunction<T>
  result.cancel = cancel
  result.flush = flush
  result.isPending = isPending
  return result
}
