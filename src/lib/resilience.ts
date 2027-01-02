/**
 * ============================================================================
 * AURORA/OS v2.0 — RESILIENCE PRIMITIVES
 * Timeout, retry, circuit breaker, bulkhead, rate limiter, orchestration.
 * All primitives support AbortSignal and emit structured errors.
 * ============================================================================
 */

import { feedback } from './feedback'

// ─────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────

export type ResilienceErrorCode =
  | 'TIMEOUT'
  | 'ABORTED'
  | 'CIRCUIT_OPEN'
  | 'BULKHEAD_FULL'
  | 'BULKHEAD_QUEUE_TIMEOUT'
  | 'RATE_LIMITED'
  | 'UNKNOWN'

/** Base class for all resilience errors — use `instanceof` or `code`. */
export class ResilienceError extends Error {
  readonly code: ResilienceErrorCode
  readonly cause?: unknown

  constructor(code: ResilienceErrorCode, message: string, cause?: unknown) {
    super(message)
    this.name = 'ResilienceError'
    this.code = code
    this.cause = cause
  }
}

export class TimeoutError extends ResilienceError {
  readonly ms: number
  constructor(ms: number, label: string) {
    super('TIMEOUT', `${label} timed out after ${ms}ms`)
    this.name = 'TimeoutError'
    this.ms = ms
  }
}

export class AbortedError extends ResilienceError {
  constructor(reason?: unknown) {
    super('ABORTED', 'Operation aborted', reason)
    this.name = 'AbortedError'
  }
}

export class CircuitOpenError extends ResilienceError {
  readonly circuit: string
  readonly retryAt: number
  constructor(circuit: string, retryAt: number) {
    super('CIRCUIT_OPEN', `Circuit breaker OPEN: ${circuit} (retry at ${new Date(retryAt).toISOString()})`)
    this.name = 'CircuitOpenError'
    this.circuit = circuit
    this.retryAt = retryAt
  }
}

export class BulkheadRejectedError extends ResilienceError {
  readonly reason: 'full' | 'timeout'
  constructor(reason: 'full' | 'timeout', message: string) {
    super(
      reason === 'full' ? 'BULKHEAD_FULL' : 'BULKHEAD_QUEUE_TIMEOUT',
      message,
    )
    this.name = 'BulkheadRejectedError'
    this.reason = reason
  }
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err))
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AbortedError(signal.reason)
  }
}

// ─────────────────────────────────────────────────────────────
// withTimeout
// ─────────────────────────────────────────────────────────────

/**
 * Race a promise against a timeout. Propagates AbortSignal to the timer so
 * an aborted outer signal rejects immediately.
 *
 * If `ms <= 0`, returns the promise as-is (no timeout).
 */
export function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  label = 'Operation',
  signal?: AbortSignal,
): Promise<T> {
  if (!Number.isFinite(ms) || ms <= 0) return promise

  let timeoutId: ReturnType<typeof setTimeout> | undefined

  const abortPromise = new Promise<never>((_, reject) => {
    if (!signal) return
    if (signal.aborted) {
      reject(new AbortedError(signal.reason))
      return
    }
    signal.addEventListener(
      'abort',
      () => reject(new AbortedError(signal.reason)),
      { once: true },
    )
  })

  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new TimeoutError(ms, label))
    }, ms)
  })

  return Promise.race([promise, timeoutPromise, abortPromise]).finally(() => {
    if (timeoutId !== undefined) clearTimeout(timeoutId)
  })
}

// ─────────────────────────────────────────────────────────────
// withRetry
// ─────────────────────────────────────────────────────────────

export type DelayFn = (attempt: number, baseDelayMs: number, maxDelayMs: number) => number

export interface RetryOptions {
  maxAttempts?: number
  baseDelayMs?: number
  maxDelayMs?: number
  timeoutMs?: number
  /** Custom backoff calculator. Default: exponential + jitter. */
  delayFn?: DelayFn
  onRetry?: (attempt: number, error: Error, delayMs: number) => void
  shouldRetry?: (error: Error) => boolean
  fallback?: <T>(error: Error) => T | Promise<T>
  signal?: AbortSignal
}

