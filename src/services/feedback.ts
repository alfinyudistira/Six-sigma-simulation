// src/services/feedback.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — FEEDBACK SERVICE
 * React-facing toast store. Bridges imperative `lib/feedback` notifications
 * into Zustand state with timer management, progress, and lifecycle cleanup.
 * ============================================================================
 */

import { create } from 'zustand'
import { devtools } from 'zustand/middleware'
import { feedback } from '@/lib/feedback'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type ToastType = 'success' | 'error' | 'warning' | 'info' | 'loading'
export type ToastPriority = 'low' | 'normal' | 'critical'

export interface ToastAction {
  label: string
  onClick: () => void
}

export interface Toast {
  id: string
  type: ToastType
  title: string
  message?: string | undefined
  duration: number
  action?: ToastAction | undefined
  progress?: number | undefined
  priority: ToastPriority
  /** When false, user cannot click to dismiss (e.g. critical errors). */
  dismissible: boolean
  createdAt: number
  /** Fired when toast is dismissed (auto or manual). */
  onDismiss?: (() => void) | undefined
  /** Replaced an existing toast with the same signature. */
  replaced?: boolean | undefined
}

export interface ToastPayload {
  id?: string | undefined
  type: ToastType
  title: string
  message?: string | undefined
  duration?: number | undefined
  action?: ToastAction | undefined
  progress?: number | undefined
  priority?: ToastPriority | undefined
  dismissible?: boolean | undefined
  onDismiss?: (() => void) | undefined
}

export interface ToastAddOptions {
  /** Replace an existing toast with same title + type. */
  replace?: boolean | undefined
  /** Skip if a toast with same title + type already visible. Returns its id. */
  dedupe?: boolean | undefined
}

export interface ToastStats {
  totalAdded: number
  totalDismissed: number
  totalAutoDismissed: number
  totalUserDismissed: number
  activeCount: number
}

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const MAX_TOASTS = 5
const DEFAULT_DURATIONS: Record<ToastType, number> = {
  success: 4000,
  info: 3500,
  warning: 4500,
  error: 6000,
  loading: 0, // sticky
}

// ─────────────────────────────────────────────────────────────
// Timers + stats (module-scoped, not reactive)
// ─────────────────────────────────────────────────────────────

const timers = new Map<string, ReturnType<typeof setTimeout>>()
const dismissed = new Set<string>() // toast ids that have already settled

let totalAdded = 0
let totalDismissed = 0
let totalAutoDismissed = 0
let totalUserDismissed = 0

function generateId(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID()
  }
  return `toast_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 9)}`
}

function clearTimer(id: string): void {
  const timer = timers.get(id)
  if (timer) {
    clearTimeout(timer)
    timers.delete(id)
  }
}

function scheduleAutoDismiss(
  id: string,
  duration: number,
  dismissFn: (toastId: string, byAuto: boolean) => void,
): void {
  clearTimer(id)
  if (duration > 0) {
    const timer = setTimeout(() => {
      timers.delete(id)
      dismissFn(id, true)
    }, duration)
    timers.set(id, timer)
  }
}

function clearAllTimers(): void {
  for (const id of Array.from(timers.keys())) clearTimer(id)
}

// ─────────────────────────────────────────────────────────────
// Store
// ─────────────────────────────────────────────────────────────

interface FeedbackState {
  toasts: Toast[]

  add: (toast: ToastPayload, options?: ToastAddOptions) => string
  update: (id: string, patch: Partial<Toast>) => void
  /** Update progress (0-100) for loading toasts. */
  updateProgress: (id: string, progress: number) => void
  dismiss: (id: string) => void
  dismissAll: () => void
  removeByType: (type: ToastType) => void
  getById: (id: string) => Toast | undefined
  getStats: () => ToastStats

  success: (title: string, message?: string) => string
  error: (title: string, message?: string) => string
  warning: (title: string, message?: string) => string
  info: (title: string, message?: string) => string
  loading: (title: string, message?: string) => string

  promise: <T>(
    promise: Promise<T>,
    messages: { loading: string; success: string; error: string },
  ) => Promise<T>
}

