// src/hooks/useOnboarding.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — useOnboarding
 * Versioned onboarding state with race-safe reads/writes and progress.
 * ============================================================================
 */

import { useEffect, useState, useCallback, useRef, useMemo } from 'react'
import { retrieve, persist, type RetrieveFn, type PersistFn } from '@/lib/storage'
import { feedback } from '@/lib/feedback'

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const ONBOARDING_BASE_KEY = 'seen_onboarding'
/** Bump when onboarding steps change — forces re-onboarding for existing users. */
const ONBOARDING_VERSION = 2
const STORAGE_KEY = `${ONBOARDING_BASE_KEY}_v${ONBOARDING_VERSION}` as const

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

interface OnboardingState {
  seen: boolean
  version: number
  /** Current step index (0-based) if onboarding is in progress. */
  step?: number
  /** Total steps (informational; used to compute progress). */
  totalSteps?: number
}

export interface UseOnboardingOptions {
  /** Show a welcome toast on first load. Default: false. */
  notifyOnFirstTime?: boolean
  /** Custom welcome message shown on first-time load. */
  welcomeMessage?: string
  /** Custom storage backend (for tests). */
  storage?: {
    retrieve?: RetrieveFn
    persist?: PersistFn
  }
}

export interface UseOnboardingResult {
  /** True if user has not yet completed the current version. */
  firstTime: boolean
  /** True while initial state is loading. */
  isLoading: boolean
  /** Derived: not loading and firstTime is decided. */
  ready: boolean
  /** Last error, if any. */
  error: Error | null
  /** Current step (0-based). Undefined until set. */
  step: number | undefined
  /** Mark onboarding as complete. Safe to call while loading. */
  markAsSeen: () => Promise<void>
  /** Update progress (step index). Persists immediately. */
  setStep: (step: number, totalSteps?: number) => Promise<void>
  /** Reset to first-time state (shows onboarding again). */
  resetOnboarding: () => Promise<void>
  /** DEV only — force-show onboarding. */
  forceShowOnboarding: () => Promise<void>
  /** DEV only — inspect raw storage. */
  debug: () => Promise<void>
  /** Internal metadata (key, version). */
  _meta: { key: string; version: number }
}

// ─────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────

