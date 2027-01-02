// src/hooks/useModulePersist.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — useModulePersist
 * Debounced persistence with change detection, save status, and retry.
 * ============================================================================
 */

import { useEffect, useRef, useCallback, useState, useMemo } from 'react'
import { persist } from '@/lib/storage'

export interface UseModulePersistOptions<T> {
  /** Debounce window before persisting (ms). Default: 800. */
  debounceMs?: number
  /** When false, effect and flush are no-ops. Default: true. */
  enabled?: boolean
  /** Custom serializer for change detection. Default: JSON.stringify. */
  serializer?: (value: T) => string
  /** Flush pending write on unmount. Default: true. */
  flushOnUnmount?: boolean
  /** Called on persist failure. */
  onError?: (error: unknown) => void
  /** Called after successful persist. */
  onSuccess?: () => void
  /** Retry attempts on failure. Default: 0 (no retry). */
  retries?: number
}

export interface UseModulePersistResult {
  /** Trigger immediate persist (bypass debounce). */
  flush: () => Promise<void>
  /** Cancel any pending write. */
  cancel: () => void
  /** True while a write is in flight. */
  isSaving: boolean
  /** Timestamp of last successful write (ms since epoch). */
  lastSavedAt: number | null
  /** Last error from a persist attempt. */
  lastError: Error | null
  /** Has the current value been persisted (no pending changes)? */
  isSaved: boolean
}

export function useModulePersist<T>(
  key: string,
  value: T,
  options: UseModulePersistOptions<T> = {},
): UseModulePersistResult {
  const {
    debounceMs = 800,
    enabled = true,
    serializer = JSON.stringify,
    flushOnUnmount = true,
    onError,
    onSuccess,
    retries = 0,
  } = options

  // ── Refs (stable across renders) ──────────────────────────
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSerializedRef = useRef<string | null>(null)
  const latestValueRef = useRef<T>(value)
  const keyRef = useRef(key)
  const enabledRef = useRef(enabled)
  const serializerRef = useRef(serializer)
  const onErrorRef = useRef(onError)
  const onSuccessRef = useRef(onSuccess)
  const flushOnUnmountRef = useRef(flushOnUnmount)
  const retriesRef = useRef(retries)

  // Sync latest values into refs each render.
  latestValueRef.current = value
  keyRef.current = key
  enabledRef.current = enabled
  serializerRef.current = serializer
  onErrorRef.current = onError
  onSuccessRef.current = onSuccess
  flushOnUnmountRef.current = flushOnUnmount
  retriesRef.current = retries

  // ── Save status state ─────────────────────────────────────
  const [isSaving, setIsSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [lastError, setLastError] = useState<Error | null>(null)

  // ── Helpers ───────────────────────────────────────────────
  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const toError = useCallback(
    (err: unknown): Error =>
      err instanceof Error ? err : new Error(String(err)),
    [],
  )

  const doPersist = useCallback(
    async (
      keyToWrite: string,
      val: T,
      serializedVal: string,
    ): Promise<boolean> => {
      const attempts = retriesRef.current + 1
      let lastErr: Error | null = null

      for (let i = 0; i < attempts; i++) {
        try {
          await persist(keyToWrite, val)
          lastSerializedRef.current = serializedVal
          setLastSavedAt(Date.now())
          setLastError(null)
          onSuccessRef.current?.()
          return true
        } catch (err) {
          lastErr = toError(err)
          // Exponential-ish backoff between retries
          if (i < attempts - 1) {
            await new Promise((r) => setTimeout(r, 100 * 2 ** i))
          }
        }
      }

      setLastError(lastErr)
      onErrorRef.current?.(lastErr)
      return false
    },
    [toError],
  )

  // ── Public: flush (immediate persist) ─────────────────────
  const flush = useCallback(async () => {
    if (!enabledRef.current) return
    clearTimer()

    const val = latestValueRef.current
    const currentKey = keyRef.current

    let serialized: string
    try {
      serialized = serializerRef.current(val)
    } catch (err) {
      const e = toError(err)
      setLastError(e)
      onErrorRef.current?.(e)
      return
    }

    if (serialized === lastSerializedRef.current) return

    setIsSaving(true)
    try {
      await doPersist(currentKey, val, serialized)
    } finally {
      setIsSaving(false)
    }
  }, [clearTimer, doPersist, toError])

  // ── Public: cancel ────────────────────────────────────────
  const cancel = useCallback(() => {
    clearTimer()
  }, [clearTimer])

  // ── Reset cache when key changes ──────────────────────────
  // Without this: if key changes but value stays same, we'd compare
  // serialized against a stale `lastSerializedRef` from the old key
  // and skip the write entirely.
  useEffect(() => {
    // On key change, clear pending timer + invalidate cache so we
    // definitely write to the new key.
    clearTimer()
    lastSerializedRef.current = null
  }, [key, clearTimer])

  // ── Debounced write effect ────────────────────────────────
  useEffect(() => {
    if (!enabled) {
      clearTimer()
      return
    }

    let serialized: string
    try {
      serialized = serializerRef.current(value)
    } catch (err) {
      // Serializer threw — surface to onError instead of silent skip.
      const e = toError(err)
      setLastError(e)
      onErrorRef.current?.(e)
      return
    }

    if (serialized === lastSerializedRef.current) return

    clearTimer()
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setIsSaving(true)
      void doPersist(key, value, serialized).finally(() => {
        setIsSaving(false)
      })
    }, debounceMs)

    return clearTimer
  }, [
    value,
    key,
    enabled,
    debounceMs,
    doPersist,
    clearTimer,
    serializer,
    toError,
  ])

  // ── Unmount flush ─────────────────────────────────────────
  useEffect(() => {
    return () => {
      if (flushOnUnmountRef.current) {
        void flush()
      } else {
        cancel()
      }
    }
    // Intentionally empty deps — runs only on unmount.
    // Uses refs to access latest values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Derived ───────────────────────────────────────────────
  const isSaved = useMemo(() => {
    if (!enabled) return true
    try {
      return serializerRef.current(value) === lastSerializedRef.current
    } catch {
      return false
    }
  }, [value, enabled])

  return { flush, cancel, isSaving, lastSavedAt, lastError, isSaved }
}