const defaultDelayFn: DelayFn = (attempt, base, max) => {
  const exp = Math.min(base * 2 ** (attempt - 1), max)
  return exp * (0.9 + Math.random() * 0.2) // ±10% jitter
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: RetryOptions = {},
): Promise<T> {
  const {
    maxAttempts = 3,
    baseDelayMs = 300,
    maxDelayMs = 5000,
    timeoutMs,
    delayFn = defaultDelayFn,
    onRetry,
    shouldRetry = () => true,
    fallback,
    signal,
  } = opts

  const attempts = Math.max(1, maxAttempts)
  let lastError: Error = new Error('Unknown error')
  let attemptCount = 0

  for (let attempt = 1; attempt <= attempts; attempt++) {
    attemptCount = attempt
    throwIfAborted(signal)

    try {
      let promise: Promise<T> = fn()
      if (timeoutMs !== undefined && timeoutMs > 0) {
        promise = withTimeout(promise, timeoutMs, `Retry attempt ${attempt}`, signal)
      }
      return await promise
    } catch (err) {
      lastError = toError(err)

      // Aborted → do not retry
      if (err instanceof AbortedError) throw err

      if (attempt === attempts || !shouldRetry(lastError)) break

      const delay = delayFn(attempt, baseDelayMs, maxDelayMs)
      onRetry?.(attempt, lastError, delay)

      // Abort-aware sleep
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(new AbortedError(signal.reason))
        const timer = setTimeout(() => resolve(), delay)
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            reject(new AbortedError(signal.reason))
          },
          { once: true },
        )
      })
    }
  }

  // Attach metadata for logging/telemetry
  const enriched = lastError as Error & { attempts?: number }
  enriched.attempts = attemptCount

  if (fallback) return await fallback(lastError)
  throw enriched
}

// ─────────────────────────────────────────────────────────────
// CircuitBreaker
// ─────────────────────────────────────────────────────────────

export type CircuitState = 'closed' | 'open' | 'half-open'

export interface CircuitBreakerEvents {
  open: { name: string; failures: number }
  close: { name: string }
  'half-open': { name: string }
  success: { name: string; latencyMs: number }
  failure: { name: string; error: Error }
}

export interface CircuitBreakerMetrics {
  name: string
  state: CircuitState
  failures: number
  lastFailureTime: number
  /** Milliseconds until next retry allowed (0 if not open). */
  nextRetryInMs: number
  /** Currently active trials in half-open state. */
  halfOpenTrials: number
}

export interface CircuitBreakerOptions {
  failureThreshold?: number
  resetTimeoutMs?: number
  name?: string
  /** Max concurrent trial requests allowed in half-open state. Default: 1. */
  halfOpenMaxTrials?: number
  fallback?: <T>(error: Error) => T | Promise<T>
}

type Listener = (payload: unknown) => void
type StateListener = (oldState: CircuitState, newState: CircuitState, name: string) => void

export class CircuitBreaker {
  private state: CircuitState = 'closed'
  private failures = 0
  private lastFailureTime = 0
  private halfOpenActiveTrials = 0
  private readonly threshold: number
  private readonly timeout: number
  private readonly halfOpenMaxTrials: number
  public readonly name: string
  private listeners = new Map<keyof CircuitBreakerEvents, Set<Listener>>()
  private stateListeners = new Set<StateListener>()
  private readonly defaultFallback: CircuitBreakerOptions['fallback']

  constructor(opts: CircuitBreakerOptions = {}) {
    this.threshold = Math.max(1, opts.failureThreshold ?? 5)
    this.timeout = Math.max(0, opts.resetTimeoutMs ?? 30000)
    this.halfOpenMaxTrials = Math.max(1, opts.halfOpenMaxTrials ?? 1)
    this.name = opts.name ?? `circuit-${Date.now()}`
    this.defaultFallback = opts.fallback
  }

