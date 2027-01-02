// src/components/ui/Tooltip.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Tooltip
 * Portal tooltip with auto-flip placement, cursor-follow, keyboard support,
 * and WCAG 1.4.13 compliance (Escape to dismiss).
 * ============================================================================
 */

import React, {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { cn } from '@/lib/utils'
import { tokens } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right'

export interface TooltipProps {
  /** Tooltip title (bold, cyan). Optional if `description` present. */
  title?: string
  /** Body text (smaller, muted). */
  description?: string
  /** Trigger element — must be a single React element. */
  children: ReactElement
  /** Max width of tooltip in px. Default: 280. */
  maxWidth?: number
  /** Hover delay before showing in ms. Default: 300. */
  delay?: number
  /** Follow cursor instead of anchoring to element. Default: false. */
  followCursor?: boolean
  /** Preferred placement. Auto-flips on overflow. Default: 'top'. */
  placement?: TooltipPlacement
  /** Distance from trigger in px. Default: 8. */
  offset?: number
  /** Show arrow. Default: true. */
  arrow?: boolean
  /** Custom className for tooltip panel. */
  className?: string
  /** Custom className for trigger wrapper. */
  triggerClassName?: string
  /** Disable tooltip completely. */
  disabled?: boolean
  /** Touch long-press delay in ms. Default: 500. */
  touchDelay?: number
}

interface Position {
  left: number
  top: number
  placement: TooltipPlacement
  arrowOffset: number
}

// ─────────────────────────────────────────────────────────────
// Positioning
// ─────────────────────────────────────────────────────────────

const VIEWPORT_MARGIN = 12
const OPPOSITE: Record<TooltipPlacement, TooltipPlacement> = {
  top: 'bottom',
  bottom: 'top',
  left: 'right',
  right: 'left',
}

function tryPlacement(
  triggerRect: DOMRect,
  tooltipRect: DOMRect,
  placement: TooltipPlacement,
  offset: number,
): Position | null {
  let left = 0
  let top = 0

  switch (placement) {
    case 'top':
      left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2
      top = triggerRect.top - tooltipRect.height - offset
      break
    case 'bottom':
      left = triggerRect.left + triggerRect.width / 2 - tooltipRect.width / 2
      top = triggerRect.bottom + offset
      break
    case 'left':
      left = triggerRect.left - tooltipRect.width - offset
      top = triggerRect.top + triggerRect.height / 2 - tooltipRect.height / 2
      break
    case 'right':
      left = triggerRect.right + offset
      top = triggerRect.top + triggerRect.height / 2 - tooltipRect.height / 2
      break
  }

  const overflowsX =
    left - VIEWPORT_MARGIN < 0 ||
    left + tooltipRect.width + VIEWPORT_MARGIN > window.innerWidth
  const overflowsY =
    top - VIEWPORT_MARGIN < 0 ||
    top + tooltipRect.height + VIEWPORT_MARGIN > window.innerHeight

  if (overflowsX || overflowsY) return null

  // Arrow offset from tooltip's horizontal center — needed when tooltip
  // is clamped horizontally (arrow should still point at trigger center).
  const triggerCenterX = triggerRect.left + triggerRect.width / 2
  const tooltipCenterX = left + tooltipRect.width / 2
  const arrowOffset = triggerCenterX - tooltipCenterX

  return { left, top, placement, arrowOffset }
}

function clampToViewport(pos: Position, tooltipRect: DOMRect): Position {
  const left = Math.max(
    VIEWPORT_MARGIN,
    Math.min(pos.left, window.innerWidth - tooltipRect.width - VIEWPORT_MARGIN),
  )
  const top = Math.max(
    VIEWPORT_MARGIN,
    Math.min(pos.top, window.innerHeight - tooltipRect.height - VIEWPORT_MARGIN),
  )
  return { ...pos, left, top }
}

function computePosition(
  triggerRect: DOMRect,
  tooltipRect: DOMRect,
  preferred: TooltipPlacement,
  offset: number,
  cursor?: { x: number; y: number },
): Position {
  if (cursor) {
    // Follow-cursor: anchor under cursor, clamp to viewport
    const left = cursor.x + offset
    const top = cursor.y + offset
    const clamped = clampToViewport(
      { left, top, placement: 'top', arrowOffset: 0 },
      tooltipRect,
    )
    return clamped
  }

  // Try preferred placement, then opposite
  let pos = tryPlacement(triggerRect, tooltipRect, preferred, offset)
  if (!pos) pos = tryPlacement(triggerRect, tooltipRect, OPPOSITE[preferred], offset)

  if (!pos) {
    // Fallback: clamp preferred placement into viewport
    const fallback = tryPlacement(
      triggerRect,
      tooltipRect,
      preferred,
      offset,
    ) ?? {
      left: triggerRect.left,
      top: triggerRect.top - tooltipRect.height - offset,
      placement: preferred,
      arrowOffset: 0,
    }
    pos = clampToViewport(fallback, tooltipRect)
  }

  return pos
}

// ─────────────────────────────────────────────────────────────
// Tooltip
// ─────────────────────────────────────────────────────────────

export function Tooltip({
  title,
  description,
  children,
  maxWidth = 280,
  delay = 300,
  followCursor = false,
  placement = 'top',
  offset = 8,
  arrow = true,
  className,
  triggerClassName,
  disabled = false,
  touchDelay = 500,
}: TooltipProps) {
  const [visible, setVisible] = useState(false)
  const [position, setPosition] = useState<Position>({
    left: 0,
    top: 0,
    placement: 'top',
    arrowOffset: 0,
  })
  const [mounted, setMounted] = useState(false)

  const triggerRef = useRef<HTMLSpanElement>(null)
  const tooltipRef = useRef<HTMLDivElement>(null)
  const showTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rafRef = useRef<number | null>(null)
  const pointerActiveRef = useRef(false)
  const focusActiveRef = useRef(false)

  const id = useId()

  useEffect(() => {
    setMounted(true)
  }, [])

  const updatePosition = useCallback(
    (cursorX?: number, cursorY?: number) => {
      if (!triggerRef.current || !tooltipRef.current) return
      const triggerRect = triggerRef.current.getBoundingClientRect()
      const tooltipRect = tooltipRef.current.getBoundingClientRect()
      const newPos = computePosition(
        triggerRect,
        tooltipRect,
        placement,
        offset,
        followCursor && cursorX !== undefined && cursorY !== undefined
          ? { x: cursorX, y: cursorY }
          : undefined,
      )
      setPosition(newPos)
    },
    [placement, offset, followCursor],
  )

  // Reposition on scroll/resize
  useEffect(() => {
    if (!visible) return
    const onUpdate = () => updatePosition()
    window.addEventListener('scroll', onUpdate, true)
    window.addEventListener('resize', onUpdate)
    const observer = new ResizeObserver(onUpdate)
    if (triggerRef.current) observer.observe(triggerRef.current)
    if (tooltipRef.current) observer.observe(tooltipRef.current)
    return () => {
      window.removeEventListener('scroll', onUpdate, true)
      window.removeEventListener('resize', onUpdate)
      observer.disconnect()
    }
  }, [visible, updatePosition])

  const show = useCallback(() => {
    if (disabled) return
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
    if (showTimerRef.current) clearTimeout(showTimerRef.current)
    showTimerRef.current = setTimeout(() => {
      showTimerRef.current = null
      setVisible(true)
    }, delay)
  }, [disabled, delay])

  const hide = useCallback(() => {
    if (showTimerRef.current) {
      clearTimeout(showTimerRef.current)
      showTimerRef.current = null
    }
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
    // Tiny delay to allow pointer to travel to tooltip itself (hoverable).
    hideTimerRef.current = setTimeout(() => {
      hideTimerRef.current = null
      setVisible(false)
    }, 100)
  }, [])

  const hideNow = useCallback(() => {
    if (showTimerRef.current) {
      clearTimeout(showTimerRef.current)
      showTimerRef.current = null
    }
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
    setVisible(false)
  }, [])

  // Escape dismisses tooltip (WCAG 1.4.13)
  useEffect(() => {
    if (!visible) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hideNow()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [visible, hideNow])

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (showTimerRef.current) clearTimeout(showTimerRef.current)
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current)
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [])

  // Position update after visible — one frame after render
  useEffect(() => {
    if (!visible) return
    const raf = requestAnimationFrame(() => updatePosition())
    return () => cancelAnimationFrame(raf)
  }, [visible, updatePosition])

  const handleMouseEnter = () => {
    pointerActiveRef.current = true
    show()
  }

  const handleMouseLeave = () => {
    pointerActiveRef.current = false
    // Only hide if focus is not active (avoid flicker on mouse-out)
    if (!focusActiveRef.current) hide()
  }

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      if (!followCursor || !visible) return
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      rafRef.current = requestAnimationFrame(() => {
        updatePosition(e.clientX, e.clientY)
      })
    },
    [followCursor, visible, updatePosition],
  )

  const handleFocus = () => {
    focusActiveRef.current = true
    show()
  }

  const handleBlur = () => {
    focusActiveRef.current = false
    if (!pointerActiveRef.current) hide()
  }

  // Touch — long press
  const touchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleTouchStart = () => {
    touchTimerRef.current = setTimeout(() => setVisible(true), touchDelay)
  }

  const handleTouchEnd = () => {
    if (touchTimerRef.current) {
      clearTimeout(touchTimerRef.current)
      touchTimerRef.current = null
    }
    setVisible(false)
  }

  // Empty content guard
  if (!title && !description) {
    return children
  }

  return (
    <>
      {/* Clone child to attach handlers — preserves child's semantics (no forced role="button") */}
      {cloneElement(children as ReactElement<Record<string, unknown>>, {
        ref: (node: HTMLElement | null) => {
          ;(triggerRef as React.MutableRefObject<HTMLElement | null>).current =
            node
          // Preserve existing ref if child had one
          const childRef = (
            children as ReactElement & { ref?: React.Ref<HTMLElement> }
          ).ref
          if (typeof childRef === 'function') childRef(node)
          else if (childRef && typeof childRef === 'object') {
            ;(childRef as React.MutableRefObject<HTMLElement | null>).current =
              node
          }
        },
        onMouseEnter: handleMouseEnter,
        onMouseLeave: handleMouseLeave,
        onMouseMove: handleMouseMove,
        onFocus: handleFocus,
        onBlur: handleBlur,
        onTouchStart: handleTouchStart,
        onTouchEnd: handleTouchEnd,
        'aria-describedby': visible ? id : undefined,
        className: cn(
          (children.props as { className?: string }).className,
          triggerClassName,
        ),
      })}

      {mounted &&
        createPortal(
          <AnimatePresence>
            {visible && (
              <motion.div
                ref={tooltipRef}
                id={id}
                role="tooltip"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.14, ease: 'easeOut' }}
                style={{
                  position: 'fixed',
                  left: position.left,
                  top: position.top,
                  zIndex: 99999,
                  maxWidth,
                }}
                className={cn(
                  'pointer-events-none rounded-lg border border-border bg-panel text-ink shadow-xl backdrop-blur-sm',
                  className,
                )}
                onMouseEnter={() => {
                  // Allow pointer to move into tooltip (keeps it open)
                  if (hideTimerRef.current) {
                    clearTimeout(hideTimerRef.current)
                    hideTimerRef.current = null
                  }
                }}
                onMouseLeave={hide}
              >
                {arrow && !followCursor && (
                  <div
                    style={arrowStyle(position)}
                    aria-hidden="true"
                  />
                )}
                <div className="px-3 py-2">
                  {title && (
                    <div className="font-mono text-[0.65rem] font-semibold uppercase tracking-wider text-cyan">
                      {title}
                    </div>
                  )}
                  {description && (
                    <div
                      className={cn(
                        'font-body text-[0.7rem] leading-relaxed text-ink-mid',
                        title && 'mt-1',
                      )}
                    >
                      {description}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  )
}

// ─────────────────────────────────────────────────────────────
// Arrow renderer
// ─────────────────────────────────────────────────────────────

function arrowStyle(position: Position): React.CSSProperties {
  const base: React.CSSProperties = {
    position: 'absolute',
    width: 0,
    height: 0,
    borderStyle: 'solid',
    pointerEvents: 'none',
    filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.2))',
  }
  const color = tokens.panel || '#0B141E'

  switch (position.placement) {
    case 'top':
      return {
        ...base,
        bottom: -6,
        left: `calc(50% + ${position.arrowOffset}px)`,
        transform: 'translateX(-50%)',
        borderWidth: '6px 6px 0 6px',
        borderColor: `${color} transparent transparent transparent`,
      }
    case 'bottom':
      return {
        ...base,
        top: -6,
        left: `calc(50% + ${position.arrowOffset}px)`,
        transform: 'translateX(-50%)',
        borderWidth: '0 6px 6px 6px',
        borderColor: `transparent transparent ${color} transparent`,
      }
    case 'left':
      return {
        ...base,
        right: -6,
        top: '50%',
        transform: 'translateY(-50%)',
        borderWidth: '6px 0 6px 6px',
        borderColor: `transparent transparent transparent ${color}`,
      }
    case 'right':
      return {
        ...base,
        left: -6,
        top: '50%',
        transform: 'translateY(-50%)',
        borderWidth: '6px 6px 6px 0',
        borderColor: `transparent ${color} transparent transparent`,
      }
    default:
      return base
  }
}

// ─────────────────────────────────────────────────────────────
// HelpTooltip
// ─────────────────────────────────────────────────────────────

export interface HelpTooltipProps {
  title?: string
  description?: string
  placement?: TooltipPlacement
}

export function HelpTooltip({
  title,
  description,
  placement,
}: HelpTooltipProps) {
  return (
    <Tooltip title={title} description={description} placement={placement}>
      <span
        className={cn(
          'inline-flex h-4 w-4 items-center justify-center rounded-full',
          'border border-cyan/30 bg-cyan/10 text-[0.5rem] font-mono font-bold text-cyan',
          'transition-colors hover:bg-cyan/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50',
        )}
        aria-label="Help"
        role="img"
      >
        ?
      </span>
    </Tooltip>
  )
}
