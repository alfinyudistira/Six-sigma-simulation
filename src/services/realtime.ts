// src/services/realtime.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — REALTIME SERVICE
 * SSE / WebSocket / mock transport with reconnect, heartbeat, metrics, and
 * offline-aware queueing. EventBus supports typed events + error isolation.
 * ============================================================================
 */

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type RealtimeEventType =
  | 'process:update'
  | 'alert:sigma'
  | 'alert:spc'
  | 'kpi:snapshot'
  | 'user:action'
  | 'ping'

export interface RealtimeEvent<T = unknown> {
  id?: string
  type: RealtimeEventType
  payload: T
  timestamp: number
  source: 'sse' | 'ws' | 'mock'
}

type EventHandler<T = unknown> = (event: RealtimeEvent<T>) => void

export type ConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error'
  | 'degraded'

export interface RealtimeState {
  state: ConnectionState
  lastPing: number | null
  reconnectAttempts: number
  transport: 'sse' | 'ws' | 'mock' | null
  latency: number | null
  lastError?: string | undefined
}

export interface RealtimeMetrics {
  eventsReceived: number
  eventsSent: number
  eventsDropped: number
  eventsDeduplicated: number
  reconnectCount: number
  byType: Record<RealtimeEventType, number>
  /** Rolling average of last 20 pings. */
  avgLatency: number | null
}

export interface SendOptions {
  /** Queue the event if not connected (replay on reconnect). */
  queue?: boolean | undefined
}

// ─────────────────────────────────────────────────────────────
// EventBus (error-isolated)
// ─────────────────────────────────────────────────────────────

class EventBus {
  private listeners = new Map<string, Set<EventHandler<unknown>>>()

  on<T = unknown>(
    type: RealtimeEventType | '*',
    handler: EventHandler<T>,
  ): () => void {
    const key = type as string
    let set = this.listeners.get(key)
    if (!set) {
      set = new Set<EventHandler<unknown>>()
      this.listeners.set(key, set)
    }
    const wrapped = handler as EventHandler<unknown>
    set.add(wrapped)
    return () => this.off(type, handler)
  }

  once<T = unknown>(
    type: RealtimeEventType | '*',
    handler: EventHandler<T>,
  ): () => void {
    const unsub = this.on<T>(type, (e) => {
      unsub()
      handler(e)
    })
    return unsub
  }

  off<T = unknown>(
    type: RealtimeEventType | '*',
    handler: EventHandler<T>,
  ): void {
    this.listeners.get(type as string)?.delete(handler as EventHandler<unknown>)
  }

  emit<T = unknown>(event: RealtimeEvent<T>): void {
    const typedEvent = event as RealtimeEvent<unknown>
    const byType = this.listeners.get(event.type)
    if (byType) {
      for (const h of Array.from(byType)) {
        try {
          h(typedEvent)
        } catch (err) {
          console.error(`[realtime:eventBus] listener threw on "${event.type}"`, err)
        }
      }
    }
    const all = this.listeners.get('*')
    if (all) {
      for (const h of Array.from(all)) {
        try {
          h(typedEvent)
        } catch (err) {
          console.error('[realtime:eventBus] wildcard listener threw', err)
        }
      }
    }
  }

  clear(): void {
    this.listeners.clear()
  }
}

export const eventBus = new EventBus()

// ─────────────────────────────────────────────────────────────
// Realtime service
// ─────────────────────────────────────────────────────────────

const now = () => Date.now()
const jitter = (ms: number) => Math.round(ms * (0.8 + Math.random() * 0.4))

const EMPTY_METRICS = (): RealtimeMetrics => ({
  eventsReceived: 0,
  eventsSent: 0,
  eventsDropped: 0,
  eventsDeduplicated: 0,
  reconnectCount: 0,
  byType: {
    'process:update': 0,
    'alert:sigma': 0,
    'alert:spc': 0,
    'kpi:snapshot': 0,
    'user:action': 0,
    ping: 0,
  },
  avgLatency: null,
})

export class RealtimeService {
  private sse: EventSource | null = null
  private ws: WebSocket | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private mockInterval: ReturnType<typeof setInterval> | null = null
  private closed = false

