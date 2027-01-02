if (typeof document !== 'undefined') {
  const savedTheme = localStorage.getItem('aurora_theme')
  if (savedTheme === 'light' || savedTheme === 'dark') document.documentElement.dataset.theme = savedTheme
}

// src/main.tsx
// AURORA/OS v2.0 — Boot Sequencer
// - HMR-safe
// - Web Vitals aware
// - Non-blocking SW updates
// - Proper hydration error handling

import React, { lazy, Suspense } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { Provider as ReduxProvider } from 'react-redux'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { registerSW } from 'virtual:pwa-register'

import { store } from '@/store/store'
import { hydrateFromIDB } from '@/store/useAppStore'
import { loadModuleData } from '@/store/moduleSlice'

import { I18nProvider } from '@/providers/I18nProvider'
import { RealtimeProvider } from '@/providers/RealtimeProvider'
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary'
import LoadingFallback from '@/components/feedback/LoadingFallback'
import { ToastRenderer } from '@/components/feedback/ToastRenderer'
import { OnboardingOverlay } from '@/components/onboarding/Onboarding'

import { injectCSPMeta, preventClickjacking } from '@/lib/security'

import App from './App'
import './index.css'

// ─────────────────────────────────────────────────────────────
// Environment
// ─────────────────────────────────────────────────────────────

const IS_PROD = import.meta.env.PROD
const IS_DEV = import.meta.env.DEV
const VERSION = (import.meta.env.VITE_APP_VERSION as string | undefined) ?? 'dev'

// NOTE: sesuaikan dengan deployment targetmu.
// gh-pages → '/Six-sigma-simulation/' atau '/Six-sigma-simulation/'
const BASENAME =
  (import.meta.env.MODE as string) === 'gh-pages' ? '/Six-sigma-simulation/' : '/'

// Expose untuk debugging / integration test
declare global {
  interface Window {
    __AURORA_BOOTED__?: boolean
    __APP_VERSION__?: string
  }
}
if (typeof window !== 'undefined') {
  window.__APP_VERSION__ = VERSION
}

// ─────────────────────────────────────────────────────────────
// Lazy heavy modules (devtools + telemetry)
// ─────────────────────────────────────────────────────────────

const Devtools = IS_DEV
  ? lazy(() =>
      import('@tanstack/react-query-devtools').then((m) => ({
        default: m.ReactQueryDevtools,
      })),
    )
  : null

const VercelTelemetry = IS_PROD
  ? lazy(async () => {
      const [{ Analytics }, { SpeedInsights }] = await Promise.all([
        import('@vercel/analytics/react'),
        import('@vercel/speed-insights/react'),
      ])
      return {
        default: () => (
          <>
            <Analytics />
            <SpeedInsights />
          </>
        ),
      }
    })
  : null

// ─────────────────────────────────────────────────────────────
// Security hardening (early)
// ─────────────────────────────────────────────────────────────

try {
  preventClickjacking()
  injectCSPMeta()
} catch (err) {
  console.warn('[security] init failed', err)
}

// ─────────────────────────────────────────────────────────────
// Query client
// ─────────────────────────────────────────────────────────────

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      gcTime: 1000 * 60 * 30,
      retry: (failureCount, error: unknown) => {
        if (failureCount >= 2) return false
        if ((error as { status?: number } | null)?.status === 404) return false
        return true
      },
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
    },
    mutations: { retry: 1 },
  },
})

// ─────────────────────────────────────────────────────────────
// Root tree
// ─────────────────────────────────────────────────────────────

