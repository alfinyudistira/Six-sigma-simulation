// src/components/ui/LocaleSwitcher.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — LocaleSwitcher
 * Dropdown with full keyboard nav, ARIA listbox pattern, focus management.
 * ============================================================================
 */

import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useI18n } from '@/providers/I18nProvider'
import { useHaptic } from '@/hooks'
import { LOCALE_META, type SupportedLocale } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { tokens } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Hooks
// ─────────────────────────────────────────────────────────────

function useClickOutside(
  ref: React.RefObject<HTMLElement | null>,
  handler: () => void,
  enabled: boolean,
): void {
  const handlerRef = useRef(handler)
  useEffect(() => {
    handlerRef.current = handler
  }, [handler])

  useEffect(() => {
    if (!enabled) return
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        handlerRef.current()
      }
    }
    document.addEventListener('mousedown', onMouseDown)
    return () => document.removeEventListener('mousedown', onMouseDown)
  }, [ref, enabled])
}

// ─────────────────────────────────────────────────────────────
// Meta fallback (defensive)
// ─────────────────────────────────────────────────────────────

interface LocaleMeta {
  label: string
  flag: string
  defaultCurrency: string
  rtl: boolean
}

function getLocaleMeta(locale: SupportedLocale): LocaleMeta {
  return (
    LOCALE_META[locale] ?? {
      label: locale,
      flag: '🌐',
      defaultCurrency: 'USD',
      rtl: false,
    }
  )
}

// ─────────────────────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────────────────────

export function LocaleSwitcher() {
  const { locale, setLocale, availableLocales } = useI18n()
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)

  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  const { light: hapticLight } = useHaptic()

  const buttonId = useId()
  const listboxId = useId()

  const currentMeta = useMemo(() => getLocaleMeta(locale), [locale])

  // Guard: ensure array
  const locales = availableLocales ?? []

  // ── Close on outside click ────────────────────────────────
  useClickOutside(containerRef, () => setIsOpen(false), isOpen)

  // ── Initial focus when opened ─────────────────────────────
  useEffect(() => {
    if (!isOpen) {
      setActiveIndex(-1)
      return
    }
    // Focus the currently active locale when dropdown opens
    const activeIdx = locales.indexOf(locale)
    setActiveIndex(activeIdx >= 0 ? activeIdx : 0)
  }, [isOpen, locale, locales])

  // ── Scroll active item into view ──────────────────────────
  useEffect(() => {
    if (!isOpen || activeIndex < 0) return
    const node = itemRefs.current[activeIndex]
    if (node) {
      // scrollIntoView can scroll entire page — use nearest within container
      node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
  }, [isOpen, activeIndex])

  // ── Global keyboard handling ──────────────────────────────
  useEffect(() => {
    if (!isOpen) return

    const onKeyDown = (e: KeyboardEvent) => {
      switch (e.key) {
        case 'Escape': {
          e.preventDefault()
          setIsOpen(false)
          buttonRef.current?.focus()
          break
        }
        case 'Tab': {
          // Let Tab naturally move focus; close dropdown
          setIsOpen(false)
          break
        }
        case 'ArrowDown': {
          e.preventDefault()
          setActiveIndex((prev) => {
            if (locales.length === 0) return -1
            return prev < locales.length - 1 ? prev + 1 : 0 // wrap
          })
          break
        }
        case 'ArrowUp': {
          e.preventDefault()
          setActiveIndex((prev) => {
            if (locales.length === 0) return -1
            return prev > 0 ? prev - 1 : locales.length - 1 // wrap
          })
          break
        }
        case 'Home': {
          e.preventDefault()
          setActiveIndex(locales.length > 0 ? 0 : -1)
          break
        }
        case 'End': {
          e.preventDefault()
          setActiveIndex(locales.length > 0 ? locales.length - 1 : -1)
          break
        }
        case 'Enter':
        case ' ': {
          e.preventDefault()
          const selected = locales[activeIndex]
          if (selected && selected !== locale) {
            hapticLight()
            setLocale(selected)
          }
          setIsOpen(false)
          buttonRef.current?.focus()
          break
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, activeIndex, locales, locale, setLocale, hapticLight])

  // ── Handlers ──────────────────────────────────────────────
  const toggleDropdown = useCallback(() => {
    hapticLight()
    setIsOpen((prev) => !prev)
  }, [hapticLight])

  const selectLocale = useCallback(
    (loc: SupportedLocale) => {
      if (loc === locale) {
        setIsOpen(false)
        return
      }
      hapticLight()
      setLocale(loc)
      setIsOpen(false)
      buttonRef.current?.focus()
    },
    [locale, setLocale, hapticLight],
  )

  return (
    <div ref={containerRef} className="relative inline-block">
      {/* Trigger */}
      <button
        ref={buttonRef}
        id={buttonId}
        type="button"
        onClick={toggleDropdown}
        aria-label={`Language: ${currentMeta.label}. Change language`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listboxId : undefined}
        className={cn(
          'flex items-center gap-2 rounded-lg border px-3 py-2 font-mono text-xs transition-all',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50',
          isOpen
            ? 'border-cyan bg-cyan/5 text-cyan'
            : 'border-border text-ink-dim hover:border-cyan/50',
        )}
        style={{ borderColor: isOpen ? tokens.cyan : tokens.border }}
      >
        <span aria-hidden="true" className="text-sm">
          {currentMeta.flag}
        </span>
        <span className="font-bold uppercase tracking-wider">
          {locale.split('-')[0]}
        </span>
        <span aria-hidden="true" className="opacity-40">
          {isOpen ? '▲' : '▼'}
        </span>
      </button>

      {/* Dropdown */}
      <AnimatePresence>
        {isOpen && (
          <motion.ul
            id={listboxId}
            role="listbox"
            aria-label="Select language"
            aria-activedescendant={
              activeIndex >= 0 ? `${listboxId}-item-${activeIndex}` : undefined
            }
            initial={{ opacity: 0, y: 5, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 5, scale: 0.95 }}
            transition={{ duration: 0.12, ease: 'easeOut' }}
            className={cn(
              'absolute right-0 top-full z-[100] mt-2 min-w-[220px] overflow-hidden rounded-xl border shadow-2xl backdrop-blur-md',
              'border-border',
            )}
            style={{
              backgroundColor: `${tokens.panel}E6`,
              borderColor: tokens.border,
            }}
          >
            <div className="max-h-[280px] overflow-y-auto p-1.5">
              {locales.map((loc, idx) => {
                const meta = getLocaleMeta(loc)
                const isActive = loc === locale
                const isFocused = idx === activeIndex

                return (
                  <li key={loc} role="none">
                    <button
                      ref={(el) => {
                        itemRefs.current[idx] = el
                      }}
                      id={`${listboxId}-item-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isActive}
                      tabIndex={-1}
                      onClick={() => selectLocale(loc)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left font-mono text-xs transition-all',
                        isActive
                          ? 'font-bold'
                          : 'text-ink-dim hover:bg-white/5',
                        isFocused && !isActive && 'bg-white/10 text-ink',
                      )}
                      style={
                        isActive
                          ? {
                              backgroundColor: tokens.cyan,
                              color: tokens.bg,
                            }
                          : undefined
                      }
                    >
                      <span aria-hidden="true" className="text-base">
                        {meta.flag}
                      </span>
                      <span className="flex-1">{meta.label}</span>
                      {isActive && (
                        <>
                          <span className="text-[10px]" aria-hidden="true">
                            ✓
                          </span>
                          <span className="sr-only">(current)</span>
                        </>
                      )}
                    </button>
                  </li>
                )
              })}
            </div>
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  )
}