  on<K extends keyof CircuitBreakerEvents>(
    event: K,
    callback: (payload: CircuitBreakerEvents[K]) => void,
  ): () => void {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set<Listener>()
      this.listeners.set(event, set)
    }
    const listener: Listener = (payload) => callback(payload as CircuitBreakerEvents[K])
    set.add(listener)
    return () => {
      this.listeners.get(event)?.delete(listener)
    }
  }

  /** Unified state change listener — fired on closed→open, open→half-open, half-open→closed. */
  onStateChange(listener: StateListener): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  private setState(next: CircuitState): void {
    if (this.state === next) return
    const prev = this.state
    this.state = next
    if (next !== 'half-open') this.halfOpenActiveTrials = 0
    this.stateListeners.forEach((l) => l(prev, next, this.name))
  }

  private emit<K extends keyof CircuitBreakerEvents>(
    event: K,
    payload: CircuitBreakerEvents[K],
  ): void {
    const callbacks = this.listeners.get(event)
    if (callbacks) callbacks.forEach((cb) => cb(payload))

    if (event === 'open') {
      const openPayload = payload as CircuitBreakerEvents['open']
      feedback.notifyWarning(
        `Circuit breaker "${this.name}" opened after ${openPayload.failures} failures`,
      )
    } else if (event === 'close') {
      feedback.notifyInfo(`Circuit breaker "${this.name}" closed`)
    }
  }

  async call<T>(
    fn: () => Promise<T>,
    fallback?: (error: Error) => T | Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> {
    const start = performance.now()
    const resolveFallback = (err: Error): Promise<T> | undefined => {
      if (fallback) return Promise.resolve(fallback(err))
      if (this.defaultFallback) return Promise.resolve(this.defaultFallback<T>(err))
      return undefined
    }

    throwIfAborted(signal)

    if (this.state === 'open') {
      const elapsed = Date.now() - this.lastFailureTime
      if (elapsed > this.timeout) {
        this.setState('half-open')
        this.emit('half-open', { name: this.name })
      } else {
        const retryAt = this.lastFailureTime + this.timeout
        const err = new CircuitOpenError(this.name, retryAt)
        const fb = resolveFallback(err)
        if (fb) return await fb
        throw err
      }
    }

    // Half-open: limit concurrent trials
    if (this.state === 'half-open') {
      if (this.halfOpenActiveTrials >= this.halfOpenMaxTrials) {
        const err = new CircuitOpenError(this.name, Date.now() + 100)
        const fb = resolveFallback(err)
        if (fb) return await fb
        throw err
      }
      this.halfOpenActiveTrials++
    }

    try {
      const result = await fn()
      const latencyMs = performance.now() - start
      this.onSuccess()
      this.emit('success', { name: this.name, latencyMs })
      return result
    } catch (err) {
      const error = toError(err)
      this.onFailure()
      this.emit('failure', { name: this.name, error })
      const fb = resolveFallback(error)
      if (fb) return await fb
      throw error
    } finally {
      if (this.state === 'half-open' && this.halfOpenActiveTrials > 0) {
        this.halfOpenActiveTrials--
      }
    }
  }

  private onSuccess(): void {
    if (this.state === 'half-open') {
      this.failures = 0
      this.setState('closed')
      this.emit('close', { name: this.name })
    } else if (this.state === 'closed') {
      this.failures = 0
    }
  }

  private onFailure(): void {
    this.failures++
    this.lastFailureTime = Date.now()
    if (this.state === 'half-open') {
      this.setState('open')
      this.emit('open', { name: this.name, failures: this.failures })
    } else if (this.state === 'closed' && this.failures >= this.threshold) {
      this.setState('open')
      this.emit('open', { name: this.name, failures: this.failures })
    }
  }

  getState(): CircuitState {
    return this.state
  }

  getFailureCount(): number {
    return this.failures
  }

  getMetrics(): CircuitBreakerMetrics {
    const now = Date.now()
    const nextRetryInMs =
      this.state === 'open' ? Math.max(0, this.timeout - (now - this.lastFailureTime)) : 0
    return {
      name: this.name,
      state: this.state,
      failures: this.failures,
      lastFailureTime: this.lastFailureTime,
      nextRetryInMs,
      halfOpenTrials: this.halfOpenActiveTrials,
    }
  }

  reset(): void {
    const wasClosed = this.state === 'closed'
    this.failures = 0
    this.lastFailureTime = 0
    this.halfOpenActiveTrials = 0
    this.setState('closed')
    if (!wasClosed) this.emit('close', { name: this.name })
  }
}