function AppRoot() {
  return (
    <ErrorBoundary
      fallback={() => (
        <div className="flex min-h-[100dvh] items-center justify-center bg-[var(--bg)] p-8 font-mono text-[var(--danger)]">
          <div className="text-center">
            <h1 className="glow-text-red mb-4 text-5xl">σ KERNEL PANIC</h1>
            <p className="mb-8 text-[var(--ink-dim)]">
              System encountered a critical error.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-base neon-cyan px-8 py-3 text-sm tracking-widest text-[var(--cyan)]"
            >
              REBOOT SYSTEM
            </button>
          </div>
        </div>
      )}
    >
      <ReduxProvider store={store}>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter basename={BASENAME}>
            <I18nProvider>
              <RealtimeProvider>
                <Suspense fallback={<LoadingFallback />}>
                  <App />
                  <ToastRenderer />
                  <OnboardingOverlay />
                </Suspense>
              </RealtimeProvider>
            </I18nProvider>
          </BrowserRouter>
          {Devtools && (
            <Suspense fallback={null}>
              <Devtools initialIsOpen={false} />
            </Suspense>
          )}
          {VercelTelemetry && (
            <Suspense fallback={null}>
              <VercelTelemetry />
            </Suspense>
          )}
        </QueryClientProvider>
      </ReduxProvider>
    </ErrorBoundary>
  )
}

// ─────────────────────────────────────────────────────────────
// Mount + hydration (with error recovery)
// ─────────────────────────────────────────────────────────────

function mountApp(container: HTMLElement) {
  const app = (
    <React.StrictMode>
      <AppRoot />
    </React.StrictMode>
  )

  if (container.hasChildNodes()) {
    hydrateRoot(container, app, {
      onRecoverableError(error) {
        // Hydration mismatch → log untuk investigasi tanpa crash app
        console.warn('[hydrate] recoverable error', error)
      },
    })
  } else {
    createRoot(container).render(app)
  }
}

// ─────────────────────────────────────────────────────────────
// Service Worker update toast (non-blocking)
// ─────────────────────────────────────────────────────────────

function showUpdateToast(onConfirm: () => void) {
  const toast = document.createElement('div')
  toast.setAttribute('role', 'status')
  toast.setAttribute('aria-live', 'polite')
  toast.style.cssText = [
    'position:fixed',
    'bottom:1rem',
    'right:1rem',
    'z-index:500',
    'display:flex',
    'align-items:center',
    'gap:0.75rem',
    'padding:0.75rem 1rem',
    'background:rgba(8,14,20,0.95)',
    'color:var(--ink,#e2eef9)',
    'border:1px solid var(--border-hi,#1d4268)',
    'border-radius:8px',
    'font-family:"Space Mono",monospace',
    'font-size:12px',
    'box-shadow:0 8px 32px -4px rgba(0,212,255,0.15)',
    'backdrop-filter:blur(12px)',
  ].join(';')

  const label = document.createElement('span')
  label.textContent = 'Versi baru tersedia'

  const updateBtn = document.createElement('button')
  updateBtn.type = 'button'
  updateBtn.textContent = 'Update'
  updateBtn.style.cssText =
    'background:linear-gradient(135deg,var(--cyan,#00d4ff),#0099ff);' +
    'color:#001018;border:none;padding:0.375rem 0.75rem;' +
    'border-radius:6px;font-family:inherit;font-size:11px;' +
    'font-weight:700;cursor:pointer'
  updateBtn.addEventListener('click', () => {
    onConfirm()
    toast.remove()
  })

  const dismissBtn = document.createElement('button')
  dismissBtn.type = 'button'
  dismissBtn.setAttribute('aria-label', 'Tutup notifikasi')
  dismissBtn.textContent = '×'
  dismissBtn.style.cssText =
    'background:transparent;border:none;color:var(--ink-dim,#6e8dad);' +
    'font-size:16px;cursor:pointer;padding:0;line-height:1'
  dismissBtn.addEventListener('click', () => toast.remove())

  toast.append(label, updateBtn, dismissBtn)
  document.body.appendChild(toast)
}

// ─────────────────────────────────────────────────────────────
// Web Vitals observer (prod only)
// ─────────────────────────────────────────────────────────────

