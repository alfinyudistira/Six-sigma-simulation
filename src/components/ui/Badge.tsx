// src/components/ui/Badge.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Badge primitives
 * Badge, StatusDot, KPIChip, DemoTag — all locale/theme-aware.
 * ============================================================================
 */

import React from 'react'
import { cn } from '@/lib/utils'
import { tokens } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type BadgeColor =
  | 'cyan'
  | 'green'
  | 'red'
  | 'yellow'
  | 'orange'
  | 'dim'
export type BadgeSize = 'sm' | 'md'

// ─────────────────────────────────────────────────────────────
// Token mapping (typed — no `as any`)
// ─────────────────────────────────────────────────────────────

const BADGE_COLOR_STYLES: Record<
  BadgeColor,
  { bg: string; border: string; text: string; glow: string; hex: string }
> = {
  cyan: {
    bg: 'bg-cyan/10',
    border: 'border-cyan/30',
    text: 'text-cyan',
    glow: 'shadow-[0_0_8px_rgba(0,212,255,0.3)]',
    hex: tokens.cyan,
  },
  green: {
    bg: 'bg-green/10',
    border: 'border-green/30',
    text: 'text-green',
    glow: 'shadow-[0_0_8px_rgba(0,255,156,0.3)]',
    hex: tokens.green,
  },
  red: {
    bg: 'bg-red/10',
    border: 'border-red/30',
    text: 'text-red',
    glow: 'shadow-[0_0_8px_rgba(255,59,92,0.3)]',
    hex: tokens.red,
  },
  yellow: {
    bg: 'bg-yellow/10',
    border: 'border-yellow/30',
    text: 'text-yellow',
    glow: 'shadow-[0_0_8px_rgba(255,214,10,0.3)]',
    hex: tokens.yellow,
  },
  orange: {
    bg: 'bg-orange/10',
    border: 'border-orange/30',
    text: 'text-orange',
    glow: 'shadow-[0_0_8px_rgba(255,140,0,0.3)]',
    hex: tokens.orange,
  },
  dim: {
    bg: 'bg-surface/80',
    border: 'border-border',
    text: 'text-ink-dim',
    glow: '',
    hex: tokens.textDim,
  },
}

const BADGE_SIZE_STYLES: Record<BadgeSize, string> = {
  sm: 'px-1.5 py-0.5 text-[0.6rem]',
  md: 'px-2 py-0.5 text-[0.65rem]',
}

// ─────────────────────────────────────────────────────────────
// Badge
// ─────────────────────────────────────────────────────────────

export interface BadgeProps {
  label: string
  color?: BadgeColor
  size?: BadgeSize
  glow?: boolean
  outline?: boolean
  className?: string
  'aria-label'?: string
}

export function Badge({
  label,
  color = 'cyan',
  size = 'sm',
  glow = false,
  outline = false,
  className,
  'aria-label': ariaLabel,
}: BadgeProps) {
  const styles = BADGE_COLOR_STYLES[color]
  const sizeClass = BADGE_SIZE_STYLES[size]

  return (
    <span
      className={cn(
        'inline-flex items-center justify-center rounded border font-mono font-bold uppercase tracking-wider',
        sizeClass,
        // Border always present (color varies)
        styles.border,
        // Fill + text only when not outlined
        !outline && `${styles.bg} ${styles.text}`,
        outline && 'bg-transparent',
        glow && styles.glow,
        className,
      )}
      // Outline mode needs text color via style (class would need dynamic)
      style={outline ? { color: styles.hex } : undefined}
      aria-label={ariaLabel ?? label}
    >
      {label}
    </span>
  )
}

// ─────────────────────────────────────────────────────────────
// StatusDot
// ─────────────────────────────────────────────────────────────

export interface StatusDotProps {
  /** Off state (greyed out, no pulse). */
  active?: boolean
  /** Dot color (any valid CSS color). */
  color?: string
  /** Pulse animation when active. */
  pulse?: boolean
  size?: 'sm' | 'md'
  className?: string
  /** Screen-reader label. Omit for decorative usage. */
  'aria-label'?: string
}

export function StatusDot({
  active = true,
  color = tokens.green,
  pulse = true,
  size = 'sm',
  className,
  'aria-label': ariaLabel,
}: StatusDotProps) {
  const sizeClass = size === 'sm' ? 'h-1.5 w-1.5' : 'h-2 w-2'
  const decorative = !ariaLabel

  return (
    <span
      className={cn(
        'inline-block rounded-full transition-all',
        sizeClass,
        active && pulse && 'animate-pulse',
        className,
      )}
      style={{
        backgroundColor: active ? color : 'rgba(255,255,255,0.2)',
        boxShadow: active && pulse ? `0 0 8px ${color}` : undefined,
      }}
      aria-hidden={decorative || undefined}
      aria-label={ariaLabel}
      role={decorative ? undefined : 'status'}
    />
  )
}

// ─────────────────────────────────────────────────────────────
// KPIChip
// ─────────────────────────────────────────────────────────────

export interface KPIChipProps {
  label: string
  value: string | number
  color?: BadgeColor
  unit?: string
  size?: 'sm' | 'md'
  /** Optional click handler — turns chip into an interactive stat. */
  onClick?: () => void
  className?: string
}

export function KPIChip({
  label,
  value,
  color = 'cyan',
  unit,
  size = 'sm',
  onClick,
  className,
}: KPIChipProps) {
  const styles = BADGE_COLOR_STYLES[color]
  const interactive = !!onClick

  const sizeClass =
    size === 'sm' ? 'px-3 py-1.5' : 'px-4 py-2'
  const valueClass =
    size === 'sm' ? 'text-sm' : 'text-base'
  const labelClass =
    size === 'sm' ? 'text-[0.5rem]' : 'text-[0.55rem]'

  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (interactive && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          onClick?.()
        }
      }}
      className={cn(
        'flex flex-col items-center rounded-lg border text-center',
        sizeClass,
        styles.bg,
        styles.border,
        interactive &&
          'cursor-pointer transition-colors hover:brightness-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50 active:scale-95',
        className,
      )}
      style={interactive ? { outlineColor: styles.hex } : undefined}
    >
      <span
        className={cn(
          'font-mono font-bold uppercase tracking-[0.1em] opacity-60',
          labelClass,
        )}
        style={{ color: tokens.textDim }}
      >
        {label}
      </span>
      <span
        className={cn(
          'font-mono font-bold leading-tight',
          valueClass,
          styles.text,
        )}
      >
        {value}
        {unit && (
          <span className="ml-0.5 text-[0.6rem] font-normal opacity-50">
            {unit}
          </span>
        )}
      </span>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// DemoTag
// ─────────────────────────────────────────────────────────────

export interface DemoTagProps {
  /** Default: 'DEMO'. */
  label?: string
  className?: string
}

export function DemoTag({ label = 'DEMO', className }: DemoTagProps) {
  return (
    <Badge
      label={label}
      color="yellow"
      size="sm"
      glow
      className={className}
    />
  )
}