  private lastWsUrl: string | null = null
  private lastSseUrl: string | null = null

  private state: RealtimeState = {
    state: 'disconnected',
    lastPing: null,
    reconnectAttempts: 0,
    transport: null,
    latency: null,
  }

  private stateListeners = new Set<(state: RealtimeState) => void>()
  private metrics: RealtimeMetrics = EMPTY_METRICS()
  private seenEventIds = new Set<string>()
  private maxSeenIds = 500
  private queuedEvents: Array<{ type: RealtimeEventType; payload: unknown }> = []
  private latencySamples: number[] = []
  private connectedSince: number | null = null

  private static readonly MAX_RETRIES = 6
  private static readonly MAX_BACKOFF_MS = 30_000
  private static readonly HEARTBEAT_INTERVAL_MS = 15_000
  private static readonly MOCK_INTERVAL_MS = 8_000

  private setState(partial: Partial<RealtimeState>): void {
    const next = { ...this.state, ...partial }
    // Only emit if something actually changed (prevents rerender storm).
    const changed = (Object.keys(partial) as (keyof RealtimeState)[]).some(
      (k) => this.state[k] !== next[k],
    )
    this.state = next
    if (changed) {
      for (const cb of this.stateListeners) {
        try {
          cb(this.state)
        } catch (err) {
          console.error('[realtime] state listener threw', err)
        }
      }
    }
  }

  onStateChange(cb: (state: RealtimeState) => void): () => void {
    this.stateListeners.add(cb)
    try {
      cb(this.state)
    } catch (err) {
      console.error('[realtime] state listener threw', err)
    }
    return () => this.stateListeners.delete(cb)
  }

  getState(): RealtimeState {
    return { ...this.state }
  }

  getMetrics(): RealtimeMetrics {
    return {
      ...this.metrics,
      byType: { ...this.metrics.byType },
      avgLatency:
        this.latencySamples.length > 0
          ? Math.round(
              this.latencySamples.reduce((a, b) => a + b, 0) /
                this.latencySamples.length,
            )
          : null,
    }
  }

  /** Health check — for banners, dashboards. */
  getHealth(): {
    isHealthy: boolean
    isConnected: boolean
    latencyMs: number | null
    transport: RealtimeState['transport']
    uptimeMs: number
  } {
    const isConnected = this.state.state === 'connected'
    const uptimeMs = this.connectedSince ? now() - this.connectedSince : 0
    const latencyOk = this.state.latency === null || this.state.latency < 2000
    return {
      isHealthy: isConnected && latencyOk,
      isConnected,
      latencyMs: this.state.latency,
      transport: this.state.transport,
      uptimeMs,
    }
  }

  // ─────────────────────────────────────────────────────────
  // Connection lifecycle
  // ─────────────────────────────────────────────────────────

  connect(options: { ws?: string; sse?: string }): void {
    if (typeof window === 'undefined') return
    this.closed = false
    this.clearAll()
    this.setState({
      state: 'connecting',
      transport: null,
      lastError: undefined,
      reconnectAttempts: 0,
      latency: null,
    })

    if (options.ws) {
      this.lastWsUrl = options.ws
      this.lastSseUrl = null
      this.openWebSocket(options.ws)
      return
    }
    if (options.sse) {
      this.lastSseUrl = options.sse
      this.lastWsUrl = null
      this.openSSE(options.sse)
      return
    }
    this.setState({ state: 'error', lastError: 'No endpoint provided' })
    this.startMockMode()
  }

  disconnect(): void {
    this.closed = true
    this.clearAll()
    this.setState({
      state: 'disconnected',
      transport: null,
      reconnectAttempts: 0,
      lastPing: null,
      latency: null,
    })
    this.lastWsUrl = null
    this.lastSseUrl = null
    this.connectedSince = null
  }

  // ─────────────────────────────────────────────────────────
  // Send
  // ─────────────────────────────────────────────────────────

