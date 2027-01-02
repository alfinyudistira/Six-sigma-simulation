// src/components/ui/Confirm.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — ConfirmButton
 * Inline confirmation UI: click → swaps to yes/cancel with keyboard support.
 * ============================================================================
 */

import React, {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { useHaptic } from '@/hooks'
import { tokens } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type ConfirmVariant = 'danger' | 'warning' | 'primary'

export interface ConfirmButtonProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  /** Called when the user clicks "Yes". */
  onConfirm: () => void
  /** Primary button label. */
  label?: React.ReactNode
  /** Confirm (Yes) label. */
  confirmLabel?: string
  /** Cancel label. */
  cancelLabel?: string
  /** Optional prompt shown next to Yes/Cancel. */
  message?: React.ReactNode
  /** Color scheme. */
  variant?: ConfirmVariant
  /** Icon shown on the primary button. */
  icon?: React.ReactNode
  /** Size preset for the primary button. */
  size?: 'xs' | 'sm' | 'md'
  /** `data-testid` root prefix (auto-suffixed: -button, -yes, -cancel, -ui). */
  'data-testid'?: string
}

// ─────────────────────────────────────────────────────────────
// Variant tokens
// ─────────────────────────────────────────────────────────────

const VARIANT_CLASSES: Record<
  ConfirmVariant,
  { bg: string; border: string; text: string; confirmBg: string; confirmText: string }
> = {
  danger: {
    bg: 'bg-red/10',
    border: 'border-red/40',
    text: 'text-red',
    confirmBg: 'bg-red',
    confirmText: 'text-bg',
  },
  warning: {
    bg: 'bg-yellow/10',
    border: 'border-yellow/40',
    text: 'text-yellow',
    confirmBg: 'bg-yellow',
    confirmText: 'text-bg',
  },
  primary: {
    bg: 'bg-cyan/10',
    border: 'border-cyan/40',
    text: 'text-cyan',
    confirmBg: 'bg-cyan',
    confirmText: 'text-bg',
  },
}

const VARIANT_COLOR: Record<ConfirmVariant, string> = {
  danger: tokens.red,
  warning: tokens.yellow,
  primary: tokens.cyan,
}

// ─────────────────────────────────────────────────────────────
// Reduced motion (single-subscription, no double render)
// ─────────────────────────────────────────────────────────────

function subscribePrefersReducedMotion(callback: () => void): () => void {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {}
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
  mq.addEventListener('change', callback)
  return () => mq.removeEventListener('change', callback)
}

function getPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribePrefersReducedMotion,
    getPrefersReducedMotion,
    () => false,
  )
}

// ─────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────

