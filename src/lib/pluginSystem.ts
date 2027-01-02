/**
 * ============================================================================
 * AURORA/OS v2.0 — PLUGIN SYSTEM
 * Dependency-aware plugin lifecycle with typed errors, timeouts, and
 * observability. No global state mutation without explicit registration.
 * ============================================================================
 */

import { feedback } from './feedback'

// ─────────────────────────────────────────────────────────────
// Errors
// ─────────────────────────────────────────────────────────────

export type PluginErrorCode =
  | 'DUPLICATE'
  | 'DEPENDENCY_MISSING'
  | 'CIRCULAR_DEPENDENCY'
  | 'LIFECYCLE_FAILED'
  | 'TIMEOUT'
  | 'INVALID_METADATA'
  | 'INVALID_STATE'

export class PluginError extends Error {
  readonly code: PluginErrorCode
  readonly pluginName: string
  readonly phase?: string
  readonly cause?: unknown

  constructor(
    code: PluginErrorCode,
    pluginName: string,
    message: string,
    opts: { phase?: string; cause?: unknown } = {},
  ) {
    super(message)
    this.name = 'PluginError'
    this.code = code
    this.pluginName = pluginName
    this.phase = opts.phase
    this.cause = opts.cause
  }
}

function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err))
}

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface PluginContext {
  getService: <T>(name: string) => T | undefined
  registerService: <T>(name: string, service: T) => void
  notify: typeof feedback.notify
  pluginName: string
}

export interface PluginLifecycle {
  onRegister?: (ctx: PluginContext) => void | Promise<void>
  onInit?: (ctx: PluginContext) => void | Promise<void>
  onStart?: (ctx: PluginContext) => void | Promise<void>
  onStop?: (ctx: PluginContext) => void | Promise<void>
  onDestroy?: (ctx: PluginContext) => void | Promise<void>
}

export interface PluginMetadata {
  name: string
  version: string
  author?: string
  description?: string
  dependencies?: string[]
  /** Per-plugin timeout override for lifecycle hooks (ms). */
  lifecycleTimeoutMs?: number
}

export interface PluginDefinition {
  metadata: PluginMetadata
  lifecycle: PluginLifecycle
}

export type PluginStatus =
  | 'registered'
  | 'initialized'
  | 'started'
  | 'stopped'
  | 'destroyed'
  | 'error'

export interface PluginLifecycleEvent {
  pluginName: string
  phase: 'register' | 'init' | 'start' | 'stop' | 'destroy'
  status: PluginStatus
  durationMs: number
  error?: Error
}

export type PluginLifecycleListener = (event: PluginLifecycleEvent) => void

export interface PluginMetrics {
  name: string
  status: PluginStatus
  /** Timings per phase in ms. Accumulated across restarts. */
  timings: Partial<Record<'register' | 'init' | 'start' | 'stop' | 'destroy', number>>
  errorCount: number
  lastError?: string
}

// ─────────────────────────────────────────────────────────────
// Service container
// ─────────────────────────────────────────────────────────────

class ServiceContainer {
  private services = new Map<string, unknown>()

  register<T>(name: string, service: T): void {
    if (this.services.has(name) && import.meta.env.DEV) {
      console.warn(`[pluginSystem] Service "${name}" already registered, overwriting`)
    }
    this.services.set(name, service)
  }

  get<T>(name: string): T | undefined {
    return this.services.get(name) as T | undefined
  }

  has(name: string): boolean {
    return this.services.has(name)
  }

  clear(): void {
    this.services.clear()
  }

  keys(): string[] {
    return Array.from(this.services.keys())
  }
}

// ─────────────────────────────────────────────────────────────
// Registry
// ─────────────────────────────────────────────────────────────

interface RegisteredPlugin {
  definition: PluginDefinition
  status: PluginStatus
  error?: Error
  context: PluginContext
  timings: Partial<Record<'register' | 'init' | 'start' | 'stop' | 'destroy', number>>
  errorCount: number
}

const VALID_VERSION_RE = /^\d+\.\d+\.\d+(-[a-z0-9.-]+)?$/i

class PluginRegistry {
  private plugins = new Map<string, RegisteredPlugin>()
  private serviceContainer = new ServiceContainer()
  private isInitialized = false
  private isStarted = false
  private lifecycleListeners = new Set<PluginLifecycleListener>()
  private stateListeners = new Set<
    (name: string, oldStatus: PluginStatus, newStatus: PluginStatus) => void
  >()

  constructor() {
    this.registerCoreServices()
  }