  send<T = unknown>(
    type: RealtimeEventType,
    payload: T,
    options: SendOptions = {},
  ): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(
          JSON.stringify({ type, payload, timestamp: now() }),
        )
        this.metrics.eventsSent++
      } catch (err) {
        console.error('[realtime] ws send failed', err)
      }
      return
    }

    if (options.queue) {
      this.queuedEvents.push({ type, payload })
      return
    }

    // No live transport — emit locally so mock / dev flows still see it.
    eventBus.emit({ type, payload, timestamp: now(), source: 'mock' })
    this.metrics.eventsSent++
  }

  sendWithAck<T = unknown, A = unknown>(
    type: RealtimeEventType,
    payload: T,
    opts?: {
      ackType?: RealtimeEventType
      ackPredicate?: (event: RealtimeEvent<unknown>) => boolean
      timeoutMs?: number
    },
  ): Promise<RealtimeEvent<A>> {
    const ackType = opts?.ackType ?? 'ping'
    const timeoutMs = opts?.timeoutMs ?? 5000

    return new Promise((resolve, reject) => {
      let unsub: (() => void) | null = null
      let timeoutId: ReturnType<typeof setTimeout> | null = null
      let settled = false

      const finish = (err?: Error, event?: RealtimeEvent<A>) => {
        if (settled) return
        settled = true
        if (timeoutId) clearTimeout(timeoutId)
        if (unsub) unsub()
        if (err) reject(err)
        else resolve(event as RealtimeEvent<A>)
      }

      unsub = eventBus.on(ackType, (e) => {
        if (opts?.ackPredicate && !opts.ackPredicate(e)) return
        finish(undefined, e as RealtimeEvent<A>)
      })

      timeoutId = setTimeout(() => {
        finish(new Error(`Acknowledgement timeout for "${type}"`))
      }, timeoutMs)

      this.send(type, payload)
    })
  }

  // ─────────────────────────────────────────────────────────
  // Transports
  // ─────────────────────────────────────────────────────────

  private openSSE(url: string): void {
    try {
      const sse = new EventSource(url)
      this.sse = sse
      sse.onopen = () => {
        this.connectedSince = now()
        this.setState({
          state: 'connected',
          transport: 'sse',
          reconnectAttempts: 0,
          lastError: undefined,
        })
        this.flushQueue()
        this.startHeartbeat(false)
      }
      sse.onmessage = (e) => this.handleIncoming(e.data, 'sse')
      sse.onerror = () => {
        this.cleanupSSE()
        this.handleDisconnect()
      }
    } catch (err) {
      this.setState({ lastError: String(err) })
      this.handleDisconnect()
    }
  }

  private openWebSocket(url: string): void {
    try {
      const ws = new WebSocket(url)
      this.ws = ws
      ws.onopen = () => {
        this.connectedSince = now()
        this.setState({
          state: 'connected',
          transport: 'ws',
          reconnectAttempts: 0,
          lastError: undefined,
        })
        this.flushQueue()
        this.startHeartbeat(true)
      }
      ws.onmessage = (e) => this.handleIncoming(e.data, 'ws')
      ws.onclose = () => {
        this.cleanupWS()
        this.handleDisconnect()
      }
      ws.onerror = () => {
        this.cleanupWS()
        this.handleDisconnect()
      }
    } catch (err) {
      this.setState({ lastError: String(err) })
      this.handleDisconnect()
    }
  }

  private flushQueue(): void {
    if (this.queuedEvents.length === 0) return
    const queue = this.queuedEvents.splice(0)
    for (const { type, payload } of queue) {
      this.send(type, payload)
    }
  }

  private handleIncoming(raw: unknown, source: 'sse' | 'ws'): void {
    try {
      const parsed =
        typeof raw === 'string'
          ? (JSON.parse(raw) as Record<string, unknown>)
          : (raw as Record<string, unknown> | null)
      if (!parsed || typeof parsed.type !== 'string') return

      const eventType = parsed.type as RealtimeEventType

      // Dedupe by event id if provided
      if (typeof parsed.id === 'string') {
        if (this.seenEventIds.has(parsed.id)) {
          this.metrics.eventsDeduplicated++
          return
        }
        this.seenEventIds.add(parsed.id)
        // Cap the seen set — oldest entries drop
        if (this.seenEventIds.size > this.maxSeenIds) {
          const first = this.seenEventIds.values().next().value
          if (first) this.seenEventIds.delete(first)
        }
      }

      const ts = typeof parsed.timestamp === 'number' ? parsed.timestamp : now()
      const event: RealtimeEvent = {
        id: typeof parsed.id === 'string' ? parsed.id : undefined,
        type: eventType,
        payload: parsed.payload ?? {},
        timestamp: ts,
        source,
      }

      if (typeof parsed.timestamp === 'number') {
        const latency = Math.max(0, now() - parsed.timestamp)
        this.setState({ latency })
        this.latencySamples.push(latency)
        if (this.latencySamples.length > 20) this.latencySamples.shift()
      }
      if (eventType === 'ping') {
        this.setState({ lastPing: now() })
      }

      this.metrics.eventsReceived++
      this.metrics.byType[eventType] =
        (this.metrics.byType[eventType] ?? 0) + 1

      eventBus.emit(event)
    } catch {
      /* ignore malformed payload */
    }
  }

  private handleDisconnect(): void {
    if (this.closed) return
    const attempts = this.state.reconnectAttempts + 1
    const degraded = attempts >= RealtimeService.MAX_RETRIES
    this.metrics.reconnectCount++

    this.setState({
      state: degraded ? 'degraded' : 'error',
      reconnectAttempts: attempts,
      transport: null,
    })
    this.stopHeartbeat()
    this.connectedSince = null

    if (degraded) {
      this.startMockMode()
      return
    }

    // Backoff: 1s → 2s → 4s → 8s → 16s → 30s (capped), ±20% jitter
    const baseDelay = Math.min(
      1000 * 2 ** (attempts - 1),
      RealtimeService.MAX_BACKOFF_MS,
    )
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (this.closed) return
      if (this.lastWsUrl) return this.openWebSocket(this.lastWsUrl)
      if (this.lastSseUrl) return this.openSSE(this.lastSseUrl)
      this.startMockMode()
    }, jitter(baseDelay))
  }

  private startHeartbeat(sendPing: boolean): void {
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      const ts = now()
      this.setState({ lastPing: ts })
      // Only emit local ping — SSE heartbeats come from server, not client.
      eventBus.emit({
        type: 'ping',
        payload: {},
        timestamp: ts,
        source: this.state.transport === 'ws' ? 'ws' : 'sse',
      })
      // Client-side ping frame only for WS
      if (sendPing && this.ws?.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping', timestamp: ts }))
        } catch {
          /* ignore */
        }
      }
    }, RealtimeService.HEARTBEAT_INTERVAL_MS)
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }

  // ─────────────────────────────────────────────────────────
  // Mock mode
  // ─────────────────────────────────────────────────────────

  startMockMode(): void {
    if (this.mockInterval) return
    this.connectedSince = now()
    this.setState({
      state: 'connected',
      transport: 'mock',
      reconnectAttempts: 0,
      lastError: undefined,
    })

    const emitSnapshot = () => {
      const event: RealtimeEvent = {
        type: 'kpi:snapshot',
        payload: {
          sigma: +(3.5 + Math.random() * 1.5).toFixed(2),
          dpmo: Math.round(1000 + Math.random() * 5000),
          activeAlerts: Math.floor(Math.random() * 4),
          queueDepth: Math.round(20 + Math.random() * 30),
          throughput: +(0.85 + Math.random() * 0.14).toFixed(3),
        },
        timestamp: now(),
        source: 'mock',
      }
      this.metrics.eventsReceived++
      this.metrics.byType['kpi:snapshot']++
      eventBus.emit(event)
    }

    emitSnapshot()
    this.mockInterval = setInterval(() => {
      emitSnapshot()
      if (Math.random() < 0.15) {
        const alertEvent: RealtimeEvent = {
          type: 'alert:spc',
          payload: {
            rule: '1',
            message: 'Point beyond 3σ control limit',
            index: Math.floor(Math.random() * 100),
          },
          timestamp: now(),
          source: 'mock',
        }
        this.metrics.eventsReceived++
        this.metrics.byType['alert:spc']++
        eventBus.emit(alertEvent)
      }
    }, RealtimeService.MOCK_INTERVAL_MS)
  }

  stopMockMode(): void {
    if (this.mockInterval) {
      clearInterval(this.mockInterval)
      this.mockInterval = null
    }
  }

  // ─────────────────────────────────────────────────────────
  // Cleanup
  // ─────────────────────────────────────────────────────────

  private cleanupWS(): void {
    if (!this.ws) return
    const ws = this.ws
    this.ws = null
    ws.onopen = null
    ws.onmessage = null
    ws.onclose = null
    ws.onerror = null
    try {
      ws.close()
    } catch {
      /* ignore */
    }
  }

  private cleanupSSE(): void {
    if (!this.sse) return
    const sse = this.sse
    this.sse = null
    sse.onopen = null
    sse.onmessage = null
    sse.onerror = null
    try {
      sse.close()
    } catch {
      /* ignore */
    }
  }

  private clearAll(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.stopHeartbeat()
    this.cleanupWS()
    this.cleanupSSE()
    this.stopMockMode()
  }

  /** Full teardown — for tests / unmount. */
  dispose(): void {
    this.disconnect()
    this.metrics = EMPTY_METRICS()
    this.seenEventIds.clear()
    this.queuedEvents = []
    this.latencySamples = []
    this.stateListeners.clear()
  }
}

