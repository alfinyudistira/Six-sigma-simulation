// src/components/ui/Modal.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Modal
 * Portal modal with focus trap, scroll lock, stacking, and full a11y.
 * ============================================================================
 */

import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { tokens } from '@/lib/tokens'
import { useHaptic } from '@/hooks'

// ─────────────────────────────────────────────────────────────
// Global scroll lock manager — supports stacked modals
// ─────────────────────────────────────────────────────────────

class ScrollLockManager {
  private locks = new Set<string>()
  private originalOverflow: string | null = null
  private originalPaddingRight: string | null = null

  acquire(id: string): void {
    if (this.locks.has(id)) return
    this.locks.add(id)

    if (this.locks.size === 1) {
      // First lock — capture current state
      this.originalOverflow = document.body.style.overflow
      this.originalPaddingRight = document.body.style.paddingRight

      const scrollbarWidth =
        window.innerWidth - document.documentElement.clientWidth

      document.body.style.overflow = 'hidden'
      if (scrollbarWidth > 0) {
        document.body.style.paddingRight = `${scrollbarWidth}px`
      }
    }
  }

  release(id: string): void {
    if (!this.locks.has(id)) return
    this.locks.delete(id)

    if (this.locks.size === 0) {
      // Last lock — restore
      document.body.style.overflow = this.originalOverflow ?? ''
      document.body.style.paddingRight = this.originalPaddingRight ?? ''
      this.originalOverflow = null
      this.originalPaddingRight = null
    }
  }

  isLocked(): boolean {
    return this.locks.size > 0
  }
}

const scrollLockManager = new ScrollLockManager()

// ─────────────────────────────────────────────────────────────
// Global escape handler — only top-most modal should respond
// ─────────────────────────────────────────────────────────────

type EscapeHandler = () => void
const escapeStack: EscapeHandler[] = []

function pushEscapeHandler(handler: EscapeHandler): () => void {
  escapeStack.push(handler)
  return () => {
    const idx = escapeStack.lastIndexOf(handler)
    if (idx !== -1) escapeStack.splice(idx, 1)
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    if (e.defaultPrevented) return
    const top = escapeStack[escapeStack.length - 1]
    if (top) {
      e.preventDefault()
      top()
    }
  })
}

// ─────────────────────────────────────────────────────────────
// Focus trap
// ─────────────────────────────────────────────────────────────

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]',
].join(',')

function getFocusable(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
    .filter((el) => {
      if (el.hasAttribute('disabled')) return false
      if (el.getAttribute('aria-hidden') === 'true') return false
      return el.offsetParent !== null // visible check
    })
}