  private registerCoreServices(): void {
    this.serviceContainer.register('notify', feedback.notify)
  }

  /** Global lifecycle observer — great for telemetry. */
  onLifecycleEvent(listener: PluginLifecycleListener): () => void {
    this.lifecycleListeners.add(listener)
    return () => this.lifecycleListeners.delete(listener)
  }

  /** State transition listener — for UI "plugin status" displays. */
  onStateChange(
    listener: (name: string, oldStatus: PluginStatus, newStatus: PluginStatus) => void,
  ): () => void {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  private emitLifecycle(event: PluginLifecycleEvent): void {
    this.lifecycleListeners.forEach((l) => {
      try {
        l(event)
      } catch (err) {
        console.error('[pluginSystem] lifecycle listener threw', err)
      }
    })
  }

  private setStatus(
    name: string,
    registered: RegisteredPlugin,
    next: PluginStatus,
  ): void {
    const prev = registered.status
    registered.status = next
    if (prev !== next) {
      this.stateListeners.forEach((l) => {
        try {
          l(name, prev, next)
        } catch (err) {
          console.error('[pluginSystem] state listener threw', err)
        }
      })
    }
  }

  private validateMetadata(meta: PluginMetadata): void {
    if (!meta.name || typeof meta.name !== 'string') {
      throw new PluginError('INVALID_METADATA', '(unknown)', 'Plugin name must be a non-empty string')
    }
    if (!meta.version || typeof meta.version !== 'string') {
      throw new PluginError('INVALID_METADATA', meta.name, 'Plugin version must be a non-empty string')
    }
    if (!VALID_VERSION_RE.test(meta.version)) {
      throw new PluginError(
        'INVALID_METADATA',
        meta.name,
        `Plugin version "${meta.version}" must follow semver-ish format (x.y.z)`,
      )
    }
  }

  register(plugin: PluginDefinition): void {
    const name = plugin.metadata.name

    this.validateMetadata(plugin.metadata)

    if (this.plugins.has(name)) {
      throw new PluginError('DUPLICATE', name, `Plugin "${name}" already registered`)
    }

    // Validate dependencies exist now — fail fast.
    for (const dep of plugin.metadata.dependencies ?? []) {
      if (dep === name) {
        throw new PluginError(
          'CIRCULAR_DEPENDENCY',
          name,
          `Plugin "${name}" cannot depend on itself`,
        )
      }
      if (!this.plugins.has(dep)) {
        throw new PluginError(
          'DEPENDENCY_MISSING',
          name,
          `Plugin "${name}" depends on unknown plugin "${dep}"`,
        )
      }
    }

    const context: PluginContext = {
      getService: <T>(serviceName: string) =>
        this.serviceContainer.get<T>(serviceName),
      registerService: <T>(serviceName: string, service: T) => {
        this.serviceContainer.register(serviceName, service)
      },
      notify: feedback.notify,
      pluginName: name,
    }

    const entry: RegisteredPlugin = {
      definition: plugin,
      status: 'registered',
      context,
      timings: {},
      errorCount: 0,
    }
    this.plugins.set(name, entry)

    // Fire onRegister (sync or async)
    if (plugin.lifecycle.onRegister) {
      const start = performance.now()
      try {
        const maybePromise = plugin.lifecycle.onRegister(context)
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise
            .then(() => {
              entry.timings.register = performance.now() - start
              this.emitLifecycle({
                pluginName: name,
                phase: 'register',
                status: entry.status,
                durationMs: entry.timings.register,
              })
            })
            .catch((err: unknown) => {
              const error = toError(err)
              entry.errorCount++
              entry.error = error
              this.setStatus(name, entry, 'error')
              entry.timings.register = performance.now() - start
              console.error(`[pluginSystem] Plugin "${name}" onRegister error:`, error)
              this.emitLifecycle({
                pluginName: name,
                phase: 'register',
                status: 'error',
                durationMs: entry.timings.register,
                error,
              })
            })
        } else {
          entry.timings.register = performance.now() - start
          this.emitLifecycle({
            pluginName: name,
            phase: 'register',
            status: entry.status,
            durationMs: entry.timings.register,
          })
        }
      } catch (err) {
        const error = toError(err)
        entry.errorCount++
        entry.error = error
        this.setStatus(name, entry, 'error')
        entry.timings.register = performance.now() - start
        console.error(`[pluginSystem] Plugin "${name}" onRegister error:`, error)
        this.emitLifecycle({
          pluginName: name,
          phase: 'register',
          status: 'error',
          durationMs: entry.timings.register,
          error,
        })
      }
    }

    if (import.meta.env.DEV) {
      console.log(
        `%c[pluginSystem] Registered: ${name} v${plugin.metadata.version}`,
        'color: #00D4FF',
      )
    }
  }