// Singleton breakers
export const aiCircuit = new CircuitBreaker({
  name: 'ai-api',
  failureThreshold: 3,
  resetTimeoutMs: 60000,
  halfOpenMaxTrials: 1,
})
export const storageCircuit = new CircuitBreaker({
  name: 'idb',
  failureThreshold: 5,
  resetTimeoutMs: 15000,
  halfOpenMaxTrials: 2,
})
export const realtimeCircuit = new CircuitBreaker({
  name: 'realtime',
  failureThreshold: 5,
  resetTimeoutMs: 30000,
  halfOpenMaxTrials: 1,
})

// ─────────────────────────────────────────────────────────────
// Bulkhead (concurrency limiter)
// ─────────────────────────────────────────────────────────────

export interface BulkheadOptions {
  maxConcurrent?: number
  maxQueueSize?: number
  /** Timeout waiting in queue (ms). Default: 5000. */
  queueTimeoutMs?: number
  /** Default per-request timeout (ms) applied to fn. Optional. */
  fnTimeoutMs?: number
}

export type BulkheadPriority = 'low' | 'normal' | 'high'

interface QueueEntry {
  resolve: (value: unknown) => void
  reject: (reason?: unknown) => void
  fn: () => Promise<unknown>
  priority: BulkheadPriority
  queueTimeoutId?: ReturnType<typeof setTimeout>
  settled: boolean
}

const PRIORITY_WEIGHT: Record<BulkheadPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
}

export interface BulkheadMetrics {
  active: number
  queueLength: number
  maxConcurrent: number
  maxQueueSize: number
}

export class Bulkhead {
  private active = 0
  private queue: QueueEntry[] = []
  private readonly maxConcurrent: number
  private readonly maxQueueSize: number
  private readonly queueTimeoutMs: number
  private readonly fnTimeoutMs?: number

  constructor(opts: BulkheadOptions = {}) {
    this.maxConcurrent = Math.max(1, opts.maxConcurrent ?? 10)
    this.maxQueueSize = Math.max(0, opts.maxQueueSize ?? 20)
    this.queueTimeoutMs = Math.max(0, opts.queueTimeoutMs ?? 5000)
    this.fnTimeoutMs = opts.fnTimeoutMs
  }

  async execute<T>(
    fn: () => Promise<T>,
    priority: BulkheadPriority = 'normal',
  ): Promise<T> {
    if (this.active < this.maxConcurrent) {
      this.active++
      try {
        const promise = this.fnTimeoutMs
          ? withTimeout(fn(), this.fnTimeoutMs, 'Bulkhead task')
          : fn()
        return await promise
      } finally {
        this.active--
        this.processQueue()
      }
    }

    if (this.queue.length >= this.maxQueueSize) {
      throw new BulkheadRejectedError(
        'full',
        `Bulkhead queue full (max ${this.maxQueueSize})`,
      )
    }

    return new Promise<T>((resolve, reject) => {
      const entry: QueueEntry = {
        resolve: (val) => {
          if (entry.settled) return
          entry.settled = true
          if (entry.queueTimeoutId) clearTimeout(entry.queueTimeoutId)
          resolve(val as T)
        },
        reject: (err) => {
          if (entry.settled) return
          entry.settled = true
          if (entry.queueTimeoutId) clearTimeout(entry.queueTimeoutId)
          reject(err)
        },
        fn: fn as () => Promise<unknown>,
        priority,
        settled: false,
      }

      entry.queueTimeoutId = setTimeout(() => {
        const idx = this.queue.indexOf(entry)
        if (idx !== -1) {
          this.queue.splice(idx, 1)
          entry.reject(
            new BulkheadRejectedError(
              'timeout',
              `Bulkhead queue timeout after ${this.queueTimeoutMs}ms`,
            ),
          )
        }
      }, this.queueTimeoutMs)

      // Insert by priority (stable: same priority keeps FIFO order)
      const weight = PRIORITY_WEIGHT[priority]
      let inserted = false
      for (let i = 0; i < this.queue.length; i++) {
        const existing = this.queue[i]
        if (existing && PRIORITY_WEIGHT[existing.priority] > weight) {
          this.queue.splice(i, 0, entry)
          inserted = true
          break
        }
      }
      if (!inserted) this.queue.push(entry)
    })
  }