// ─────────────────────────────────────────────────────────────
// Browser online / offline auto-reconnect
// ─────────────────────────────────────────────────────────────

export const realtimeService = new RealtimeService()

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (
      realtimeService.getState().state === 'error' ||
      realtimeService.getState().state === 'degraded'
    ) {
      // Best-effort reconnect using last known endpoint.
      const lastUrl =
        (realtimeService as unknown as { lastWsUrl?: string }).lastWsUrl ??
        (realtimeService as unknown as { lastSseUrl?: string }).lastSseUrl
      if (lastUrl) {
        realtimeService.connect({ ws: lastUrl })
      }
    }
  })

  window.addEventListener('offline', () => {
    // Don't force-disconnect (mock still useful), but log for diagnostics.
    if (import.meta.env.DEV) {
      console.log('[realtime] browser went offline')
    }
  })
}

// ─────────────────────────────────────────────────────────────
// Typed subscription helper
// ─────────────────────────────────────────────────────────────

/**
 * Subscribe to a single event type with fully-typed payload.
 * Prefer this over `eventBus.on(type, handler)` for readability.
 */
export function subscribeTo<T = unknown>(
  type: RealtimeEventType,
  handler: (payload: T, event: RealtimeEvent<T>) => void,
): () => void {
  return eventBus.on<T>(type, (event) => {
    handler(event.payload as T, event)
  })
}

