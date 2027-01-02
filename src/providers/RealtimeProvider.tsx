// src/providers/RealtimeProvider.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — REALTIME PROVIDER
 * React context wrapper around realtimeService. Exposes connection state,
 * metrics, and typed event subscriptions.
 * ============================================================================
 */

import {
  createContext,
  useContext,
  useEffect,
  useReducer,
  useCallback,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useShallow } from 'zustand/react/shallow'

import {
  realtimeService,
  subscribeTo as subscribeToRealtime,
  type ConnectionState,
  type RealtimeEvent,
  type RealtimeEventType,
  type RealtimeState,
  type RealtimeMetrics,
} from '@/services/realtime'
import { useConfigStore } from '@/lib/config'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface RealtimeHealth {
  isHealthy: boolean
  isConnected: boolean
  latencyMs: number | null
  transport: RealtimeState['transport']
}

export interface RealtimeContextValue {
  connectionState: ConnectionState
  transport: RealtimeState['transport']
  isConnected: boolean
  isMockMode: boolean
  lastPing: number | null
  reconnectAttempts: number
  latency: number | null

  subscribe: <T = unknown>(
    type: RealtimeEventType | '*',
    handler: (event: RealtimeEvent<T>) => void,
  ) => () => void
  send: <T = unknown>(type: RealtimeEventType, payload: T) => void
  reconnect: () => void
  disconnect: () => void
}

// ─────────────────────────────────────────────────────────────
// Reducer
// ─────────────────────────────────────────────────────────────

type LocalState = {
  state: ConnectionState
  transport: RealtimeState['transport']
  mockMode: boolean
  lastPing: number | null
  reconnectAttempts: number
  latency: number | null
}

const initialState: LocalState = {
  state: 'disconnected',
  transport: null,
  mockMode: false,
  lastPing: null,
  reconnectAttempts: 0,
  latency: null,
}

type Action = { type: 'SET'; payload: Partial<LocalState> } | { type: 'RESET' }

function reducer(state: LocalState, action: Action): LocalState {
  switch (action.type) {
    case 'SET': {
      const next = { ...state, ...action.payload }
      // Shallow compare — skip rerender if nothing changed.
      const keys = Object.keys(action.payload) as (keyof LocalState)[]
      const changed = keys.some((k) => state[k] !== next[k])
      return changed ? next : state
    }
    case 'RESET':
      return initialState
    default:
      return state
  }
}

// ─────────────────────────────────────────────────────────────
// Context
// ─────────────────────────────────────────────────────────────

const RealtimeContext = createContext<RealtimeContextValue | null>(null)

// ─────────────────────────────────────────────────────────────
// Provider
// ─────────────────────────────────────────────────────────────

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { webSockets, liveOps, mockRealtime } = useConfigStore(
    useShallow((s) => ({
      webSockets: s.config.features.webSockets,
      liveOps: s.config.features.liveOps,
      mockRealtime: s.config.features.mockRealtime,
    })),
  )

  const [localState, dispatch] = useReducer(reducer, initialState)

  // ── subscribe ─────────────────────────────────────────────
  const subscribe = useCallback(
    <T = unknown>(
      type: RealtimeEventType | '*',
      handler: (event: RealtimeEvent<T>) => void,
    ) => {
      return subscribeToRealtime<T>(type as RealtimeEventType, (_payload, event) => {
        try {
          handler(event)
        } catch (err) {
          console.error(
            `[RealtimeProvider] handler threw on "${type}"`,
            err,
          )
        }
      })
    },
    [],
  )

  // ── send ──────────────────────────────────────────────────
  const send = useCallback(
    <T = unknown>(type: RealtimeEventType, payload: T) => {
      realtimeService.send(type, payload)
    },
    [],
  )

  // ── reconnect (manual) ────────────────────────────────────
  const reconnect = useCallback(() => {
    const wsUrl = import.meta.env.VITE_REALTIME_WS_URL as string | undefined
    const sseUrl = import.meta.env.VITE_REALTIME_SSE_URL as string | undefined
    if (webSockets && wsUrl) realtimeService.connect({ ws: wsUrl })
    else if (liveOps && sseUrl) realtimeService.connect({ sse: sseUrl })
    else realtimeService.startMockMode()
  }, [webSockets, liveOps])

  // ── disconnect (manual) ───────────────────────────────────
  const disconnect = useCallback(() => {
    realtimeService.disconnect()
  }, [])

  // ── Connection lifecycle ──────────────────────────────────
  useEffect(() => {
    const enabled = webSockets || liveOps || mockRealtime
    if (!enabled) return

    const unsubState = realtimeService.onStateChange((svcState) => {
      dispatch({
        type: 'SET',
        payload: {
          state: svcState.state,
          transport: svcState.transport,
          mockMode: svcState.transport === 'mock',
          lastPing: svcState.lastPing ?? null,
          reconnectAttempts: svcState.reconnectAttempts,
          latency: svcState.latency ?? null,
        },
      })
    })

    // Transport priority: explicit mock > ws > sse > fallback mock
    const wsUrl = import.meta.env.VITE_REALTIME_WS_URL as string | undefined
    const sseUrl = import.meta.env.VITE_REALTIME_SSE_URL as string | undefined

    if (mockRealtime) {
      realtimeService.startMockMode()
    } else if (webSockets && wsUrl) {
      realtimeService.connect({ ws: wsUrl })
    } else if (liveOps && sseUrl) {
      realtimeService.connect({ sse: sseUrl })
    } else {
      if (import.meta.env.DEV) {
        console.warn(
          '[RealtimeProvider] no endpoint configured — falling back to mock mode',
        )
      }
      realtimeService.startMockMode()
    }

    return () => {
      unsubState()
      realtimeService.disconnect()
      dispatch({ type: 'RESET' })
    }
  }, [webSockets, liveOps, mockRealtime])

  // ── Context value ─────────────────────────────────────────
  const contextValue = useMemo<RealtimeContextValue>(() => {
    const isConnected = localState.state === 'connected'
    return {
      connectionState: localState.state,
      transport: localState.transport,
      isConnected,
      isMockMode: localState.mockMode,
      lastPing: localState.lastPing,
      reconnectAttempts: localState.reconnectAttempts,
      latency: localState.latency,
      subscribe,
      send,
      reconnect,
      disconnect,
    }
  }, [
    localState.state,
    localState.transport,
    localState.mockMode,
    localState.lastPing,
    localState.reconnectAttempts,
    localState.latency,
    subscribe,
    send,
    reconnect,
    disconnect,
  ])

  return (
    <RealtimeContext.Provider value={contextValue}>
      {children}
    </RealtimeContext.Provider>
  )
}