export const useFeedback = create<FeedbackState>()(
  devtools(
    (set, get) => ({
      toasts: [],

      add: (payload, options = {}) => {
        const type = payload.type
        const now = Date.now()
        const duration =
          payload.duration ?? DEFAULT_DURATIONS[type]
        const priority = payload.priority ?? 'normal'
        const dismissible = payload.dismissible ?? priority !== 'critical'

        // ---- dedupe ----
        if (options.dedupe) {
          const existing = get().toasts.find(
            (t) => t.title === payload.title && t.type === type,
          )
          if (existing) return existing.id
        }

        const id = payload.id || generateId()
        const baseToast: Toast = {
          id,
          type,
          title: payload.title,
          message: payload.message,
          duration,
          action: payload.action,
          progress: payload.progress,
          priority,
          dismissible,
          createdAt: now,
          onDismiss: payload.onDismiss,
          replaced: false,
        }

        const evictedIds: string[] = []
        let finalId = id
        let finalDuration = duration

        set((state) => {
          // ---- replace existing (same title + type) ----
          if (options.replace) {
            const idx = state.toasts.findIndex(
              (t) => t.title === baseToast.title && t.type === baseToast.type,
            )
            const existing = idx !== -1 ? state.toasts[idx] : undefined
            if (existing) {
              if (existing.id !== baseToast.id) {
                evictedIds.push(existing.id)
                dismissed.add(existing.id)
              }
              const next = [...state.toasts]
              const merged: Toast = {
                ...existing,
                ...baseToast,
                replaced: true,
              }
              next[idx] = merged
              finalId = merged.id
              finalDuration = merged.duration
              return { toasts: next }
            }
          }

          // ---- evict oldest if over capacity ----
          const combined = [...state.toasts, baseToast]
          if (combined.length > MAX_TOASTS) {
            const overflow = combined.length - MAX_TOASTS
            for (let i = 0; i < overflow; i++) {
              const dropped = combined[i]
              if (dropped) {
                evictedIds.push(dropped.id)
                dismissed.add(dropped.id)
              }
            }
            return { toasts: combined.slice(-MAX_TOASTS) }
          }
          return { toasts: combined }
        })

        totalAdded++
        for (const evictedId of evictedIds) clearTimer(evictedId)
        scheduleAutoDismiss(finalId, finalDuration, (id, byAuto) =>
          get().dismiss(id, byAuto),
        )

        return finalId
      },

      update: (id, patch) => {
        // Guard: don't update a dismissed toast
        if (dismissed.has(id)) return

        let found = false
        set((state) => {
          const idx = state.toasts.findIndex((t) => t.id === id)
          const existing = idx !== -1 ? state.toasts[idx] : undefined
          if (!existing) return state
          found = true
          const next = [...state.toasts]
          next[idx] = { ...existing, ...patch }
          return { toasts: next }
        })

        if (found && patch.duration !== undefined) {
          scheduleAutoDismiss(id, patch.duration, (tid, byAuto) =>
            get().dismiss(tid, byAuto),
          )
        }
      },

      updateProgress: (id, progress) => {
        if (dismissed.has(id)) return
        set((state) => {
          const idx = state.toasts.findIndex((t) => t.id === id)
          const existing = idx !== -1 ? state.toasts[idx] : undefined
          if (!existing) return state
          const next = [...state.toasts]
          next[idx] = {
            ...existing,
            progress: Math.max(0, Math.min(100, progress)),
          }
          return { toasts: next }
        })
      },

      dismiss: ((id: string, byAuto: boolean = false) => {
        clearTimer(id)
        const target = get().toasts.find((t) => t.id === id)
        if (!target) return
        if (!target.dismissible && !byAuto) return

        dismissed.add(id)
        totalDismissed++
        if (byAuto) totalAutoDismissed++
        else totalUserDismissed++

        // Fire onDismiss callback (used by notifyConfirm)
        try {
          target.onDismiss?.()
        } catch (err) {
          console.error('[feedback] onDismiss threw:', err)
        }

        set((state) => ({
          toasts: state.toasts.filter((t) => t.id !== id),
        }))
      }) as FeedbackState['dismiss'],

      dismissAll: () => {
        clearAllTimers()
        const current = get().toasts
        for (const t of current) {
          dismissed.add(t.id)
          try {
            t.onDismiss?.()
          } catch (err) {
            console.error('[feedback] onDismiss threw:', err)
          }
          totalDismissed++
          totalUserDismissed++
        }
        set({ toasts: [] })
      },

      removeByType: (type) => {
        const removed = get().toasts.filter((t) => t.type === type)
        for (const t of removed) {
          clearTimer(t.id)
          dismissed.add(t.id)
          try {
            t.onDismiss?.()
          } catch (err) {
            console.error('[feedback] onDismiss threw:', err)
          }
        }
        set((state) => ({
          toasts: state.toasts.filter((t) => t.type !== type),
        }))
      },

      getById: (id) => get().toasts.find((t) => t.id === id),

      getStats: (): ToastStats => ({
        totalAdded,
        totalDismissed,
        totalAutoDismissed,
        totalUserDismissed,
        activeCount: get().toasts.length,
      }),

      success: (title, message) =>
        get().add({ type: 'success', title, message }),
      error: (title, message) =>
        get().add({ type: 'error', title, message }),
      warning: (title, message) =>
        get().add({ type: 'warning', title, message }),
      info: (title, message) => get().add({ type: 'info', title, message }),
      loading: (title, message) =>
        get().add({
          type: 'loading',
          title,
          message,
          duration: 0,
          dismissible: false, // user can't dismiss a loading toast
        }),

      promise: async (promise, messages) => {
        const id = get().loading(messages.loading)
        try {
          const result = await promise
          // If user dismissed the loading toast before promise resolved,
          // don't resurrect a stale success toast.
          if (dismissed.has(id)) return result
          get().update(id, {
            type: 'success',
            title: messages.success,
            message: undefined,
            duration: DEFAULT_DURATIONS.success,
            dismissible: true,
          })
          return result
        } catch (err) {
          if (dismissed.has(id)) throw err
          const errorMessage = err instanceof Error ? err.message : String(err)
          get().update(id, {
            type: 'error',
            title: messages.error,
            message: errorMessage,
            duration: DEFAULT_DURATIONS.error,
            dismissible: true,
          })
          throw err
        }
      },
    }),
    { name: 'Aurora Feedback Store', enabled: import.meta.env.DEV },
  ),
)

