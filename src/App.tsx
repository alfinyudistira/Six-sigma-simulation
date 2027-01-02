// src/App.tsx
// AURORA/OS v2.0 — App Shell (Master Edition)

import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useTransition,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react'
import { useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion, MotionConfig } from 'framer-motion'
import { useShallow } from 'zustand/react/shallow'

import { useAppStore, type TabId } from '@/store/useAppStore'
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary'
import LoadingFallback from '@/components/feedback/LoadingFallback'
import { useTilt } from '@/components/fx/useTilt'
import { Footer } from '@/components/layout/Footer'
import { Header } from '@/components/layout/Header'
import { NavBar } from '@/components/layout/NavBar'
import { ModuleSkeleton } from '@/components/ui/Skeleton'
import { useKeyboardNav } from '@/hooks'
import { tokens } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Module Registry
// ─────────────────────────────────────────────────────────────

type ModuleComponent = ComponentType<Record<string, unknown>>
type ModuleImporter = () => Promise<{ default: ModuleComponent }>

const MODULE_IMPORTS = {
  overview: () => import('@/pages/Overview'),
  sigma: () => import('@/pages/SigmaCalc'),
  dmaic: () => import('@/pages/DMAICTracker'),
  fmea: () => import('@/pages/FMEAScorer'),
  copq: () => import('@/pages/COPQEngine'),
  spc: () => import('@/pages/SPCCharts'),
  pareto: () => import('@/pages/ParetoBuilder'),
  rootcause: () => import('@/pages/RootCause'),
  triage: () => import('@/pages/AITriage'),
  universal: () => import('@/pages/UniversalCOPQ'),
  ops: () => import('@/pages/LiveOps'),
  settings: () => import('@/pages/Settings'),
} satisfies Record<TabId, ModuleImporter>

const MODULE_REGISTRY = Object.fromEntries(
  Object.entries(MODULE_IMPORTS).map(([key, importer]) => [key, lazy(importer)]),
) as unknown as Record<TabId, LazyExoticComponent<ModuleComponent>>

const VALID_TABS = new Set<TabId>(Object.keys(MODULE_REGISTRY) as TabId[])

const TAB_TITLES: Record<TabId, string> = {
  overview: 'Overview',
  sigma: 'Sigma Calculator',
  dmaic: 'DMAIC Tracker',
  fmea: 'FMEA Scorer',
  copq: 'COPQ Engine',
  spc: 'SPC Charts',
  pareto: 'Pareto Builder',
  rootcause: 'Root Cause',
  triage: 'AI Triage',
  universal: 'Universal COPQ',
  ops: 'Live Ops',
  settings: 'Settings',
}

const Hero = lazy(() => import('@/pages/Hero'))
const CompanySetup = lazy(() => import('@/pages/CompanySetup'))

// ─────────────────────────────────────────────────────────────
// Decorative & fallback
// ─────────────────────────────────────────────────────────────

const Scanlines = () => (
  <div aria-hidden="true" className="scanlines pointer-events-none fixed inset-0 z-[9000]" />
)

function HeroFallback() {
  return (
    <div
      className="flex min-h-[100dvh] items-center justify-center"
      style={{ background: tokens.bg }}
      aria-hidden="true"
    >
      <div className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--cyan)]" />
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Modal Portal — focus trap + scroll lock + escape + backdrop
// ─────────────────────────────────────────────────────────────

function ModalPortal({
  children,
  onClose,
  label = 'Company Setup',
}: {
  children: ReactNode
  onClose: () => void
  label?: string
}) {
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const prevOverflow = document.body.style.overflow

    document.body.style.overflow = 'hidden'
    document.body.dataset.scrollLocked = 'true'

    const focusables = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), textarea:not([disabled]), ' +
            'input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null)

    const rafId = requestAnimationFrame(() => {
      const first = focusables()[0]
      ;(first ?? dialog).focus({ preventScroll: true })
    })

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return

      const els = focusables()
      if (els.length === 0) {
        e.preventDefault()
        return
      }
      const first = els[0]
      const last = els[els.length - 1]
      const active = document.activeElement as HTMLElement | null

      if (e.shiftKey && (active === first || active === dialog)) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first?.focus()
      }
    }

    window.addEventListener('keydown', onKeyDown)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      cancelAnimationFrame(rafId)
      document.body.style.overflow = prevOverflow
      delete document.body.dataset.scrollLocked
      if (prevFocus?.isConnected) prevFocus.focus()
    }
  }, [onClose])

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      onClick={onClose}
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(5, 10, 15, 0.85)', backdropFilter: 'blur(6px)' }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90vh] max-w-[92vw] overflow-auto rounded-xl outline-none"
      >
        {children}
      </motion.div>
    </motion.div>
  )
}

// ─────────────────────────────────────────────────────────────
// Main App
// ─────────────────────────────────────────────────────────────

