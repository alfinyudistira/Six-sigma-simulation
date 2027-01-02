/**
 * ============================================================================
 * AURORA/OS v2.0 — RULES ENGINE
 * DAG-based rule execution with dependency ordering, per-rule timeouts,
 * retries, lifecycle hooks, and observability.
 * ============================================================================
 */

import { feedback } from './feedback'
import { withTimeout } from './resilience'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface RuleMetadata {
  version: number
  description?: string | undefined
  tags?: string[] | undefined
  author?: string | undefined
  dependsOn?: string[] | undefined
  condition?: ((context: RuleContext) => boolean | Promise<boolean>) | undefined
  /** Per-rule timeout override (ms). Falls back to execution-level timeoutMs. */
  timeoutMs?: number | undefined
  /** Number of retry attempts on failure (default: 0 → 1 attempt). */
  retries?: number | undefined
  /** Output validator. Return false to treat the result as a failure. */
  validate?: ((output: unknown) => boolean) | undefined
  /** Free-form extra metadata for tooling/inspection. */
  meta?: Record<string, unknown> | undefined
}

export interface Rule<TInput = unknown, TOutput = unknown> {
  key: string
  metadata: RuleMetadata
  compute: (input: TInput, context: RuleContext) => TOutput | Promise<TOutput>
}

export interface RuleContext {
  input: unknown
  previousResult?: unknown
  results: Map<string, unknown>
  config: Record<string, unknown>
  getService: <T>(name: string) => T | undefined
  /** AbortSignal propagated from execution options (cooperative cancel). */
  signal?: AbortSignal | undefined
}

export interface ExecutionHooks {
  onRuleStart?: (rule: Rule) => void
  onRuleEnd?: (rule: Rule, result: unknown, durationMs: number) => void
  onRuleError?: (rule: Rule, error: unknown) => void
  onRuleSkip?: (rule: Rule, reason: string) => void
}

export interface ExecutionOptions {
  stopOnError?: boolean
  debug?: boolean
  timeoutMs?: number
  /** When true, each rule's `input` becomes the previous rule's output. */
  chainInput?: boolean
  /** AbortSignal for cancellation. */
  signal?: AbortSignal | undefined
  /** Lifecycle callbacks for observability. */
  hooks?: ExecutionHooks | undefined
}

export interface RuleError {
  ruleKey: string
  error: string
  /** Wall time when the error occurred (ms since epoch). */
  timestamp: number
  /** Original error object (for logs / retry analysis). */
  cause?: unknown
}

export interface RuleTiming {
  ruleKey: string
  durationMs: number
  attempt: number
}

export interface ExecutionResult<T = unknown> {
  success: boolean
  data?: T | undefined
  errors: RuleError[]
  results: Map<string, unknown>
  duration: number
  /** Per-rule timing breakdown — includes failed attempts. */
  timings: RuleTiming[]
}

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message: unknown }).message
    if (typeof msg === 'string') return msg
  }
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

function makeError(ruleKey: string, err: unknown): RuleError {
  return {
    ruleKey,
    error: getErrorMessage(err),
    timestamp: Date.now(),
    cause: err,
  }
}

// ─────────────────────────────────────────────────────────────
// Registry
// ─────────────────────────────────────────────────────────────

class RuleRegistry {
  private rules = new Map<string, Rule>()
  private validationSchemas = new Map<string, unknown>()

  register(rule: Rule): void {
    const { version } = rule.metadata

    if (!rule.key || typeof rule.key !== 'string') {
      throw new TypeError('Rule key must be a non-empty string')
    }
    if (typeof rule.compute !== 'function') {
      throw new TypeError(`Rule "${rule.key}" compute must be a function`)
    }
    if (!Number.isFinite(version) || version <= 0) {
      throw new RangeError(
        `Rule "${rule.key}" version must be a positive finite number`,
      )
    }

    const existing = this.rules.get(rule.key)
    if (existing) {
      if (existing.metadata.version >= version) {
        throw new Error(
          `Rule "${rule.key}" version ${version} is not newer than existing v${existing.metadata.version}`,
        )
      }
      feedback.notifyWarning(
        `Rule "${rule.key}" upgraded from v${existing.metadata.version} to v${version}`,
      )
    }

    this.rules.set(rule.key, rule)
    if (import.meta.env.DEV) {
      console.log(
        `%c[RulesEngine] Registered: ${rule.key} v${version}`,
        'color: #00D4FF',
      )
    }
  }

