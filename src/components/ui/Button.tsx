// src/components/ui/Button.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Button
 * Variant-driven button with loading state, icons (L/R), haptics, a11y.
 * ============================================================================
 */

import React, { forwardRef } from 'react'
import { cn } from '@/lib/utils'
import { useHaptic, type UseHapticResult } from '@/hooks'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type ButtonVariant =
  | 'primary'
  | 'ghost'
  | 'danger'
  | 'success'
  | 'warning'
  | 'outline'
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg'
export type HapticType = 'light' | 'medium' | 'heavy' | 'success' | 'error' | 'warning' | 'none'

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  loading?: boolean
  /** Icon placed before children. */
  leftIcon?: React.ReactNode
  /** Icon placed after children. */
  rightIcon?: React.ReactNode
  /** Legacy alias for `leftIcon` — kept for backwards compat. */
  icon?: React.ReactNode
  /** Haptic feedback preset. Default: 'light'. Use 'none' to disable. */
  haptic?: HapticType
  fullWidth?: boolean
  /**
   * Render as icon-only button (no children). Requires `aria-label`
   * for accessibility — if absent, a dev warning is emitted.
   */
  iconOnly?: boolean
}

// ─────────────────────────────────────────────────────────────
// Styles
// ─────────────────────────────────────────────────────────────

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border-cyan/40 bg-cyan/10 text-cyan hover:border-cyan/60 hover:bg-cyan/20 shadow-[0_0_15px_rgba(0,212,255,0.1)]',
  ghost:
    'border-transparent bg-transparent text-ink-dim hover:bg-white/5 hover:text-ink',
  danger: 'border-red/40 bg-red/10 text-red hover:border-red/60 hover:bg-red/20',
  success:
    'border-green/40 bg-green/10 text-green hover:border-green/60 hover:bg-green/20',
  warning:
    'border-yellow/40 bg-yellow/10 text-yellow hover:border-yellow/60 hover:bg-yellow/20',
  outline:
    'border-border bg-transparent text-ink hover:bg-surface hover:border-border-hi',
}

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'gap-1 px-2 py-1 text-[10px]',
  sm: 'gap-1.5 px-3 py-1.5 text-xs',
  md: 'gap-2 px-4 py-2 text-xs',
  lg: 'gap-2.5 px-5 py-2.5 text-sm',
}

/** Icon-only variants use square-ish sizing. */
const ICON_ONLY_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-6 w-6 p-0',
  sm: 'h-8 w-8 p-0',
  md: 'h-10 w-10 p-0',
  lg: 'h-12 w-12 p-0',
}

const SPINNER_SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-2.5 w-2.5',
  sm: 'h-3.5 w-3.5',
  md: 'h-4 w-4',
  lg: 'h-5 w-5',
}

// ─────────────────────────────────────────────────────────────
// Haptic dispatch (explicit — no dynamic index access)
// ─────────────────────────────────────────────────────────────

function fireHaptic(haptics: UseHapticResult, type: HapticType): void {
  switch (type) {
    case 'light':
      haptics.light()
      break
    case 'medium':
      haptics.medium()
      break
    case 'heavy':
      haptics.heavy()
      break
    case 'success':
      haptics.success()
      break
    case 'error':
      haptics.error()
      break
    case 'warning':
      haptics.warning()
      break
    case 'none':
    default:
      break
  }
}

// ─────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = 'ghost',
      size = 'sm',
      loading = false,
      leftIcon,
      rightIcon,
      icon,
      haptic = 'light',
      fullWidth = false,
      iconOnly = false,
      className,
      onClick,
      children,
      disabled,
      type = 'button',
      'aria-label': ariaLabel,
      ...props
    },
    ref,
  ) {
    const haptics = useHaptic()

    // Legacy `icon` prop — alias for `leftIcon`
    const leadingIcon = leftIcon ?? icon

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (disabled || loading) return
      fireHaptic(haptics, haptic)
      onClick?.(e)
    }

    // A11y: warn if icon-only without aria-label (in dev)
    if (
      import.meta.env.DEV &&
      iconOnly &&
      !ariaLabel &&
      !children
    ) {
      console.warn(
        '[Button] iconOnly requires an `aria-label` for screen reader users',
      )
    }

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading}
        onClick={handleClick}
        aria-busy={loading || undefined}
        aria-label={ariaLabel}
        className={cn(
          'inline-flex items-center justify-center rounded-lg border font-mono font-bold uppercase tracking-wider transition-all duration-200',
          'active:scale-[0.97]',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)]',
          'disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100',
          VARIANT_CLASSES[variant],
          iconOnly ? ICON_ONLY_SIZE_CLASSES[size] : SIZE_CLASSES[size],
          fullWidth && 'w-full',
          className,
        )}
        {...props}
      >
        {loading ? (
          <>
            <span
              className={cn(
                'inline-block animate-spin rounded-full border-2 border-current border-t-transparent',
                SPINNER_SIZE_CLASSES[size],
              )}
              aria-hidden="true"
            />
            <span className="sr-only">Loading</span>
          </>
        ) : (
          <>
            {leadingIcon && (
              <span
                className="inline-flex shrink-0 text-sm"
                aria-hidden="true"
              >
                {leadingIcon}
              </span>
            )}
            {children && (
              <span className={cn(loading && 'opacity-80')}>
                {children}
              </span>
            )}
            {rightIcon && (
              <span
                className="inline-flex shrink-0 text-sm"
                aria-hidden="true"
              >
                {rightIcon}
              </span>
            )}
          </>
        )}
      </button>
    )
  },
)

Button.displayName = 'Button'