  registerMany(plugins: PluginDefinition[]): void {
    for (const p of plugins) this.register(p)
  }

  /**
   * Remove a plugin. Only allowed if the plugin is NOT started — must
   * `stop()` then unregister first.
   */
  unregister(name: string): boolean {
    const entry = this.plugins.get(name)
    if (!entry) return false
    if (entry.status === 'started') {
      throw new PluginError(
        'INVALID_STATE',
        name,
        `Cannot unregister "${name}" while started — call stop() first`,
      )
    }
    return this.plugins.delete(name)
  }

  private resolveOrder(): string[] {
    const names = Array.from(this.plugins.keys())
    const visited = new Set<string>()
    const visiting = new Set<string>()
    const order: string[] = []

    const visit = (name: string) => {
      if (visited.has(name)) return
      if (visiting.has(name)) {
        throw new PluginError(
          'CIRCULAR_DEPENDENCY',
          name,
          `Circular dependency detected involving "${name}"`,
        )
      }
      visiting.add(name)

      const plugin = this.plugins.get(name)
      const deps = plugin?.definition.metadata.dependencies ?? []
      for (const dep of deps) {
        if (!this.plugins.has(dep)) {
          throw new PluginError(
            'DEPENDENCY_MISSING',
            name,
            `Plugin "${name}" depends on unknown plugin "${dep}"`,
          )
        }
        visit(dep)
      }

      visiting.delete(name)
      visited.add(name)
      order.push(name)
    }

    for (const name of names) {
      if (!visited.has(name)) visit(name)
    }
    return order
  }