// ─────────────────────────────────────────────────────────────
// Bridge: lib/feedback → Zustand toast store
// ─────────────────────────────────────────────────────────────

let unsubscribeBridge: (() => void) | null = null

if (typeof window !== 'undefined') {
  unsubscribeBridge = feedback.subscribeToNotifications((notif) => {
    const toastType = notif.type as ToastType
    useFeedback.getState().add({
      id: notif.id,
      type: toastType,
      title: notif.message,
      message: notif.description,
      duration: notif.duration ?? DEFAULT_DURATIONS[toastType],
      action: notif.action,
      priority: notif.priority ?? 'normal',
      onDismiss: notif.onDismiss,
    })
  })
}

// ─────────────────────────────────────────────────────────────
// HMR dispose — clean up bridge + timers on module reload
// ─────────────────────────────────────────────────────────────

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    unsubscribeBridge?.()
    clearAllTimers()
    dismissed.clear()
  })
}

// ─────────────────────────────────────────────────────────────
// Dev tools
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __toast?: {
      dump: () => Toast[]
      stats: () => ToastStats
      test: () => void
      clear: () => void
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__toast = {
    dump: () => useFeedback.getState().toasts,
    stats: () => useFeedback.getState().getStats(),
    test: () => {
      useFeedback.getState().success('Test success', 'Sample message')
      useFeedback.getState().info('Test info')
      useFeedback.getState().warning('Test warning')
      useFeedback.getState().error('Test error')
    },
    clear: () => useFeedback.getState().dismissAll(),
  }
}