function observeVitals() {
  if (!IS_PROD || typeof PerformanceObserver === 'undefined') return

  try {
    // Largest Contentful Paint
    new PerformanceObserver((list) => {
      const entries = list.getEntries()
      const last = entries[entries.length - 1]
      if (last) console.info(`[vitals] LCP: ${last.startTime.toFixed(0)}ms`)
    }).observe({ type: 'largest-contentful-paint', buffered: true })

    // Cumulative Layout Shift
    let cls = 0
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const e = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number }
        if (!e.hadRecentInput) cls += e.value ?? 0
      }
    }).observe({ type: 'layout-shift', buffered: true })

    // Interaction to Next Paint (Chrome)
    new PerformanceObserver((list) => {
      const worst = list
        .getEntries()
        .reduce<PerformanceEntry | null>(
          (max, e) => (!max || e.duration > max.duration ? e : max),
          null,
        )
      if (worst) console.info(`[vitals] INP: ${worst.duration.toFixed(0)}ms`)
    }).observe({ type: 'event', buffered: true, durationThreshold: 40 } as PerformanceObserverInit)

    window.addEventListener(
      'pagehide',
      () => {
        console.info(`[vitals] CLS: ${cls.toFixed(4)}`)
      },
      { once: true },
    )
  } catch (err) {
    console.warn('[vitals] observer failed', err)
  }
}

// ─────────────────────────────────────────────────────────────
// Fatal error renderer (DOM API — XSS-safe)
// ─────────────────────────────────────────────────────────────

function renderFatalError(root: HTMLElement, err: unknown) {
  console.error('%c💥 CRITICAL BOOT FAILURE', 'color:#FF3B5C;font-size:18px;font-weight:800', err)
  root.textContent = ''

  const wrap = document.createElement('div')
  wrap.style.cssText = [
    'background:var(--bg,#050A0F)',
    'color:var(--danger,#FF3B5C)',
    'height:100dvh',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'font-family:"Space Mono",monospace',
    'text-align:center',
    'padding:40px',
  ].join(';')

  const inner = document.createElement('div')

  const h1 = document.createElement('h1')
  h1.textContent = 'σ FATAL ERROR'
  h1.style.cssText = 'font-size:4rem;margin:0;text-shadow:0 0 30px #FF3B5C'

  const p = document.createElement('p')
  p.textContent = 'Kernel panic: Failed to initialize Aurora/OS.'
  p.style.cssText = 'margin:20px 0 40px;font-size:1.1rem;opacity:0.9'

  const btn = document.createElement('button')
  btn.type = 'button'
  btn.textContent = 'REBOOT SYSTEM'
  btn.style.cssText = [
    'background:transparent',
    'border:2px solid #00D4FF',
    'color:#00D4FF',
    'padding:14px 32px',
    'font-size:1rem',
    'cursor:pointer',
    'font-family:inherit',
  ].join(';')
  btn.addEventListener('click', () => window.location.reload())

  inner.append(h1, p, btn)
  wrap.appendChild(inner)
  root.appendChild(wrap)
}

// ─────────────────────────────────────────────────────────────
// No-script fallback (inject if needed)
// ─────────────────────────────────────────────────────────────

function ensureNoscriptFallback() {
  if (document.querySelector('noscript')) return
  const noscript = document.createElement('noscript')
  const div = document.createElement('div')
  div.style.cssText =
    'background:#050A0F;color:#00D4FF;height:100dvh;display:flex;' +
    'align-items:center;justify-content:center;font-family:"Space Mono",monospace;' +
    'text-align:center;padding:40px;flex-direction:column;gap:1rem'
  const h = document.createElement('h1')
  h.textContent = 'JavaScript required'
  h.style.cssText = 'font-size:2rem;margin:0'
  const p = document.createElement('p')
  p.textContent = 'Aurora/OS membutuhkan JavaScript. Aktifkan untuk melanjutkan.'
  p.style.cssText = 'opacity:0.7;max-width:32rem'
  div.append(h, p)
  noscript.appendChild(div)
  document.body.appendChild(noscript)
}

// ─────────────────────────────────────────────────────────────
// Bootstrap
// ─────────────────────────────────────────────────────────────