function useFocusTrap(
  isActive: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!isActive) return
    const container = containerRef.current
    if (!container) return

    const previousFocus =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null

    // Focus first focusable, or container itself
    const focusInitial = () => {
      const focusable = getFocusable(container)
      const target = focusable[0] ?? container
      target.focus({ preventScroll: true })
    }

    const rafId = requestAnimationFrame(focusInitial)

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const focusable = getFocusable(container)
      if (focusable.length === 0) {
        e.preventDefault()
        container.focus()
        return
      }

      const first = focusable[0]!
      const last = focusable[focusable.length - 1]!
      const active = document.activeElement

      if (e.shiftKey) {
        if (active === first || active === container) {
          e.preventDefault()
          last.focus()
        }
      } else {
        if (active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown)

    return () => {
      cancelAnimationFrame(rafId)
      document.removeEventListener('keydown', handleKeyDown)
      // Only restore if the previously focused element still exists
      if (previousFocus?.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [isActive, containerRef])
}

// ─────────────────────────────────────────────────────────────
// Inert helper — blocks interaction with background
// ─────────────────────────────────────────────────────────────

const INERT_SELECTOR = 'body > *:not([data-modal-root])'

function useInertBackground(isActive: boolean): void {
  useEffect(() => {
    if (!isActive) return
    const elements = Array.from(
      document.querySelectorAll<HTMLElement>(INERT_SELECTOR),
    )
    const previousStates = elements.map((el) => ({
      el,
      inert: el.inert,
    }))

    elements.forEach((el) => {
      el.inert = true
    })

    return () => {
      previousStates.forEach(({ el, inert }) => {
        el.inert = inert
      })
    }
  }, [isActive])
}

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface ModalProps {
  isOpen: boolean
  onClose: () => void
  /** Title shown in header. */
  title?: string
  /** Subtitle (eyebrow) shown above title. */
  subtitle?: string
  /** Optional description for a11y — overrides body-derived. */
  description?: string
  children: ReactNode
  /** Max width in px. Default: 640. */
  maxWidth?: number
  /** Hide the close button. Default: false. */
  hideClose?: boolean
  /** Click backdrop to close. Default: true. */
  closeOnOverlayClick?: boolean
  /** Escape key closes modal. Default: true. */
  closeOnEscape?: boolean
  /** z-index base for portal. Default: 10000. */
  zIndex?: number
  className?: string
  /** Haptic feedback on interactions. Default: true. */
  hapticFeedback?: boolean
  /** Prevent body scroll while open. Default: true. */
  lockScroll?: boolean
  /** Make background inert (blocks Tab to background). Default: true. */
  inertBackground?: boolean
  /** `data-testid` root prefix. */
  'data-testid'?: string
}

// ─────────────────────────────────────────────────────────────
// Modal
// ─────────────────────────────────────────────────────────────

export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  description,
  children,
  maxWidth = 640,
  hideClose = false,
  closeOnOverlayClick = true,
  closeOnEscape = true,
  zIndex = 10000,
  className,
  hapticFeedback = true,
  lockScroll = true,
  inertBackground = true,
  'data-testid': dataTestId,
}: ModalProps) {
  const modalRef = useRef<HTMLDivElement>(null)
  const { light: hapticLight } = useHaptic()
  const titleId = useId()
  const descId = useId()
  const modalInstanceId = useId()

  // SSR guard — avoid createPortal during SSR
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])

  useFocusTrap(isOpen, modalRef)
  useInertBackground(isOpen && inertBackground)

  // Scroll lock (stacking-aware)
  useEffect(() => {
    if (!isOpen || !lockScroll) return
    scrollLockManager.acquire(modalInstanceId)
    return () => scrollLockManager.release(modalInstanceId)
  }, [isOpen, lockScroll, modalInstanceId])

  // Escape handler (stacking-aware via global stack)
  useEffect(() => {
    if (!isOpen || !closeOnEscape) return
    return pushEscapeHandler(() => {
      if (hapticFeedback) hapticLight()
      onClose()
    })
  }, [isOpen, closeOnEscape, hapticFeedback, hapticLight, onClose])

  // Backdrop click
  const handleBackdropClick = useCallback(() => {
    if (!closeOnOverlayClick) return
    if (hapticFeedback) hapticLight()
    onClose()
  }, [closeOnOverlayClick, hapticFeedback, hapticLight, onClose])

  // Close button click
  const handleClose = useCallback(() => {
    if (hapticFeedback) hapticLight()
    onClose()
  }, [hapticFeedback, hapticLight, onClose])

  if (!mounted) return null

  const hasHeader = !!title || !!subtitle || !hideClose

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 flex items-center justify-center p-4 sm:p-6"
          style={{ zIndex }}
          data-modal-root
          data-testid={dataTestId ?? 'modal'}
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-0 bg-black/80 backdrop-blur-md"
            onClick={handleBackdropClick}
            aria-hidden="true"
          />

          {/* Content */}
          <motion.div
            ref={modalRef}
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 15 }}
            transition={{ type: 'spring', damping: 25, stiffness: 300 }}
            className={cn(
              'relative w-full overflow-hidden rounded-2xl border border-border bg-panel shadow-2xl focus:outline-none',
              className,
            )}
            style={{ maxWidth }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={title ? titleId : undefined}
            aria-describedby={
              description ? descId : subtitle ? undefined : undefined
            }
            tabIndex={-1}
            data-testid={dataTestId ? `${dataTestId}-content` : undefined}
          >
            {hasHeader && (
              <div className="flex items-start justify-between border-b border-border/50 bg-panel/50 px-6 py-4 backdrop-blur-sm">
                <div className="space-y-1">
                  {subtitle && (
                    <p className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-cyan/80">
                      {subtitle}
                    </p>
                  )}
                  {title && (
                    <h2
                      id={titleId}
                      className="font-display text-xl font-bold text-ink"
                    >
                      {title}
                    </h2>
                  )}
                </div>
                {!hideClose && (
                  <button
                    type="button"
                    onClick={handleClose}
                    aria-label="Close dialog"
                    className="group flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border transition-all hover:border-red/50 hover:bg-red/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50"
                    data-testid={dataTestId ? `${dataTestId}-close` : undefined}
                  >
                    <span
                      className="text-lg text-ink-dim group-hover:text-red"
                      aria-hidden="true"
                    >
                      ✕
                    </span>
                  </button>
                )}
              </div>
            )}

            {description && (
              <p id={descId} className="sr-only">
                {description}
              </p>
            )}

            <div className="max-h-[70dvh] overflow-y-auto p-6">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  )
}

// ─────────────────────────────────────────────────────────────
// useModal — memoized state helpers
// ─────────────────────────────────────────────────────────────

export interface UseModalResult {
  isOpen: boolean
  open: () => void
  close: () => void
  toggle: () => void
  setOpen: (v: boolean) => void
}

export function useModal(initial = false): UseModalResult {
  const [isOpen, setIsOpen] = useState(initial)

  const open = useCallback(() => setIsOpen(true), [])
  const close = useCallback(() => setIsOpen(false), [])
  const toggle = useCallback(() => setIsOpen((prev) => !prev), [])
  const setOpen = useCallback((v: boolean) => setIsOpen(v), [])

  return useMemo(
    () => ({ isOpen, open, close, toggle, setOpen }),
    [isOpen, open, close, toggle, setOpen],
  )
}