  /**
   * Run a lifecycle hook with timeout. Returns when the hook settles or the
   * timeout fires. Throws `PluginError` with code `TIMEOUT` on timeout.
   */
  private async runLifecycleHook(
    pluginName: string,
    phase: 'init' | 'start' | 'stop' | 'destroy',
    hook: ((ctx: PluginContext) => void | Promise<void>) | undefined,
    ctx: PluginContext,
    timeoutMs: number | undefined,
  ): Promise<void> {
    if (!hook) return
    const timeout = timeoutMs ?? 10000

    let timeoutId: ReturnType<typeof setTimeout> | undefined
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(
          new PluginError(
            'TIMEOUT',
            pluginName,
            `Plugin "${pluginName}" ${phase} hook timed out after ${timeout}ms`,
            { phase },
          ),
        )
      }, timeout)
    })

    try {
      await Promise.race([
        Promise.resolve().then(() => hook(ctx)),
        timeoutPromise,
      ])
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId)
    }
  }

  async init(opts: { failFast?: boolean } = {}): Promise<void> {
    if (this.isInitialized) return

    const order = this.resolveOrder()
    for (const name of order) {
      const registered = this.plugins.get(name)
      if (!registered || registered.status !== 'registered') continue

      const start = performance.now()
      try {
        await this.runLifecycleHook(
          name,
          'init',
          registered.definition.lifecycle.onInit,
          registered.context,
          registered.definition.metadata.lifecycleTimeoutMs,
        )
        registered.timings.init = performance.now() - start
        this.setStatus(name, registered, 'initialized')
        this.emitLifecycle({
          pluginName: name,
          phase: 'init',
          status: 'initialized',
          durationMs: registered.timings.init,
        })
        if (import.meta.env.DEV) {
          console.log(`%c[pluginSystem] Initialized: ${name}`, 'color: #00FF9C')
        }
      } catch (err) {
        const error = toError(err)
        registered.timings.init = performance.now() - start
        registered.errorCount++
        registered.error = error
        this.setStatus(name, registered, 'error')
        feedback.notifyError(
          `Plugin "${name}" failed to initialize: ${error.message}`,
        )
        console.error(`[pluginSystem] Plugin "${name}" init error:`, error)
        this.emitLifecycle({
          pluginName: name,
          phase: 'init',
          status: 'error',
          durationMs: registered.timings.init,
          error,
        })
        if (opts.failFast) throw error
      }
    }
    this.isInitialized = true
  }

  async start(opts: { failFast?: boolean } = {}): Promise<void> {
    if (!this.isInitialized) {
      await this.init()
    }
    if (this.isStarted) return

    const order = this.resolveOrder()
    for (const name of order) {
      const registered = this.plugins.get(name)
      if (!registered || registered.status !== 'initialized') continue

      const start = performance.now()
      try {
        await this.runLifecycleHook(
          name,
          'start',
          registered.definition.lifecycle.onStart,
          registered.context,
          registered.definition.metadata.lifecycleTimeoutMs,
        )
        registered.timings.start = performance.now() - start
        this.setStatus(name, registered, 'started')
        this.emitLifecycle({
          pluginName: name,
          phase: 'start',
          status: 'started',
          durationMs: registered.timings.start,
        })
        if (import.meta.env.DEV) {
          console.log(`%c[pluginSystem] Started: ${name}`, 'color: #00FF9C')
        }
      } catch (err) {
        const error = toError(err)
        registered.timings.start = performance.now() - start
        registered.errorCount++
        registered.error = error
        this.setStatus(name, registered, 'error')
        feedback.notifyError(
          `Plugin "${name}" failed to start: ${error.message}`,
        )
        this.emitLifecycle({
          pluginName: name,
          phase: 'start',
          status: 'error',
          durationMs: registered.timings.start,
          error,
        })
        if (opts.failFast) throw error
      }
    }
    this.isStarted = true
  }

  async stop(): Promise<void> {
    if (!this.isStarted) return

    const order = this.resolveOrder().reverse()
    for (const name of order) {
      const registered = this.plugins.get(name)
      if (!registered || registered.status !== 'started') continue

      const start = performance.now()
      try {
        await this.runLifecycleHook(
          name,
          'stop',
          registered.definition.lifecycle.onStop,
          registered.context,
          registered.definition.metadata.lifecycleTimeoutMs,
        )
        registered.timings.stop = performance.now() - start
        this.setStatus(name, registered, 'stopped')
        this.emitLifecycle({
          pluginName: name,
          phase: 'stop',
          status: 'stopped',
          durationMs: registered.timings.stop,
        })
      } catch (err) {
        const error = toError(err)
        registered.timings.stop = performance.now() - start
        registered.errorCount++
        registered.error = error
        console.error(`[pluginSystem] Plugin "${name}" stop error:`, error)
        this.emitLifecycle({
          pluginName: name,
          phase: 'stop',
          status: 'error',
          durationMs: registered.timings.stop,
          error,
        })
      }
    }
    this.isStarted = false
  }

  async destroy(): Promise<void> {
    await this.stop()

    const order = this.resolveOrder().reverse()
    for (const name of order) {
      const registered = this.plugins.get(name)
      if (!registered) continue

      const start = performance.now()
      try {
        await this.runLifecycleHook(
          name,
          'destroy',
          registered.definition.lifecycle.onDestroy,
          registered.context,
          registered.definition.metadata.lifecycleTimeoutMs,
        )
        registered.timings.destroy = performance.now() - start
        this.setStatus(name, registered, 'destroyed')
        this.emitLifecycle({
          pluginName: name,
          phase: 'destroy',
          status: 'destroyed',
          durationMs: registered.timings.destroy,
        })
      } catch (err) {
        const error = toError(err)
        registered.timings.destroy = performance.now() - start
        registered.errorCount++
        registered.error = error
        console.error(`[pluginSystem] Plugin "${name}" destroy error:`, error)
        this.emitLifecycle({
          pluginName: name,
          phase: 'destroy',
          status: 'error',
          durationMs: registered.timings.destroy,
          error,
        })
        // Continue destroying other plugins
      }
    }

    this.plugins.clear()
    this.serviceContainer.clear()
    this.registerCoreServices()
    this.isInitialized = false
    this.isStarted = false
  }

  /** Convenience: full restart cycle. */
  async restart(): Promise<void> {
    await this.destroy()
    await this.init()
    await this.start()
  }

  getStatus(name: string): PluginStatus | undefined {
    return this.plugins.get(name)?.status
  }

  getAllStatuses(): Record<string, { status: PluginStatus; error?: string }> {
    const result: Record<string, { status: PluginStatus; error?: string }> = {}
    for (const [name, reg] of this.plugins) {
      const info: { status: PluginStatus; error?: string } = {
        status: reg.status,
      }
      if (reg.error) info.error = reg.error.message
      result[name] = info
    }
    return result
  }

  /** Full introspection for a single plugin — used by plugin manager UIs. */
  getPlugin(name: string): {
    name: string
    version: string
    author?: string
    description?: string
    dependencies: string[]
    status: PluginStatus
    timings: RegisteredPlugin['timings']
    errorCount: number
    lastError?: string
  } | null {
    const reg = this.plugins.get(name)
    if (!reg) return null
    return {
      name: reg.definition.metadata.name,
      version: reg.definition.metadata.version,
      author: reg.definition.metadata.author,
      description: reg.definition.metadata.description,
      dependencies: reg.definition.metadata.dependencies ?? [],
      status: reg.status,
      timings: { ...reg.timings },
      errorCount: reg.errorCount,
      lastError: reg.error?.message,
    }
  }

  getMetrics(): PluginMetrics[] {
    return Array.from(this.plugins.values()).map((reg) => ({
      name: reg.definition.metadata.name,
      status: reg.status,
      timings: { ...reg.timings },
      errorCount: reg.errorCount,
      lastError: reg.error?.message,
    }))
  }

  /** All plugins `name` directly or transitively depends on. */
  getDependencies(name: string): string[] {
    const reg = this.plugins.get(name)
    if (!reg?.definition.metadata.dependencies?.length) return []
    const all = new Set<string>()
    const walk = (target: string) => {
      const r = this.plugins.get(target)
      if (!r?.definition.metadata.dependencies) return
      for (const dep of r.definition.metadata.dependencies) {
        if (!all.has(dep)) {
          all.add(dep)
          walk(dep)
        }
      }
    }
    walk(name)
    return Array.from(all)
  }

  /** All plugins that depend on `name`, directly or transitively. */
  getDependents(name: string): string[] {
    const all = new Set<string>()
    const walk = (target: string) => {
      for (const reg of this.plugins.values()) {
        if (
          reg.definition.metadata.dependencies?.includes(target) &&
          !all.has(reg.definition.metadata.name)
        ) {
          all.add(reg.definition.metadata.name)
          walk(reg.definition.metadata.name)
        }
      }
    }
    walk(name)
    return Array.from(all)
  }

  getServiceKeys(): string[] {
    return this.serviceContainer.keys()
  }

  /** Test helper: wipe everything back to pre-registration state. */
  reset(): void {
    this.plugins.clear()
    this.serviceContainer.clear()
    this.registerCoreServices()
    this.isInitialized = false
    this.isStarted = false
  }
}