  private processQueue(): void {
    while (this.active < this.maxConcurrent && this.queue.length > 0) {
      const next = this.queue.shift()
      if (!next) break

      this.active++
      // Wrap sync throws: `Promise.resolve().then(() => next.fn())` catches sync
      // exceptions before the promise chain attaches.
      Promise.resolve()
        .then(() => {
          const promise = next.fn()
          return this.fnTimeoutMs
            ? withTimeout(promise, this.fnTimeoutMs, 'Bulkhead task')
            : promise
        })
        .then((result) => next.resolve(result))
        .catch((err) => next.reject(err))
        .finally(() => {
          this.active--
          this.processQueue()
        })
    }
  }

  getActiveCount(): number {
    return this.active
  }

  getQueueLength(): number {
    return this.queue.length
  }

  getMetrics(): BulkheadMetrics {
    return {
      active: this.active,
      queueLength: this.queue.length,
      maxConcurrent: this.maxConcurrent,
      maxQueueSize: this.maxQueueSize,
    }
  }
}

// ─────────────────────────────────────────────────────────────
// RateLimiter
// ─────────────────────────────────────────────────────────────

export interface RateLimiterOptions {
  maxRequests: number
  windowMs?: number
}

export class RateLimiter {
  private timestamps: number[] = []
  private readonly maxRequests: number
  private readonly windowMs: number

  constructor(opts: RateLimiterOptions) {
    this.maxRequests = Math.max(1, opts.maxRequests)
    this.windowMs = Math.max(1, opts.windowMs ?? 60000)
  }

  async execute<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    while (true) {
      throwIfAborted(signal)
      const now = Date.now()
      this.timestamps = this.timestamps.filter((ts) => now - ts < this.windowMs)

      if (this.timestamps.length < this.maxRequests) {
        this.timestamps.push(now)
        return await fn()
      }

      const oldest = this.timestamps[0] ?? now
      const waitTime = Math.max(10, this.windowMs - (now - oldest) + 10)
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) return reject(new AbortedError(signal.reason))
        const timer = setTimeout(() => resolve(), waitTime)
        signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            reject(new AbortedError(signal.reason))
          },
          { once: true },
        )
      })
    }
  }

  /**
   * Non-blocking variant — returns `null` if rate limit would be exceeded,
   * otherwise executes and returns the result. Useful for UI paths that
   * prefer to fail fast rather than hang.
   */
  async tryExecute<T>(fn: () => Promise<T>): Promise<T | null> {
    const now = Date.now()
    this.timestamps = this.timestamps.filter((ts) => now - ts < this.windowMs)
    if (this.timestamps.length >= this.maxRequests) return null
    this.timestamps.push(now)
    return await fn()
  }

  /** Reserve a slot without executing. Returns true if a slot was available. */
  reserve(): boolean {
    const now = Date.now()
    this.timestamps = this.timestamps.filter((ts) => now - ts < this.windowMs)
    if (this.timestamps.length >= this.maxRequests) return false
    this.timestamps.push(now)
    return true
  }

  getRemaining(): number {
    const now = Date.now()
    const recent = this.timestamps.filter((ts) => now - ts < this.windowMs)
    return Math.max(0, this.maxRequests - recent.length)
  }
}

