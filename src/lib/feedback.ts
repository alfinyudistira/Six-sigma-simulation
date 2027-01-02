// src/lib/feedback.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — FEEDBACK (Notification + Event Bus)
 * Typed event bus + notification system. Batchable, observable, testable.
 * ============================================================================
 */

import { CONFIG_COLORS } from './config'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type NotificationType = 'success' | 'error' | 'warning' | 'info'
export type NotificationPriority = 'low' | 'normal' | 'critical'

export interface Notification {
  id: string
  type: NotificationType
  message: string
  description?: string
  /** 0 = sticky (no auto-dismiss). Default: 4000ms (2000ms for error, 6000ms for warning). */
  duration?: number
  timestamp: number
  priority?: NotificationPriority
  /** Optional channel for routing (e.g. 'ai', 'storage', 'sync'). */
  channel?: string
  action?: {
    label: string
    onClick: () => void
  }
  /** Fired when toast is dismissed (auto or manual). */
  onDismiss?: () => void
}

type NotificationOptions = Omit<
  Partial<Notification>,
  'id' | 'message' | 'timestamp'
>
type NotificationListener = (notification: Notification) => void

// ─────────────────────────────────────────────────────────────
// Notification state
// ─────────────────────────────────────────────────────────────

const notificationListeners = new Set<NotificationListener>()
const notificationHistory: Notification[] = []
const MAX_HISTORY = 50
const BATCH_QUEUE: Notification[] = []
let batchDepth = 0

const DEFAULT_DURATION = 4000
const ERROR_DURATION = 6000
const WARNING_DURATION = 5000

