// src/components/ui/Skeleton.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Skeleton
 * Loading placeholders with shimmer/pulse animation, reduced-motion safety,
 * and composite layouts.
 * ============================================================================
 */

import React, {
  memo,
  useEffect,
  useState,
  type CSSProperties,
} from 'react'
import { cn } from '@/lib/utils'
import { tokens } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Reduced motion hook
// ─────────────────────────────────────────────────────────────

function usePrefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  const [reduced, setReduced] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return reduced
}

// ─────────────────────────────────────────────────────────────
// Base Skeleton
// ─────────────────────────────────────────────────────────────

export type SkeletonVariant = 'default' | 'text' | 'circular' | 'rect'
export type SkeletonAnimation = 'shimmer' | 'pulse' | 'none'

export interface SkeletonProps {
  className?: string
  variant?: SkeletonVariant
  width?: string | number
  height?: string | number
  /** Override corner radius (any CSS value). */
  rounded?: string
  animate?: SkeletonAnimation
  /** Disable animation entirely when user prefers reduced motion. Default: true. */
  respectReducedMotion?: boolean
  /** Delay in ms before showing — prevents flicker on fast loads. Default: 0. */
  delay?: number
}

const VARIANT_CLASSES: Record<SkeletonVariant, string> = {
  default: 'rounded',
  text: 'rounded-md',
  circular: 'rounded-full',
  rect: 'rounded-lg',
}

function toCssSize(v: string | number | undefined): string | undefined {
  if (v === undefined) return undefined
  return typeof v === 'number' ? `${v}px` : v
}

export const Skeleton = memo(function Skeleton({
  className,
  variant = 'default',
  width,
  height,
  rounded,
  animate = 'shimmer',
  respectReducedMotion = true,
  delay = 0,
}: SkeletonProps) {
  const prefersReduced = usePrefersReducedMotion()
  const shouldAnimate =
    animate !== 'none' && !(respectReducedMotion && prefersReduced)

  // Delay render — avoid skeleton flash for fast loads
  const [visible, setVisible] = useState(delay === 0)
  useEffect(() => {
    if (delay === 0) {
      setVisible(true)
      return
    }
    const timer = setTimeout(() => setVisible(true), delay)
    return () => clearTimeout(timer)
  }, [delay])

  if (!visible) return null

  const style: CSSProperties = {
    width: toCssSize(width),
    height: toCssSize(height),
    backgroundColor: tokens.surface || '#0F172A',
  }

  const animationClass =
    shouldAnimate && animate === 'shimmer'
      ? cn(
          'relative overflow-hidden',
          'before:absolute before:inset-0 before:-translate-x-full',
          'before:animate-[shimmer_2s_infinite]',
          'before:bg-gradient-to-r before:from-transparent before:via-white/5 before:to-transparent',
        )
      : shouldAnimate && animate === 'pulse'
        ? 'animate-pulse'
        : ''

  return (
    <div
      aria-hidden="true"
      className={cn(
        'bg-surface/70',
        rounded || VARIANT_CLASSES[variant],
        animationClass,
        className,
      )}
      style={style}
    />
  )
})

// ─────────────────────────────────────────────────────────────
// SkeletonText — multi-line text placeholder
// ─────────────────────────────────────────────────────────────

export interface SkeletonTextProps {
  /** Number of lines. Default: 3. */
  lines?: number
  /** Height of each line in px. Default: 10. */
  lineHeight?: number
  /** Gap between lines in px. Default: 8. */
  gap?: number
  /** Width of last line (usually shorter). Default: '60%'. */
  lastLineWidth?: string | number
  className?: string
}

export const SkeletonText = memo(function SkeletonText({
  lines = 3,
  lineHeight = 10,
  gap = 8,
  lastLineWidth = '60%',
  className,
}: SkeletonTextProps) {
  return (
    <div
      className={cn('flex flex-col', className)}
      style={{ gap }}
      aria-hidden="true"
    >
      {Array.from({ length: lines }).map((_, i) => {
        const isLast = i === lines - 1
        return (
          <Skeleton
            key={i}
            variant="text"
            height={lineHeight}
            width={isLast ? lastLineWidth : '100%'}
          />
        )
      })}
    </div>
  )
})

// ─────────────────────────────────────────────────────────────
// Deterministic bar heights (avoid Math.random in render!)
// ─────────────────────────────────────────────────────────────

/**
 * Fixed-height bars for the module skeleton preview. Values chosen to
 * visually mimic a real chart without randomness (prevents rerender jank
 * and matches between SSR/CSR).
 */
const BAR_HEIGHTS = [42, 68, 55, 78, 48, 72, 60, 85, 52, 65, 70, 58] as const

// ─────────────────────────────────────────────────────────────
// ModuleSkeleton — full-page loading placeholder
// ─────────────────────────────────────────────────────────────

export function ModuleSkeleton() {
  return (
    <div
      className="space-y-6 p-4"
      role="status"
      aria-label="Loading module"
      aria-busy="true"
      aria-live="polite"
    >
      {/* Header row */}
      <div className="flex items-center gap-4">
        <Skeleton className="h-10 w-64" />
        <div className="ml-auto flex gap-2">
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-8 w-20" />
        </div>
      </div>

      {/* KPI grid */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="space-y-3 rounded-xl border border-border/50 bg-panel p-4"
          >
            <Skeleton variant="text" className="h-3 w-16" />
            <Skeleton className="h-8 w-24" />
            <Skeleton variant="text" className="h-2 w-full" />
          </div>
        ))}
      </div>

      {/* Charts + side panel */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <div className="h-64 rounded-xl border border-border/50 bg-panel p-4">
            <div className="mb-6 flex justify-between">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-5 w-16" />
            </div>
            <div
              className="flex h-40 items-end gap-2"
              aria-hidden="true"
            >
              {BAR_HEIGHTS.map((h, i) => (
                <Skeleton
                  key={i}
                  className="flex-1"
                  height={`${h}%`}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="space-y-4">
          <div className="h-64 rounded-xl border border-border/50 bg-panel p-4">
            <Skeleton variant="text" className="mb-4 h-4 w-full" />
            <div className="space-y-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex gap-3">
                  <Skeleton variant="circular" className="h-8 w-8" />
                  <div className="flex-1 space-y-2">
                    <Skeleton variant="text" className="h-2 w-3/4" />
                    <Skeleton variant="text" className="h-2 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Visually hidden loading text */}
      <span className="sr-only">Loading content, please wait…</span>
    </div>
  )
}