  get<TInput = unknown, TOutput = unknown>(
    key: string,
  ): Rule<TInput, TOutput> | undefined {
    return this.rules.get(key) as Rule<TInput, TOutput> | undefined
  }

  has(key: string): boolean {
    return this.rules.has(key)
  }

  getAll(): Rule[] {
    return Array.from(this.rules.values())
  }

  registerSchema(key: string, schema: unknown): void {
    this.validationSchemas.set(key, schema)
  }

  getSchema(key: string): unknown | undefined {
    return this.validationSchemas.get(key)
  }

  unregister(key: string): boolean {
    this.validationSchemas.delete(key)
    return this.rules.delete(key)
  }

  unregisterMany(keys: string[]): number {
    let removed = 0
    for (const key of keys) {
      if (this.unregister(key)) removed++
    }
    return removed
  }

  clear(): void {
    this.rules.clear()
    this.validationSchemas.clear()
  }

  /** All rules that directly or transitively depend on `key`. */
  getDependents(key: string): string[] {
    const all = new Set<string>()
    const walk = (target: string) => {
      for (const rule of this.rules.values()) {
        if (rule.metadata.dependsOn?.includes(target) && !all.has(rule.key)) {
          all.add(rule.key)
          walk(rule.key)
        }
      }
    }
    walk(key)
    return Array.from(all)
  }

  /** All rules that `key` directly or transitively depends on. */
  getDependencies(key: string): string[] {
    const rule = this.rules.get(key)
    if (!rule?.metadata.dependsOn?.length) return []
    const all = new Set<string>()
    const walk = (target: string) => {
      const r = this.rules.get(target)
      if (!r?.metadata.dependsOn) return
      for (const dep of r.metadata.dependsOn) {
        if (!all.has(dep)) {
          all.add(dep)
          walk(dep)
        }
      }
    }
    walk(key)
    return Array.from(all)
  }
}

const registry = new RuleRegistry()

// ─────────────────────────────────────────────────────────────
// Topological sort (Kahn's algorithm)
// ─────────────────────────────────────────────────────────────

function topologicalSort(rules: Rule[]): Rule[] {
  const graph = new Map<string, Set<string>>()
  const inDegree = new Map<string, number>()
  const ruleMap = new Map<string, Rule>()

  for (const rule of rules) {
    ruleMap.set(rule.key, rule)
    inDegree.set(rule.key, 0)
    graph.set(rule.key, new Set())
  }

  for (const rule of rules) {
    for (const dep of rule.metadata.dependsOn ?? []) {
      const neighbors = graph.get(dep)
      if (neighbors) {
        neighbors.add(rule.key)
        inDegree.set(rule.key, (inDegree.get(rule.key) ?? 0) + 1)
      } else {
        feedback.notifyWarning(
          `Rule "${rule.key}" depends on unknown rule "${dep}"`,
        )
      }
    }
  }

  const queue: string[] = []
  for (const [key, deg] of inDegree) {
    if (deg === 0) queue.push(key)
  }

  const result: Rule[] = []
  while (queue.length > 0) {
    const key = queue.shift()
    if (key === undefined) break

    const rule = ruleMap.get(key)
    if (rule) result.push(rule)

    const neighbors = graph.get(key)
    if (!neighbors) continue
    for (const neighbor of neighbors) {
      const newDeg = (inDegree.get(neighbor) ?? 1) - 1
      inDegree.set(neighbor, newDeg)
      if (newDeg === 0) queue.push(neighbor)
    }
  }

  if (result.length !== rules.length) {
    throw new Error('Circular dependency detected in rules')
  }
  return result
}

// ─────────────────────────────────────────────────────────────
// Execution
// ─────────────────────────────────────────────────────────────

/**
 * Execute a list of rules in topological order.
 *
 * Notes:
 *  - Each rule receives the original `input` unless `chainInput: true`.
 *  - `context.previousResult` always holds the last successful rule's output.
 *  - `context.results.get(depKey)` reads a specific dependency's output.
 *  - `context.signal` propagates the `AbortSignal` for cooperative cancel.
 */