// ─────────────────────────────────────────────────────────────
// Compat adapter for providers
// ─────────────────────────────────────────────────────────────

export interface RealtimeConnectionLike {
  on: <T = unknown>(event: string, callback: (data: T) => void) => () => void
  onRaw: (
    callback: (event: string, data: unknown) => void,
  ) => () => void
}

export function createRealtimeFromService(): RealtimeConnectionLike {
  return {
    on: (event, callback) =>
      eventBus.on(event as RealtimeEventType, (e) =>
        callback(e.payload as never),
      ),
    onRaw: (callback) =>
      eventBus.on('*', (e) => callback(e.type, e.payload)),
  }
}

// ─────────────────────────────────────────────────────────────
// Dev diagnostics
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __realtime?: {
      state: () => RealtimeState
      metrics: () => RealtimeMetrics
      health: () => ReturnType<RealtimeService['getHealth']>
      emit: (type: RealtimeEventType, payload?: unknown) => void
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__realtime = {
    state: () => realtimeService.getState(),
    metrics: () => realtimeService.getMetrics(),
    health: () => realtimeService.getHealth(),
    emit: (type, payload = {}) => {
      eventBus.emit({
        type,
        payload,
        timestamp: Date.now(),
        source: 'mock',
      })
    },
  }
}
