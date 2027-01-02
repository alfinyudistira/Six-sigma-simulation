// src/lib/index.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — LIB BARREL
 *
 * Export strategy:
 *   - Direct exports (eager): small utilities used across the app.
 *     These are tree-shakeable by Vite/Rollup.
 *   - Namespaced exports: `sigma`, `resilience` — grouped to avoid
 *     name collisions (both have `retry`, `withTimeout`, etc.).
 *   - Lazy imports: heavy modules loaded on demand.
 * ============================================================================
 */

// ─────────────────────────────────────────────────────────────
// Eager (tree-shakeable)
// ─────────────────────────────────────────────────────────────

export * from './tokens'
export * from './utils'
export * from './storage'
export * from './i18n'
export * from './config'
export * from './security'
export * from './feedback'
export * from './dataEngine'

// ─────────────────────────────────────────────────────────────
// Namespaced (avoid collisions between modules)
// ─────────────────────────────────────────────────────────────

import * as sigmaModule from './sigma'
import * as resilienceModule from './resilience'

export const sigma = sigmaModule
export const resilience = resilienceModule

// ─────────────────────────────────────────────────────────────
// Types (for consumers using `import type`)
// ─────────────────────────────────────────────────────────────

export type { SigmaResult, SigmaOptions } from './sigma'
export type {
  ResilientCallOptions,
  RetryOptions,
  CircuitState,
  CircuitBreakerOptions,
  BulkheadOptions,
  RateLimiterOptions,
} from './resilience'

// ─────────────────────────────────────────────────────────────
// Lazy loaders (heavy, opt-in)
// ─────────────────────────────────────────────────────────────

/**
 * Load the plugin system on demand. Useful when plugins are only needed
 * after user activation (e.g. from a settings page).
 */
export async function loadPluginSystem() {
  return import('./pluginSystem')
}

/**
 * Load the rules engine on demand. Rules are typically registered lazily
 * as users interact with specific modules.
 */
export async function loadRulesEngine() {
  return import('./rulesEngine')
}

// ─────────────────────────────────────────────────────────────
// Dev banner
// ─────────────────────────────────────────────────────────────

if (import.meta.env.DEV) {
  console.log(
    '%c[lib] barrel ready — eager: tokens, utils, storage, i18n, config, security, feedback, dataEngine | namespaced: sigma, resilience | lazy: pluginSystem, rulesEngine',
    'color: #00D4FF',
  )
}