export async function executeRules<T = unknown>(
  ruleKeys: string[],
  input: unknown,
  config: Record<string, unknown> = {},
  options: ExecutionOptions = {},
): Promise<ExecutionResult<T>> {
  const startTime = performance.now()
  const {
    stopOnError = false,
    debug = false,
    timeoutMs = 5000,
    chainInput = false,
    signal,
    hooks,
  } = options

  const results = new Map<string, unknown>()
  const errors: RuleError[] = []
  const timings: RuleTiming[] = []
  let lastResult: unknown = input

  const finish = (success: boolean, data: T | undefined): ExecutionResult<T> => ({
    success,
    data,
    errors,
    results,
    duration: performance.now() - startTime,
    timings,
  })

  // ── Collect rules ──
  const rulesToRun: Rule[] = []
  for (const key of ruleKeys) {
    const rule = registry.get(key)
    if (rule) {
      rulesToRun.push(rule)
    } else {
      errors.push(makeError(key, `Rule "${key}" not found`))
      if (stopOnError) return finish(false, undefined)
    }
  }

  // ── Sort by dependencies ──
  let sortedRules: Rule[]
  try {
    sortedRules = topologicalSort(rulesToRun)
  } catch (err) {
    errors.push(makeError('topology', err))
    return finish(false, undefined)
  }

  if (debug) {
    console.log(
      '[RulesEngine] Execution order:',
      sortedRules.map((r) => r.key),
    )
  }

  // ── Context ──
  const context: RuleContext = {
    input,
    previousResult: undefined,
    results,
    config,
    getService: () => undefined,
    signal,
  }

  // ── Execute sequentially in dependency order ──
  for (const rule of sortedRules) {
    if (signal?.aborted) {
      errors.push(makeError(rule.key, 'Execution aborted'))
      break
    }

    // Condition check
    let shouldRun = true
    if (rule.metadata.condition) {
      try {
        shouldRun = await rule.metadata.condition(context)
      } catch (err) {
        errors.push(
          makeError(rule.key, `Condition failed: ${getErrorMessage(err)}`),
        )
        hooks?.onRuleError?.(rule, err)
        shouldRun = false
        if (debug) {
          console.warn(`[RulesEngine] Condition error for ${rule.key}:`, err)
        }
        if (stopOnError) return finish(false, undefined)
      }
    }

    if (!shouldRun) {
      if (debug) {
        console.log(`[RulesEngine] Skipped: ${rule.key} (condition false)`)
      }
      hooks?.onRuleSkip?.(rule, 'condition false')
      continue
    }

    // Retry loop
    const maxAttempts = Math.max(1, (rule.metadata.retries ?? 0) + 1)
    const ruleTimeout = rule.metadata.timeoutMs ?? timeoutMs
    let attempt = 0
    let succeeded = false

    while (attempt < maxAttempts && !succeeded) {
      attempt++
      const ruleStart = performance.now()
      hooks?.onRuleStart?.(rule)

      try {
        const effectiveInput = chainInput ? lastResult : input
        const computePromise = Promise.resolve(
          rule.compute(effectiveInput, context),
        )
        const ruleResult = await withTimeout(
          computePromise,
          ruleTimeout,
          `Rule "${rule.key}"`,
        )

        // Optional output validation
        if (rule.metadata.validate && !rule.metadata.validate(ruleResult)) {
          throw new Error('Rule output failed validation')
        }

        const duration = performance.now() - ruleStart
        timings.push({ ruleKey: rule.key, durationMs: duration, attempt })

        results.set(rule.key, ruleResult)
        lastResult = ruleResult
        context.previousResult = ruleResult
        succeeded = true

        hooks?.onRuleEnd?.(rule, ruleResult, duration)

        if (debug) {
          console.log(
            `%c[RulesEngine] Executed: ${rule.key} (${duration.toFixed(2)}ms)`,
            'color: #00FF9C',
            ruleResult,
          )
        }
      } catch (err) {
        const duration = performance.now() - ruleStart
        timings.push({ ruleKey: rule.key, durationMs: duration, attempt })

        if (attempt >= maxAttempts) {
          errors.push(makeError(rule.key, err))
          feedback.notifyError(
            `Rule "${rule.key}" failed: ${getErrorMessage(err)}`,
          )
          hooks?.onRuleError?.(rule, err)
          if (stopOnError) return finish(false, undefined)
        } else {
          if (debug) {
            console.warn(
              `[RulesEngine] Rule "${rule.key}" attempt ${attempt} failed, retrying…`,
              err,
            )
          }
          await new Promise((r) => setTimeout(r, 50 * attempt))
        }
      }
    }
  }

  const duration = performance.now() - startTime
  const success = errors.length === 0

  if (debug) {
    console.log(
      `%c[RulesEngine] Execution completed in ${duration.toFixed(2)}ms`,
      success ? 'color: #00FF9C' : 'color: #FF3B5C',
    )
  }

  return finish(success, lastResult as T)
}