// ─────────────────────────────────────────────────────────────
// safeAsync
// ─────────────────────────────────────────────────────────────

export async function safeAsync<T>(
  fn: () => Promise<T>,
): Promise<{ data: T; error: null } | { data: null; error: Error }> {
  try {
    const data = await fn()
    return { data, error: null }
  } catch (err) {
    return { data: null, error: toError(err) }
  }
}

// ─────────────────────────────────────────────────────────────
// resilientCall — orchestration
// ─────────────────────────────────────────────────────────────

export interface ResilientCallOptions {
  retry?: RetryOptions
  circuitBreaker?: CircuitBreaker
  timeoutMs?: number
  bulkhead?: Bulkhead
  bulkheadPriority?: BulkheadPriority
  rateLimiter?: RateLimiter
  signal?: AbortSignal
}

/**
 * Compose resilience layers around a task.
 *
 * Layer order (outermost → innermost):
 *   rateLimiter → bulkhead → circuitBreaker → retry → timeout → fn
 *
 * This means retries happen inside the circuit breaker (so one logical
 * operation = one failure signal for the breaker), and rate/bulkhead gate
 * overall throughput.
 */
export async function resilientCall<T>(
  fn: () => Promise<T>,
  opts: ResilientCallOptions,
): Promise<T> {
  let task: () => Promise<T> = fn
  const {
    timeoutMs,
    retry,
    circuitBreaker,
    bulkhead,
    bulkheadPriority = 'normal',
    rateLimiter,
    signal,
  } = opts

  if (timeoutMs !== undefined && timeoutMs > 0) {
    const original = task
    task = () => withTimeout(original(), timeoutMs, 'Resilient call', signal)
  }
  if (retry) {
    const original = task
    const mergedRetry: RetryOptions = signal ? { ...retry, signal } : retry
    task = () => withRetry(original, mergedRetry)
  }
  if (circuitBreaker) {
    const original = task
    task = () => circuitBreaker.call(original, undefined, signal)
  }
  if (bulkhead) {
    const original = task
    task = () => bulkhead.execute(original, bulkheadPriority)
  }
  if (rateLimiter) {
    const original = task
    task = () => rateLimiter.execute(original, signal)
  }

  return await task()
}

// ─────────────────────────────────────────────────────────────
// Preset policies
// ─────────────────────────────────────────────────────────────

/**
 * Preset for AI API calls — long timeout, aggressive circuit, tight rate limit.
 */
export function createAIPolicy(): ResilientCallOptions {
  const limiter = new RateLimiter({ maxRequests: 10, windowMs: 60000 })
  return {
    timeoutMs: 30000,
    retry: { maxAttempts: 2, baseDelayMs: 1000, maxDelayMs: 4000 },
    circuitBreaker: aiCircuit,
    rateLimiter: limiter,
  }
}

/**
 * Preset for storage / IDB operations — short timeout, retry, storage breaker.
 */
export function createStoragePolicy(): ResilientCallOptions {
  return {
    timeoutMs: 3000,
    retry: { maxAttempts: 2, baseDelayMs: 100, maxDelayMs: 500 },
    circuitBreaker: storageCircuit,
  }
}

// ─────────────────────────────────────────────────────────────
// Dev diagnostics
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __resilience?: {
      circuits: () => Array<CircuitBreakerMetrics>
      aiCircuit: CircuitBreaker
      storageCircuit: CircuitBreaker
      realtimeCircuit: CircuitBreaker
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__resilience = {
    circuits: () => [
      aiCircuit.getMetrics(),
      storageCircuit.getMetrics(),
      realtimeCircuit.getMetrics(),
    ],
    aiCircuit,
    storageCircuit,
    realtimeCircuit,
  }
}