const generateId = (): string => {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID()
  }
  return `notif-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

const defaultDurationFor = (type: NotificationType): number => {
  switch (type) {
    case 'error':
      return ERROR_DURATION
    case 'warning':
      return WARNING_DURATION
    default:
      return DEFAULT_DURATION
  }
}

const createNotification = (
  type: NotificationType,
  message: string,
  options: NotificationOptions = {},
): Notification => {
  const finalType = options.type ?? type
  const duration =
    options.duration !== undefined
      ? options.duration
      : defaultDurationFor(finalType)

  return {
    id: generateId(),
    message,
    timestamp: Date.now(),
    duration,
    priority: options.priority ?? 'normal',
    ...options,
    type: finalType,
  }
}

const recordHistory = (n: Notification): void => {
  notificationHistory.push(n)
  if (notificationHistory.length > MAX_HISTORY) {
    notificationHistory.shift()
  }
}

const broadcastNotification = (notification: Notification): void => {
  recordHistory(notification)

  if (import.meta.env.DEV) {
    const colorMap: Record<NotificationType, string> = {
      success: CONFIG_COLORS.worldClass,
      error: CONFIG_COLORS.critical,
      warning: CONFIG_COLORS.warn,
      info: CONFIG_COLORS.excellent,
    }
    console.log(
      `%c[feedback] ${notification.type.toUpperCase()} → ${notification.message}`,
      `color:${colorMap[notification.type]}; font-weight:bold`,
      notification,
    )
  }

  if (batchDepth > 0) {
    BATCH_QUEUE.push(notification)
    return
  }

  notificationListeners.forEach((fn) => {
    try {
      fn(notification)
    } catch (err) {
      console.error('[feedback] Notification listener error:', err)
    }
  })
}

// ─────────────────────────────────────────────────────────────
// Public notification API
// ─────────────────────────────────────────────────────────────

export function notify(message: string): void
export function notify(
  notification: Omit<Partial<Notification>, 'id' | 'timestamp'> & {
    message: string
  },
): void
export function notify(
  input:
    | string
    | (Omit<Partial<Notification>, 'id' | 'timestamp'> & { message: string }),
): void {
  const notif =
    typeof input === 'string'
      ? createNotification('info', input)
      : createNotification('info', input.message, input)
  broadcastNotification(notif)
}

export const notifySuccess = (
  message: string,
  options?: NotificationOptions,
): void => {
  broadcastNotification(createNotification('success', message, options))
}

export const notifyError = (
  message: string,
  options?: NotificationOptions,
): void => {
  broadcastNotification(createNotification('error', message, options))
}

export const notifyWarning = (
  message: string,
  options?: NotificationOptions,
): void => {
  broadcastNotification(createNotification('warning', message, options))
}

export const notifyInfo = (
  message: string,
  options?: NotificationOptions,
): void => {
  broadcastNotification(createNotification('info', message, options))
}

/**
 * Promise-based confirmation toast. Resolves `true` if user clicks the
 * action button, `false` if dismissed/timed-out.
 */
export function notifyConfirm(
  message: string,
  opts: {
    confirmLabel?: string
    cancelLabel?: string
    type?: NotificationType
    duration?: number
  } = {},
): Promise<boolean> {
  const {
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    type = 'info',
    duration = 0, // sticky by default
  } = opts

  return new Promise((resolve) => {
    let settled = false
    const settle = (v: boolean) => {
      if (settled) return
      settled = true
      resolve(v)
    }

    const notif = createNotification(type, message, {
      duration,
      priority: 'critical',
      action: {
        label: confirmLabel,
        onClick: () => settle(true),
      },
      onDismiss: () => settle(false),
    })
    // Attach cancel label — displayed by ToastRenderer if present.
    ;(notif as Notification & { cancelLabel?: string }).cancelLabel = cancelLabel
    broadcastNotification(notif)
  })
}

// ─────────────────────────────────────────────────────────────
// Batch mode
// ─────────────────────────────────────────────────────────────

/**
 * Run `fn` and flush all notifications emitted during its execution
 * in one shot. Useful when a loop or parallel operations emit many
 * notifications — subscribers (ToastRenderer) see them together.
 */
export function notifyBatch(fn: () => void): void {
  batchDepth++
  try {
    fn()
  } finally {
    batchDepth--
    if (batchDepth === 0 && BATCH_QUEUE.length > 0) {
      const toFlush = BATCH_QUEUE.splice(0)
      notificationListeners.forEach((fn) => {
        try {
          toFlush.forEach((n) => fn(n))
        } catch (err) {
          console.error('[feedback] Notification listener error:', err)
        }
      })
    }
  }
}

// ─────────────────────────────────────────────────────────────
// Subscription + introspection
// ─────────────────────────────────────────────────────────────

export const subscribeToNotifications = (
  listener: NotificationListener,
): (() => void) => {
  notificationListeners.add(listener)
  return () => notificationListeners.delete(listener)
}

export const unsubscribeAllNotifications = (): void => {
  notificationListeners.clear()
}

export const getNotificationHistory = (): readonly Notification[] => [
  ...notificationHistory,
]

export const clearNotificationHistory = (): void => {
  notificationHistory.length = 0
}

// ─────────────────────────────────────────────────────────────
// Event bus
// ─────────────────────────────────────────────────────────────

export interface EventMap {
  notify: { message: string; type?: NotificationType }
  'company:updated': { companyId: string; changes: Partial<unknown> }
  'module:saved': { module: string; id?: string }
  'module:deleted': { module: string; id: string }
  'sync:started': { module: string }
  'sync:completed': { module: string; success: boolean }
  'auth:logout': void
  'auth:login': { userId: string }
  'config:changed': { key: string; value: unknown }
}

type EventKey = keyof EventMap
type EventListener<K extends EventKey> = (payload: EventMap[K]) => void
type WildcardListener = (event: EventKey, payload: unknown) => void

const eventListeners = new Map<EventKey, Set<(payload: unknown) => void>>()
const wildcardListeners = new Set<WildcardListener>()
const eventMiddleware: Array<
  (event: EventKey, payload: unknown) => boolean | void
> = []

function emit<K extends EventKey>(event: K, payload: EventMap[K]): void {
  // Run middleware — return `false` cancels delivery.
  for (const mw of eventMiddleware) {
    try {
      if (mw(event, payload) === false) {
        if (import.meta.env.DEV) {
          console.log(`%c[eventBus] ${event} blocked by middleware`, 'color:#FFD60A')
        }
        return
      }
    } catch (err) {
      console.error('[eventBus] middleware error:', err)
    }
  }

  if (import.meta.env.DEV) {
    console.log(`%c[eventBus] ${event}`, 'color: #00D4FF', payload)
  }

  const subs = eventListeners.get(event)
  if (subs) {
    subs.forEach((fn) => {
      try {
        fn(payload)
      } catch (err) {
        console.error(`[eventBus] Listener error on "${event}"`, err)
      }
    })
  }

  wildcardListeners.forEach((fn) => {
    try {
      fn(event, payload)
    } catch (err) {
      console.error(`[eventBus] Wildcard listener error on "${event}"`, err)
    }
  })
}

function subscribe<K extends EventKey>(
  event: K,
  fn: EventListener<K>,
): () => void {
  let subs = eventListeners.get(event)
  if (!subs) {
    subs = new Set<(payload: unknown) => void>()
    eventListeners.set(event, subs)
  }
  const listener = (payload: unknown) => {
    fn(payload as EventMap[K])
  }
  subs.add(listener)
  return () => {
    eventListeners.get(event)?.delete(listener)
  }
}

/** One-shot listener — auto-unsubscribed after first event. */
function once<K extends EventKey>(
  event: K,
  fn: EventListener<K>,
): () => void {
  const unsub = subscribe(event, (payload) => {
    unsub()
    fn(payload)
  })
  return unsub
}

/** Listen to ALL events. Handler receives `(event, payload)`. */
function subscribeAll(fn: WildcardListener): () => void {
  wildcardListeners.add(fn)
  return () => wildcardListeners.delete(fn)
}

/** Register middleware to filter/observe events globally. */
function useEventMiddleware(
  fn: (event: EventKey, payload: unknown) => boolean | void,
): () => void {
  eventMiddleware.push(fn)
  return () => {
    const idx = eventMiddleware.indexOf(fn)
    if (idx !== -1) eventMiddleware.splice(idx, 1)
  }
}

function unsubscribeAllEvents(event?: EventKey): void {
  if (event) {
    eventListeners.get(event)?.clear()
  } else {
    eventListeners.forEach((set) => set.clear())
    wildcardListeners.clear()
  }
}

function notifyAndEmit<K extends EventKey>(
  message: string,
  type: NotificationType = 'info',
  event?: K,
  eventPayload?: EventMap[K],
): void {
  switch (type) {
    case 'success':
      notifySuccess(message)
      break
    case 'error':
      notifyError(message)
      break
    case 'warning':
      notifyWarning(message)
      break
    default:
      notifyInfo(message)
  }
  if (event !== undefined) {
    emit(event, eventPayload as EventMap[K])
  }
}

// ─────────────────────────────────────────────────────────────
// Frozen public API
// ─────────────────────────────────────────────────────────────

export const feedback = Object.freeze({
  notify,
  notifySuccess,
  notifyError,
  notifyWarning,
  notifyInfo,
  notifyConfirm,
  notifyBatch,

  subscribeToNotifications,
  unsubscribeAllNotifications,
  getNotificationHistory,
  clearNotificationHistory,

  emit,
  subscribe,
  once,
  subscribeAll,
  useEventMiddleware,
  unsubscribeAllEvents,
  notifyAndEmit,

  getNotificationListenerCount: () => notificationListeners.size,
  getEventListenerCount: (event?: EventKey) => {
    if (event) return eventListeners.get(event)?.size ?? 0
    let total = 0
    eventListeners.forEach((set) => {
      total += set.size
    })
    return total
  },
})

// ─────────────────────────────────────────────────────────────
// Dev diagnostics
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __feedback?: {
      history: () => readonly Notification[]
      clearHistory: () => void
      listenerCount: () => number
      emit: typeof emit
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__feedback = {
    history: getNotificationHistory,
    clearHistory: clearNotificationHistory,
    listenerCount: feedback.getNotificationListenerCount,
    emit,
  }
}

export type { EventKey, EventListener, NotificationListener, WildcardListener }