export function ConfirmButton({
  onConfirm,
  label = 'Confirm',
  confirmLabel = 'Yes',
  cancelLabel = 'Cancel',
  message,
  variant = 'warning',
  icon,
  size = 'sm',
  className,
  'data-testid': dataTestId,
  disabled,
  ...btnProps
}: ConfirmButtonProps) {
  const [confirming, setConfirming] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const confirmId = useId()

  const { light, medium } = useHaptic()
  const prefersReducedMotion = usePrefersReducedMotion()
  const styles = VARIANT_CLASSES[variant]
  const color = VARIANT_COLOR[variant]

  const sizeClass = size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-4 py-2 text-sm'
  const transitionDuration = prefersReducedMotion ? 0 : 0.15

  // ── Focus management ────────────────────────────────────
  // Move focus into the confirm UI on open, return to primary on cancel.
  useEffect(() => {
    if (!confirming) return
    const raf = requestAnimationFrame(() => {
      confirmRef.current?.focus()
    })
    return () => cancelAnimationFrame(raf)
  }, [confirming])

  const cancelConfirm = useCallback(() => {
    light()
    setConfirming(false)
    // Return focus to primary after the DOM settles.
    requestAnimationFrame(() => primaryRef.current?.focus())
  }, [light])

  const acceptConfirm = useCallback(() => {
    medium()
    onConfirm()
    setConfirming(false)
  }, [medium, onConfirm])

  // ── Escape + Enter shortcuts ────────────────────────────
  useEffect(() => {
    if (!confirming) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        cancelConfirm()
      }
      // Enter inside the confirm UI = accept (unless focus is on Cancel).
      if (e.key === 'Enter') {
        const target = e.target as HTMLElement | null
        const onCancelBtn = target?.dataset.confirmBtn === 'cancel'
        if (!onCancelBtn) {
          e.preventDefault()
          acceptConfirm()
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [confirming, cancelConfirm, acceptConfirm])

  // ── Click-outside to cancel ─────────────────────────────
  useEffect(() => {
    if (!confirming) return

    const onPointerDown = (e: PointerEvent) => {
      if (
        rootRef.current &&
        !rootRef.current.contains(e.target as Node)
      ) {
        cancelConfirm()
      }
    }

    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [confirming, cancelConfirm])

  // ── Disabled state ──────────────────────────────────────
  if (disabled) {
    return (
      <button
        type="button"
        disabled
        className={cn(
          'inline-flex cursor-not-allowed items-center gap-2 rounded-lg border border-border/50 bg-surface/30 font-mono font-bold text-ink-dim/40',
          sizeClass,
          className,
        )}
        {...btnProps}
      >
        {icon && (
          <span aria-hidden="true" className="inline-flex shrink-0">
            {icon}
          </span>
        )}
        <span>{label}</span>
      </button>
    )
  }

  // ── Confirm UI (rendered when confirming) ───────────────
  return (
    <div
      ref={rootRef}
      className={cn('inline-flex items-center', className)}
      data-testid={dataTestId ?? 'confirm-root'}
    >
      <AnimatePresence mode="wait" initial={false}>
        {!confirming ? (
          <motion.button
            key="primary"
            ref={primaryRef}
            type="button"
            onClick={() => {
              light()
              setConfirming(true)
            }}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg border font-mono font-bold uppercase tracking-wider transition-colors',
              sizeClass,
              styles.bg,
              styles.border,
              styles.text,
              'hover:brightness-125 active:scale-95',
              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
            )}
            style={{ outlineColor: color }}
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: transitionDuration }}
            aria-haspopup="true"
            aria-expanded={confirming}
            data-testid={dataTestId ?? 'confirm-button'}
            {...(btnProps as React.ComponentPropsWithoutRef<typeof motion.button>)}
          >
            {icon && (
              <span aria-hidden="true" className="inline-flex shrink-0">
                {icon}
              </span>
            )}
            <span>{label}</span>
          </motion.button>
        ) : (
          <motion.div
            key="confirm-ui"
            id={confirmId}
            role="alertdialog"
            aria-label={
              typeof message === 'string' ? message : 'Confirm action'
            }
            initial={{ opacity: 0, x: 10 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 10 }}
            transition={{ duration: transitionDuration }}
            className={cn(
              'inline-flex items-center gap-2 rounded-lg border border-border/50 bg-panel p-1 shadow-xl',
            )}
            data-testid={dataTestId ? `${dataTestId}-ui` : 'confirm-ui'}
          >
            {message && (
              <span
                className="px-2 font-mono text-[10px] font-bold uppercase text-ink-dim/80"
                aria-live="polite"
              >
                {message}
              </span>
            )}

            <button
              ref={confirmRef}
              type="button"
              onClick={acceptConfirm}
              className={cn(
                'inline-flex items-center rounded-md px-3 py-1 text-[10px] font-bold uppercase tracking-tighter transition-transform active:scale-90',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
                styles.confirmBg,
                styles.confirmText,
              )}
              style={{ outlineColor: color }}
              data-confirm-btn="accept"
              data-testid={dataTestId ? `${dataTestId}-yes` : 'confirm-yes'}
            >
              {confirmLabel}
            </button>

            <button
              type="button"
              onClick={cancelConfirm}
              className="inline-flex items-center rounded-md border border-border bg-transparent px-2 py-1 font-mono text-[10px] font-bold text-ink-dim transition-colors hover:bg-white/5 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50"
              data-confirm-btn="cancel"
              data-testid={dataTestId ? `${dataTestId}-cancel` : 'confirm-cancel'}
            >
              {cancelLabel}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