// ─────────────────────────────────────────────────────────────
// Consumer hooks
// ─────────────────────────────────────────────────────────────

export function useRealtime(): RealtimeContextValue {
  const ctx = useContext(RealtimeContext)
  if (!ctx) {
    throw new Error('useRealtime must be used within RealtimeProvider')
  }
  return ctx
}

/**
 * Subscribe to a realtime event type for the lifetime of the component.
 * Handler is kept up-to-date via ref — no deps array needed. To change
 * subscription target, change `type` (e.g. dynamic string).
 *
 * @example
 *   useRealtimeEvent('kpi:snapshot', (event) => {
 *     setKpi(event.payload)
 *   })
 */
export function useRealtimeEvent<T = unknown>(
  type: RealtimeEventType | '*',
  handler: (event: RealtimeEvent<T>) => void,
): void {
  const { subscribe } = useRealtime()
  const handlerRef = useRef(handler)

  // Always keep the latest handler without re-subscribing.
  useEffect(() => {
    handlerRef.current = handler
  })

  useEffect(() => {
    return subscribe<T>(type, (event) => handlerRef.current(event))
  }, [type, subscribe])
}

/**
 * Subscribe and derive a value from each event. Selector is kept fresh
 * via ref — no deps array needed.
 *
 * Returns `null` until the first event arrives.
 */
export function useRealtimeSelector<T, E = unknown>(
  selector: (event: RealtimeEvent<E>) => T,
): T | null {
  const [value, setValue] = useState<T | null>(null)
  const selectorRef = useRef(selector)

  useEffect(() => {
    selectorRef.current = selector
  })

  useRealtimeEvent<E>('*', (event) => {
    const next = selectorRef.current(event)
    setValue((prev) => (Object.is(prev, next) ? prev : next))
  })

  return value
}

/**
 * Like `useRealtimeSelector` but falls back to `initial` until the first
 * matching event arrives. Selector may return `null | undefined` — those
 * values are skipped and `initial` is used instead.
 */
export function useRealtimeValue<T, E = unknown>(
  selector: (event: RealtimeEvent<E>) => T | null | undefined,
  initial: T,
): T {
  const selected = useRealtimeSelector((event: RealtimeEvent<E>) => {
    const v = selector(event)
    return v ?? initial
  })
  return selected ?? initial
}

/**
 * Derived health indicator — for banners and status badges.
 */
export function useRealtimeHealth(): RealtimeHealth {
  const { connectionState, latency, transport } = useRealtime()
  return useMemo<RealtimeHealth>(() => {
    const isConnected = connectionState === 'connected'
    const latencyOk = latency === null || latency < 2000
    return {
      isHealthy: isConnected && latencyOk,
      isConnected,
      latencyMs: latency,
      transport,
    }
  }, [connectionState, latency, transport])
}

/**
 * Full metrics snapshot. Re-evaluates on each render — pull only when needed
 * (e.g. inside a diagnostics panel).
 */
export function useRealtimeMetrics(): RealtimeMetrics {
  return realtimeService.getMetrics()
}

// ─────────────────────────────────────────────────────────────
// Dev diagnostics
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __realtimeProvider?: {
      state: () => RealtimeState
      metrics: () => RealtimeMetrics
      health: () => RealtimeHealth
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__realtimeProvider = {
    state: () => realtimeService.getState(),
    metrics: () => realtimeService.getMetrics(),
    health: () => {
      const s = realtimeService.getState()
      const isConnected = s.state === 'connected'
      const latencyOk = s.latency === null || s.latency < 2000
      return {
        isHealthy: isConnected && latencyOk,
        isConnected,
        latencyMs: s.latency,
        transport: s.transport,
      }
    },
  }
}