async function bootstrap() {
  // HMR guard — cegah double-mount saat Vite reload
  if (typeof window !== 'undefined' && window.__AURORA_BOOTED__) {
    if (IS_DEV) console.warn('[boot] already booted — skipping (HMR?)')
    return
  }
  if (typeof window !== 'undefined') window.__AURORA_BOOTED__ = true

  // Clear stale marks
  performance.clearMarks('app_start')
  performance.clearMarks('data_hydrated')
  performance.clearMarks('app_mounted')
  performance.clearMarks('sw_ready')
  performance.clearMeasures('app_boot_time')
  performance.clearMeasures('data_hydration')

  performance.mark('app_start')

  if (IS_DEV) {
    console.log(
      `%c🚀 AURORA/OS v${VERSION} — BOOT SEQUENCE STARTED`,
      'color:#00D4FF;font-family:Space Mono;font-size:13px;font-weight:700',
    )
  }

  // ---- Service Worker ----
  if (IS_PROD) {
    try {
      const updateSW = registerSW({
        onNeedRefresh() {
          // Non-blocking: user yang putuskan kapan reload
          showUpdateToast(() => {
            void updateSW(true)
          })
        },
        onOfflineReady() {
          console.log('%c📴 Ready for offline use', 'color:#00FF9C')
        },
        onRegistered(registration) {
          performance.mark('sw_ready')
          // Poll untuk update tiap 60 menit
          if (registration) {
            setInterval(() => void registration.update(), 60 * 60 * 1000)
          }
        },
      })
    } catch (err) {
      console.warn('[SW] registration failed', err)
    }
  }

  // ---- Data hydration (parallel: IDB + Redux slice) ----
  if (IS_DEV) console.log('%c📥 Hydrating persistent data...', 'color:#FFD60A')
  await Promise.allSettled([hydrateFromIDB(), store.dispatch(loadModuleData())])
  performance.mark('data_hydrated')
  performance.measure('data_hydration', 'app_start', 'data_hydrated')

  // ---- Mount ----
  const container = document.getElementById('root')
  if (!container) throw new Error('Root element #root not found')
  mountApp(container)

  performance.mark('app_mounted')
  performance.measure('app_boot_time', 'app_start', 'app_mounted')

  if (IS_DEV) {
    const hydrationMeasure = performance.getEntriesByName('data_hydration')[0]
    const bootMeasure = performance.getEntriesByName('app_boot_time')[0]
    if (hydrationMeasure) {
      console.log(
        `%c⚡ Data hydration: ${hydrationMeasure.duration.toFixed(2)}ms`,
        'color:#00FF9C',
      )
    }
    if (bootMeasure) {
      console.log(
        `%c⚡ Boot time: ${bootMeasure.duration.toFixed(2)}ms`,
        'color:#00FF9C',
      )
    }
    console.log(
      '%c✅ AURORA/OS — BOOT SEQUENCE COMPLETE',
      'color:#00FF9C;font-weight:700',
    )
  }

  observeVitals()
}

// ─────────────────────────────────────────────────────────────
// Global error handlers (deduped)
// ─────────────────────────────────────────────────────────────

const seenErrors = new Set<string>()

window.addEventListener('error', (e) => {
  const key = `${e.message}|${e.filename}|${e.lineno}`
  if (seenErrors.has(key)) return
  seenErrors.add(key)
  console.error('%c❌ Global error', 'color:#FF3B5C', e.error)
})

window.addEventListener('unhandledrejection', (e) => {
  const key = String(e.reason?.stack ?? e.reason).slice(0, 120)
  if (seenErrors.has(key)) return
  seenErrors.add(key)
  console.error('%c❌ Unhandled rejection', 'color:#FF3B5C', e.reason)
})

// ─────────────────────────────────────────────────────────────
// Run
// ─────────────────────────────────────────────────────────────

bootstrap().catch((err) => {
  const root = document.getElementById('root')
  if (root) renderFatalError(root, err)
  else console.error('[boot] #root missing — cannot render fallback', err)
})

// Fallback untuk browser tanpa JS (defensive)
ensureNoscriptFallback()