export function useOnboarding(
  options: UseOnboardingOptions = {},
): UseOnboardingResult {
  const {
    notifyOnFirstTime = false,
    welcomeMessage = 'Selamat datang! Mari kita setup workspace kamu.',
    storage,
  } = options

  const retrieveFn = storage?.retrieve ?? retrieve
  const persistFn = storage?.persist ?? persist

  const [firstTime, setFirstTime] = useState<boolean>(false)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<Error | null>(null)
  const [step, setStepState] = useState<number | undefined>(undefined)

  const mountedRef = useRef(true)
  const abortControllerRef = useRef<AbortController | null>(null)
  /** Guards against reading results after a write has started. */
  const writeInFlightRef = useRef<Promise<void> | null>(null)

  const log = useCallback((...args: unknown[]) => {
    if (import.meta.env.DEV) {
      console.log(
        '%c[onboarding]',
        'color: #00D4FF; font-weight: bold',
        ...args,
      )
    }
  }, [])

  const toError = useCallback(
    (err: unknown): Error =>
      err instanceof Error ? err : new Error(String(err)),
    [],
  )

  // ── Write helper: await any in-flight write, then persist ─
  const writeState = useCallback(
    async (payload: OnboardingState): Promise<void> => {
      // Chain after any in-flight write so ordering is deterministic.
      if (writeInFlightRef.current) {
        try {
          await writeInFlightRef.current
        } catch {
          /* ignore previous write errors */
        }
      }

      const task = (async () => {
        try {
          await persistFn(STORAGE_KEY, payload, Infinity)
        } catch (err) {
          setError(toError(err))
          console.warn('[onboarding] persist failed', err)
          throw err
        }
      })()

      writeInFlightRef.current = task
      try {
        await task
      } finally {
        writeInFlightRef.current = null
      }
    },
    [persistFn, toError],
  )

  // ── markAsSeen ────────────────────────────────────────────
  const markAsSeen = useCallback(async () => {
    try {
      await writeState({ seen: true, version: ONBOARDING_VERSION })
      if (mountedRef.current) {
        setFirstTime(false)
        setStepState(undefined)
      }
      log('✅ completed onboarding (v' + ONBOARDING_VERSION + ')')
    } catch {
      // error already recorded by writeState
    }
  }, [writeState, log])

  // ── setStep ───────────────────────────────────────────────
  const setStep = useCallback(
    async (next: number, totalSteps?: number) => {
      if (mountedRef.current) setStepState(next)
      try {
        await writeState({
          seen: false,
          version: ONBOARDING_VERSION,
          step: next,
          totalSteps,
        })
      } catch {
        // error already recorded
      }
    },
    [writeState],
  )

  // ── resetOnboarding ───────────────────────────────────────
  const resetOnboarding = useCallback(async () => {
    try {
      await writeState({ seen: false, version: 0 })
      if (mountedRef.current) {
        setFirstTime(true)
        setStepState(undefined)
      }
      log('🔄 reset onboarding → first-time user')
    } catch {
      // error already recorded
    }
  }, [writeState, log])

  // ── forceShowOnboarding (DEV only) ────────────────────────
  const forceShowOnboarding = useCallback(async () => {
    if (!import.meta.env.DEV) return
    await resetOnboarding()
  }, [resetOnboarding])

  // ── Initial load ──────────────────────────────────────────
  useEffect(() => {
    mountedRef.current = true
    const abortController = new AbortController()
    abortControllerRef.current = abortController

    const check = async () => {
      try {
        const stored = await retrieveFn<OnboardingState | boolean>(
          STORAGE_KEY,
          { signal: abortController.signal },
        )

        if (abortController.signal.aborted) return

        // If a write started while we were loading, prefer the write's effect.
        // (The write will update state; just don't clobber it here.)
        if (writeInFlightRef.current) {
          return
        }

        let isFirst = true
        let restoredStep: number | undefined

        if (
          typeof stored === 'object' &&
          stored !== null &&
          'seen' in stored &&
          'version' in stored
        ) {
          isFirst = !stored.seen || stored.version !== ONBOARDING_VERSION
          if (!isFirst && typeof stored.step === 'number') {
            restoredStep = stored.step
          }
        } else if (typeof stored === 'boolean') {
          isFirst = stored !== true
        }

        if (mountedRef.current) {
          setFirstTime(isFirst)
          setStepState(restoredStep)
          setIsLoading(false)
          setError(null)

          if (isFirst) {
            log(
              '👋 first-time or outdated onboarding detected (v' +
                ONBOARDING_VERSION +
                ')',
            )
            if (notifyOnFirstTime) {
              try {
                feedback.notifyInfo(welcomeMessage, { duration: 6000 })
              } catch {
                /* silent */
              }
            }
          }
        }
      } catch (err) {
        const e = toError(err)
        if (e.name === 'AbortError') return
        if (mountedRef.current) {
          setFirstTime(true)
          setIsLoading(false)
          setError(e)
        }
        console.warn('[onboarding] failed to retrieve state', err)
      }
    }

    void check()

    return () => {
      mountedRef.current = false
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
        abortControllerRef.current = null
      }
    }
  }, [retrieveFn, notifyOnFirstTime, welcomeMessage, log, toError])

  // ── debug (DEV only) ──────────────────────────────────────
  const debug = useCallback(async () => {
    if (!import.meta.env.DEV) return
    try {
      const raw = await retrieveFn(STORAGE_KEY)
      console.log('[onboarding debug]', raw)
    } catch (err) {
      console.warn('[onboarding debug] failed', err)
    }
  }, [retrieveFn])

  // ── Derived ───────────────────────────────────────────────
  const ready = useMemo(() => !isLoading, [isLoading])

  return {
    firstTime,
    isLoading,
    ready,
    error,
    step,
    markAsSeen,
    setStep,
    resetOnboarding,
    forceShowOnboarding,
    debug,
    _meta: { key: STORAGE_KEY, version: ONBOARDING_VERSION },
  } as const
}