const registry = new PluginRegistry()

// ─────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────

export function registerPlugin(plugin: PluginDefinition): void {
  registry.register(plugin)
}

export function registerPlugins(plugins: PluginDefinition[]): void {
  registry.registerMany(plugins)
}

export function unregisterPlugin(name: string): boolean {
  return registry.unregister(name)
}

export async function initPlugins(opts?: { failFast?: boolean }): Promise<void> {
  await registry.init(opts)
}

export async function startPlugins(opts?: { failFast?: boolean }): Promise<void> {
  await registry.start(opts)
}

export async function stopPlugins(): Promise<void> {
  await registry.stop()
}

export async function destroyPlugins(): Promise<void> {
  await registry.destroy()
}

export async function restartPlugins(): Promise<void> {
  await registry.restart()
}

export function getPluginStatus(name: string): PluginStatus | undefined {
  return registry.getStatus(name)
}

export function getAllPluginStatuses(): Record<
  string,
  { status: PluginStatus; error?: string }
> {
  return registry.getAllStatuses()
}

export function getPluginInfo(name: string) {
  return registry.getPlugin(name)
}

export function getPluginMetrics(): PluginMetrics[] {
  return registry.getMetrics()
}

export function getPluginDependencies(name: string): string[] {
  return registry.getDependencies(name)
}

export function getPluginDependents(name: string): string[] {
  return registry.getDependents(name)
}

export function onPluginLifecycleEvent(
  listener: PluginLifecycleListener,
): () => void {
  return registry.onLifecycleEvent(listener)
}

export function onPluginStateChange(
  listener: (name: string, oldStatus: PluginStatus, newStatus: PluginStatus) => void,
): () => void {
  return registry.onStateChange(listener)
}

export function createPlugin(
  metadata: PluginMetadata,
  lifecycle: PluginLifecycle,
): PluginDefinition {
  return { metadata, lifecycle }
}

// ─────────────────────────────────────────────────────────────
// Dev tools
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __pluginSystem?: {
      getStatus: typeof getAllPluginStatuses
      getMetrics: typeof getPluginMetrics
      getDependencies: typeof getPluginDependencies
      getDependents: typeof getPluginDependents
      registry: PluginRegistry
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__pluginSystem = {
    getStatus: getAllPluginStatuses,
    getMetrics: getPluginMetrics,
    getDependencies: getPluginDependencies,
    getDependents: getPluginDependents,
    registry,
  }
}
