// src/hooks/useKeyboardNav.ts
/**
 * ============================================================================
 * AURORA/OS v2.0 — useKeyboardNav
 * Global keyboard navigation: tab hotkeys, escape, help, and command palette.
 * ============================================================================
 */

import { useEffect, useRef, useCallback } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore, type TabId } from '@/store/useAppStore'
import { useHaptic } from '@/hooks/useHaptic'

// ─────────────────────────────────────────────────────────────
// Defaults
// ─────────────────────────────────────────────────────────────

const DEFAULT_KEY_TAB_MAP: Record<string, TabId> = {
  '1': 'overview',
  '2': 'sigma',
  '3': 'dmaic',
  '4': 'fmea',
  '5': 'copq',
  '6': 'spc',
  '7': 'pareto',
  '8': 'rootcause',
  '9': 'triage',
  '0': 'universal',
  '-': 'ops',
  '=': 'settings',
} as const

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

export interface KeyboardNavOptions {
  enabled?: boolean
  keyMap?: Record<string, TabId>
  hapticFeedback?: boolean
  preventDefault?: boolean
  /** When true, ignore keys while user is typing. Default: true. */
  ignoreWhenEditing?: boolean
  /** Callback for `?` (help). Optional. */
  onHelp?: () => void
  /** Callback for `Cmd/Ctrl+K` (command palette). Optional. */
  onCommandPalette?: () => void
  /** Callback for `/` (search focus). Optional. */
  onSearchFocus?: () => void
  /** Callback when Escape is pressed with no modal open. Optional. */
  onEscape?: () => void
}

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const { tagName } = target
  return (
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    tagName === 'SELECT' ||
    target.isContentEditable
  )
}

// ─────────────────────────────────────────────────────────────
// Hook
// ─────────────────────────────────────────────────────────────

export function useKeyboardNav(options: KeyboardNavOptions = {}) {
  const {
    enabled = true,
    keyMap = DEFAULT_KEY_TAB_MAP,
    hapticFeedback = true,
    preventDefault = true,
    ignoreWhenEditing = true,
    onHelp,
    onCommandPalette,
    onSearchFocus,
    onEscape,
  } = options

  const { setActiveTab, setShowApp, setShowCompanySetup, showCompanySetup } =
    useAppStore(
      useShallow((state) => ({
        setActiveTab: state.setActiveTab,
        setShowApp: state.setShowApp,
        setShowCompanySetup: state.setShowCompanySetup,
        showCompanySetup: state.showCompanySetup,
      })),
    )

  const [, setSearchParams] = useSearchParams()
  const { light: hapticLight } = useHaptic()

  // Latest-refs to avoid re-binding listener on every render.
  const keyMapRef = useRef(keyMap)
  const hapticEnabledRef = useRef(hapticFeedback)
  const showCompanySetupRef = useRef(showCompanySetup)
  const onHelpRef = useRef(onHelp)
  const onCommandPaletteRef = useRef(onCommandPalette)
  const onSearchFocusRef = useRef(onSearchFocus)
  const onEscapeRef = useRef(onEscape)

  useEffect(() => { keyMapRef.current = keyMap }, [keyMap])
  useEffect(() => { hapticEnabledRef.current = hapticFeedback }, [hapticFeedback])
  useEffect(() => { showCompanySetupRef.current = showCompanySetup }, [showCompanySetup])
  useEffect(() => { onHelpRef.current = onHelp }, [onHelp])
  useEffect(() => { onCommandPaletteRef.current = onCommandPalette }, [onCommandPalette])
  useEffect(() => { onSearchFocusRef.current = onSearchFocus }, [onSearchFocus])
  useEffect(() => { onEscapeRef.current = onEscape }, [onEscape])

  const vibrate = useCallback(() => {
    if (!hapticEnabledRef.current) return
    try {
      hapticLight()
    } catch {
      /* ignore */
    }
  }, [hapticLight])

  useEffect(() => {
    if (!enabled) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (ignoreWhenEditing && isEditableElement(event.target)) return

      // ── Command palette: Cmd/Ctrl + K ─────────────────────
      if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
        if (!onCommandPaletteRef.current) return
        if (preventDefault) {
          event.preventDefault()
          event.stopPropagation()
        }
        vibrate()
        onCommandPaletteRef.current()
        return
      }

      // From here on, ignore any modifier combo unless explicitly handled above.
      if (event.ctrlKey || event.altKey || event.metaKey) return

      // ── Help: `?` ─────────────────────────────────────────
      if (event.key === '?' && onHelpRef.current) {
        if (preventDefault) {
          event.preventDefault()
          event.stopPropagation()
        }
        vibrate()
        onHelpRef.current()
        return
      }

      // ── Search focus: `/` ────────────────────────────────
      if (event.key === '/' && onSearchFocusRef.current) {
        if (preventDefault) {
          event.preventDefault()
          event.stopPropagation()
        }
        vibrate()
        onSearchFocusRef.current()
        return
      }

      // ── Tab hotkeys: 0-9, -, = ────────────────────────────
      const mappedTab = keyMapRef.current[event.key]
      if (mappedTab) {
        // Skip on auto-repeat — held key shouldn't spam tab switching.
        if (event.repeat) return
        if (preventDefault) {
          event.preventDefault()
          event.stopPropagation()
        }
        vibrate()

        setActiveTab(mappedTab)
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev)
            next.set('tab', mappedTab)
            return next
          },
          { replace: true },
        )
        return
      }

      // ── Escape: close modal, else exit app ────────────────
      if (event.key === 'Escape') {
        // Skip on auto-repeat — prevent runaway `setShowApp(false)` calls.
        if (event.repeat) return
        if (preventDefault) {
          event.preventDefault()
          event.stopPropagation()
        }
        vibrate()

        if (showCompanySetupRef.current) {
          setShowCompanySetup(false)
        } else if (onEscapeRef.current) {
          onEscapeRef.current()
        } else {
          setShowApp(false)
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, { passive: false })
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [
    enabled,
    preventDefault,
    ignoreWhenEditing,
    vibrate,
    setActiveTab,
    setSearchParams,
    setShowApp,
    setShowCompanySetup,
  ])
}