export default function App() {
  const { showApp, activeTab, showCompanySetup, setActiveTab, setShowCompanySetup } =
    useAppStore(
      useShallow((state) => ({
        showApp: state.showApp,
        activeTab: state.activeTab,
        showCompanySetup: state.showCompanySetup,
        setActiveTab: state.setActiveTab,
        setShowCompanySetup: state.setShowCompanySetup,
      })),
    )

  const [searchParams, setSearchParams] = useSearchParams()
  const [isPending, startTransition] = useTransition()
  const didInitUrlRef = useRef(false)
  const mainRef = useRef<HTMLElement>(null)

  useKeyboardNav()
  const tilt = useTilt()

  // ── URL → store (once on mount) ─────────────────────────────
  useEffect(() => {
    if (didInitUrlRef.current) return
    didInitUrlRef.current = true

    const urlTab = searchParams.get('tab') as TabId | null
    if (urlTab && VALID_TABS.has(urlTab) && urlTab !== activeTab) {
      startTransition(() => setActiveTab(urlTab))
    }
  }, [searchParams, activeTab, setActiveTab])

  // ── store → URL (only after initial sync) ───────────────────
  useEffect(() => {
    if (!didInitUrlRef.current || !showApp) return

    const currentUrlTab = searchParams.get('tab')
    const desiredTab = activeTab === 'overview' ? null : activeTab
    if (currentUrlTab === desiredTab) return

    setSearchParams(desiredTab ? { tab: desiredTab } : {}, { replace: true })
  }, [showApp, activeTab, searchParams, setSearchParams])

  // ── Reset scroll on tab change ──────────────────────────────
  useEffect(() => {
    if (showApp) mainRef.current?.scrollTo({ top: 0, behavior: 'auto' })
  }, [activeTab, showApp])

  // ── Document title ──────────────────────────────────────────
  useEffect(() => {
    if (!showApp) return
    const title = TAB_TITLES[activeTab] ?? 'Aurora/OS'
    document.title = `${title} · Aurora/OS`
  }, [activeTab, showApp])

  // ── Prefetch active module (safety net) ─────────────────────
  useEffect(() => {
    void MODULE_IMPORTS[activeTab]?.()
  }, [activeTab])

  // ── Idle preload for hotspot modules ────────────────────────
  useEffect(() => {
    const preload = () => {
      void MODULE_IMPORTS.overview()
      void MODULE_IMPORTS.sigma()
    }

    if (typeof requestIdleCallback === 'function') {
      const id = requestIdleCallback(preload)
      return () => cancelIdleCallback(id)
    }

    const timer = window.setTimeout(preload, 1000)
    return () => window.clearTimeout(timer)
  }, [])

  const handleNavHover = useCallback((tab: TabId) => {
    void MODULE_IMPORTS[tab]?.()
  }, [])

  const ActiveModule = useMemo(
    () => MODULE_REGISTRY[activeTab] ?? MODULE_REGISTRY.overview,
    [activeTab],
  )

  // ── Hero (landing) ──────────────────────────────────────────
  if (!showApp) {
    return (
      <MotionConfig reducedMotion="user">
        <Suspense fallback={<HeroFallback />}>
          <Hero />
        </Suspense>
      </MotionConfig>
    )
  }

  // ── Main shell ──────────────────────────────────────────────
  return (
    <MotionConfig reducedMotion="user">
      <div
        className="relative flex min-h-[100dvh] flex-col"
        style={{ background: tokens.bg, color: tokens.text }}
      >
        <Scanlines />

        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>

        <Header />
        <NavBar onItemHover={handleNavHover} />

        <main
          ref={mainRef}
          id="main-content"
          {...tilt}
          tabIndex={-1}
          role="main"
          aria-label={`${TAB_TITLES[activeTab]} module`}
          aria-busy={isPending}
          className="relative flex-1 overflow-x-hidden overflow-y-auto p-4 sm:p-6"
          style={{ perspective: '1200px' }}
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 18, rotateX: -4, filter: 'blur(6px)' }}
              animate={{
                opacity: 1,
                y: 0,
                rotateX: 0,
                filter: 'blur(0px)',
                transitionEnd: { transform: 'none', filter: 'none' },
              }}
              exit={{ opacity: 0, y: -8, filter: 'blur(3px)' }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              style={{
                transformOrigin: '50% 0%',
                willChange: 'transform, opacity, filter',
              }}
            >
              <ErrorBoundary moduleName={activeTab}>
                <Suspense fallback={<ModuleSkeleton />}>
                  <ActiveModule />
                </Suspense>
              </ErrorBoundary>
            </motion.div>
          </AnimatePresence>

          {isPending && (
            <div
              role="status"
              aria-live="polite"
              className="pointer-events-none fixed right-4 top-20 z-50 rounded-full border border-[var(--border-hi)] bg-[var(--panel)]/90 px-3 py-1 font-mono text-[10px] tracking-wider text-[var(--cyan)] backdrop-blur-md"
            >
              switching…
            </div>
          )}
        </main>

        <Footer />

        <AnimatePresence>
          {showCompanySetup && (
            <ModalPortal onClose={() => setShowCompanySetup(false)} label="Company Setup">
              <Suspense fallback={<LoadingFallback mini message="Opening setup..." />}>
                <CompanySetup />
              </Suspense>
            </ModalPortal>
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  )
}