// ─────────────────────────────────────────────────────────────
// Public API
// ─────────────────────────────────────────────────────────────

export const rulesEngine = {
  register: <TInput, TOutput>(rule: Rule<TInput, TOutput>): void =>
    registry.register(rule as unknown as Rule),
  get: <TInput = unknown, TOutput = unknown>(key: string) =>
    registry.get<TInput, TOutput>(key),
  has: (key: string): boolean => registry.has(key),
  getAll: (): Rule[] => registry.getAll(),
  execute: executeRules,

  executeOne: async <TInput = unknown, TOutput = unknown>(
    key: string,
    input: TInput,
    config: Record<string, unknown> = {},
    options?: ExecutionOptions,
  ): Promise<TOutput> => {
    const result = await executeRules<TOutput>([key], input, config, options)
    if (!result.success && result.errors.length > 0) {
      throw new Error(result.errors[0]?.error ?? 'Unknown rule execution error')
    }
    return result.data as TOutput
  },

  registerSchema: (key: string, schema: unknown): void =>
    registry.registerSchema(key, schema),
  getSchema: (key: string): unknown | undefined => registry.getSchema(key),
  unregister: (key: string): boolean => registry.unregister(key),
  unregisterMany: (keys: string[]): number => registry.unregisterMany(keys),
  clear: (): void => registry.clear(),

  /** Rules that depend on `key`, directly or transitively. */
  getDependents: (key: string): string[] => registry.getDependents(key),
  /** Rules `key` depends on, directly or transitively. */
  getDependencies: (key: string): string[] => registry.getDependencies(key),

  /**
   * Dry-run: preview the execution order for a set of rule keys without
   * running them. Useful for dependency graphs and debugging.
   */
  getExecutionPlan: (ruleKeys: string[]): string[] => {
    const rules: Rule[] = []
    for (const key of ruleKeys) {
      const rule = registry.get(key)
      if (rule) rules.push(rule)
    }
    try {
      return topologicalSort(rules).map((r) => r.key)
    } catch {
      return []
    }
  },
}

// ─────────────────────────────────────────────────────────────
// Factory
// ─────────────────────────────────────────────────────────────

export function createRule<TInput = unknown, TOutput = unknown>(
  key: string,
  compute: (input: TInput, context: RuleContext) => TOutput | Promise<TOutput>,
  metadata: Partial<RuleMetadata> = {},
): Rule<TInput, TOutput> {
  return {
    key,
    metadata: {
      version: metadata.version ?? 1,
      description: metadata.description,
      tags: metadata.tags ?? [],
      author: metadata.author,
      dependsOn: metadata.dependsOn ?? [],
      condition: metadata.condition,
      timeoutMs: metadata.timeoutMs,
      retries: metadata.retries,
      validate: metadata.validate,
      meta: metadata.meta,
    },
    compute,
  }
}

// ─────────────────────────────────────────────────────────────
// Dev tools
// ─────────────────────────────────────────────────────────────

declare global {
  interface Window {
    __rulesEngine?: {
      list: () => Array<{
        key: string
        version: number
        dependsOn: string[] | undefined
        tags: string[] | undefined
      }>
      execute: typeof rulesEngine.execute
      plan: (keys: string[]) => string[]
      dependents: (key: string) => string[]
      dependencies: (key: string) => string[]
      clear: typeof rulesEngine.clear
    }
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__rulesEngine = {
    list: () =>
      rulesEngine.getAll().map((r) => ({
        key: r.key,
        version: r.metadata.version,
        dependsOn: r.metadata.dependsOn,
        tags: r.metadata.tags,
      })),
    execute: rulesEngine.execute,
    plan: rulesEngine.getExecutionPlan,
    dependents: rulesEngine.getDependents,
    dependencies: rulesEngine.getDependencies,
    clear: rulesEngine.clear,
  }
}
