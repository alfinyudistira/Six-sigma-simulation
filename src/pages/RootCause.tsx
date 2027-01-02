// src/pages/RootCause.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Root Cause Analyzer
 * Ishikawa fishbone + 5-Why drilldown. Cascade delete, effect persistence.
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'

import { useAppDispatch, useAppSelector } from '@/store/store'
import {
  addRootCauseNode,
  deleteRootCauseNode,
  toggleNodeVerified,
  rootCauseSelectors,
  type RootCauseNode,
} from '@/store/moduleSlice'

import { useModulePersist, useHaptic } from '@/hooks'
import { retrieve } from '@/lib/storage'
import { feedback } from '@/lib/feedback'
import { useI18n } from '@/providers/I18nProvider'
import { useConfigStore } from '@/lib/config'
import { Section, Panel, KPICard } from '@/components/charts'
import { Button } from '@/components/ui/Button'
import { Input, Select } from '@/components/ui/Input'
import { ConfirmButton } from '@/components/ui/Confirm'
import { tokens as T } from '@/lib/tokens'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const ISHIKAWA_CATEGORIES = [
  'Man',
  'Machine',
  'Method',
  'Material',
  'Measurement',
  'Environment',
] as const

type IshikawaCategory = (typeof ISHIKAWA_CATEGORIES)[number]

const CAT_COLORS: Record<IshikawaCategory, string> = {
  Man: T.cyan,
  Machine: T.yellow,
  Method: T.green,
  Material: T.orange,
  Measurement: '#9B8EC4',
  Environment: T.red,
}

const EFFECT_STORAGE_KEY = 'rootcause_effect'
const DEFAULT_EFFECT = 'Problem Statement / Effect'

// ─────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `rc_${crypto.randomUUID().slice(0, 8)}`
  }
  return `rc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

/** Return all descendant IDs of a node (excluding the node itself). */
function findDescendants(nodes: RootCauseNode[], rootId: string): string[] {
  const result: string[] = []
  const queue = [rootId]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const n of nodes) {
      if (n.parentId === current) {
        result.push(n.id)
        queue.push(n.id)
      }
    }
  }
  return result
}

// ─────────────────────────────────────────────────────────────
// NodeItem (recursive)
// ─────────────────────────────────────────────────────────────

interface NodeItemProps {
  node: RootCauseNode
  allNodes: RootCauseNode[]
  depth?: number
  onVerify: (id: string) => void
  onAddWhy: (id: string) => void
  onDelete: (id: string, text: string) => void
}

function NodeItem({
  node,
  allNodes,
  depth = 0,
  onVerify,
  onAddWhy,
  onDelete,
}: NodeItemProps) {
  const children = allNodes.filter((n) => n.parentId === node.id)
  const color = node.category
    ? CAT_COLORS[node.category as IshikawaCategory] ?? T.cyan
    : T.textMid

  return (
    <div
      style={{ marginLeft: depth > 0 ? 20 : 0 }}
      className={cn(depth > 0 && 'border-l pl-2')}
    >
      <div
        className="mb-1.5 flex items-center gap-2 rounded-lg border p-1.5 transition-all"
        style={{
          backgroundColor: node.verified ? `${T.green}1A` : 'transparent',
          borderColor: node.verified ? `${T.green}4D` : T.border,
        }}
      >
        <span
          className="shrink-0 font-mono text-[0.65rem] font-bold"
          style={{ color }}
        >
          {node.category ?? '↳'}
        </span>
        <span
          className="flex-1 font-sans text-xs"
          style={{ color: T.text }}
        >
          {node.text}
        </span>

        <div className="flex items-center gap-1 opacity-60 transition-opacity hover:opacity-100">
          <button
            type="button"
            onClick={() => onVerify(node.id)}
            aria-label={node.verified ? 'Unverify this cause' : 'Verify this cause'}
            className="rounded px-1.5 py-0.5 font-mono text-[0.55rem] uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50"
            style={{
              backgroundColor: node.verified ? T.green : 'transparent',
              borderColor: node.verified ? T.green : T.border,
              borderWidth: 1,
              color: node.verified ? T.bg : T.textDim,
            }}
          >
            {node.verified ? '✓ Verified' : 'Verify'}
          </button>
          <button
            type="button"
            onClick={() => onAddWhy(node.id)}
            aria-label={`Add sub-cause (5-Why) to "${node.text}"`}
            className="rounded border border-cyan/30 bg-transparent px-1.5 py-0.5 font-mono text-[0.55rem] font-bold uppercase transition-colors hover:bg-cyan/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50"
            style={{ color: T.cyan }}
          >
            + Why
          </button>
          <ConfirmButton
            variant="danger"
            label="✕"
            size="xs"
            message={`Delete "${node.text.slice(0, 40)}"? Children will also be deleted.`}
            confirmLabel="Delete"
            onConfirm={() => onDelete(node.id, node.text)}
          />
        </div>
      </div>

      {children.map((c) => (
        <NodeItem
          key={c.id}
          node={c}
          allNodes={allNodes}
          depth={depth + 1}
          onVerify={onVerify}
          onAddWhy={onAddWhy}
          onDelete={onDelete}
        />
      ))}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────

export default function RootCause() {
  const dispatch = useAppDispatch()
  const { light, medium } = useHaptic()

  const nodes = useAppSelector(rootCauseSelectors.selectAll)
  const hydrated = useAppSelector((s) => s.modules.hydrated)
  const config = useConfigStore((s) => s.config)

  // ── Persist ARRAY — CRITICAL FIX ──────────────────────────
  useModulePersist('rootcause_nodes', nodes, {
    debounceMs: 800,
    enabled: hydrated,
  })

  // ── State ─────────────────────────────────────────────────
  const [newText, setNewText] = useState('')
  const [newCat, setNewCat] = useState<IshikawaCategory>(ISHIKAWA_CATEGORIES[0])
  const [parent, setParent] = useState<string | null>(null)

  const [effect, setEffect] = useState(DEFAULT_EFFECT)
  const [effectLoaded, setEffectLoaded] = useState(false)
  const [editEffect, setEditEffect] = useState(false)
  const effectInputRef = useRef<HTMLInputElement>(null)
  const causeInputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLDivElement>(null)

  // ── Load effect from storage (persist separately) ─────────
  useEffect(() => {
    let cancelled = false
    void retrieve<{ text: string }>(EFFECT_STORAGE_KEY)
      .then((data) => {
        if (!cancelled && data && typeof data.text === 'string') {
          setEffect(data.text)
        }
      })
      .catch(() => {
        /* ignore */
      })
      .finally(() => {
        if (!cancelled) setEffectLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // ── Persist effect ────────────────────────────────────────
  useModulePersist(
    EFFECT_STORAGE_KEY,
    { text: effect },
    { debounceMs: 400, enabled: effectLoaded },
  )

  // ── Derived ───────────────────────────────────────────────
  const rootNodes = useMemo(
    () => nodes.filter((n) => n.parentId === null),
    [nodes],
  )
  const verifiedCount = useMemo(
    () => nodes.filter((n) => n.verified).length,
    [nodes],
  )

  // ── Handlers ──────────────────────────────────────────────
  const handleAdd = useCallback(() => {
    const text = newText.trim()
    if (!text) {
      feedback.notifyWarning('Cause description is required')
      light()
      return
    }

    medium()
    dispatch(
      addRootCauseNode({
        id: generateId(),
        text,
        parentId: parent,
        ...(parent === null ? { category: newCat } : {}),
        verified: false,
      }),
    )

    setNewText('')
    setParent(null)
    setNewCat(ISHIKAWA_CATEGORIES[0])
    feedback.notifySuccess('Cause added to diagram')
    // Return focus for rapid entry
    requestAnimationFrame(() => causeInputRef.current?.focus())
  }, [newText, parent, newCat, dispatch, light, medium])

  const handleVerify = useCallback(
    (id: string) => {
      light()
      const node = nodes.find((n) => n.id === id)
      dispatch(toggleNodeVerified(id))
      feedback.notifySuccess(
        node?.verified ? 'Unverified' : 'Marked as verified root cause',
      )
    },
    [dispatch, light, nodes],
  )

  // Cascade delete: parent + all descendants
  const handleDelete = useCallback(
    (id: string, text: string) => {
      medium()
      const descendants = findDescendants(nodes, id)
      const totalToDelete = descendants.length + 1

      dispatch(deleteRootCauseNode(id))
      // Delete descendants one by one (in reverse order not strictly needed)
      for (const descId of descendants) {
        dispatch(deleteRootCauseNode(descId))
      }

      feedback.notifySuccess(
        totalToDelete > 1
          ? `Deleted "${text.slice(0, 20)}" and ${descendants.length} sub-cause${descendants.length === 1 ? '' : 's'}`
          : `Deleted "${text.slice(0, 20)}"`,
      )
    },
    [dispatch, medium, nodes],
  )

  const handleAddWhy = useCallback(
    (id: string) => {
      light()
      setParent(id)
      // Scroll form into view
      requestAnimationFrame(() => {
        formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        causeInputRef.current?.focus()
      })
    },
    [light],
  )

  const handleCancelWhy = useCallback(() => {
    setParent(null)
  }, [])

  const handleEffectEdit = useCallback(() => {
    setEditEffect(true)
    requestAnimationFrame(() => effectInputRef.current?.focus())
  }, [])

  const handleEffectCommit = useCallback(() => {
    setEditEffect(false)
  }, [])

  const animated = config.ui.animationsEnabled
  const motionProps = animated
    ? { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } }
    : {}

  const parentNode = parent ? nodes.find((n) => n.id === parent) : null

  // ── Render ────────────────────────────────────────────────
  return (
    <motion.div
      {...motionProps}
      transition={animated ? { duration: 0.3 } : { duration: 0 }}
      className="flex flex-col gap-6 p-4 md:p-6 lg:p-8"
    >
      <Section
        subtitle="Module 8 — Problem Solving"
        title="Root Cause Analyzer (Fishbone)"
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <KPICard label="Total Causes" value={nodes.length} color={T.cyan} />
        <KPICard label="Root Nodes" value={rootNodes.length} color={T.yellow} />
        <KPICard
          label="Verified Roots"
          value={verifiedCount}
          color={T.green}
        />
        <KPICard
          label="Unverified"
          value={nodes.length - verifiedCount}
          color={T.red}
        />
      </div>

      {/* Effect / Problem Statement */}
      <Panel
        className="flex items-center gap-4 border-l-4"
        style={{ borderColor: T.red, backgroundColor: `${T.red}0A` }}
      >
        <span
          className="shrink-0 font-mono text-[0.75rem] font-bold uppercase"
          style={{ color: T.red }}
        >
          EFFECT:
        </span>
        {editEffect ? (
          <input
            ref={effectInputRef}
            value={effect}
            onChange={(e) => setEffect(e.target.value)}
            onBlur={handleEffectCommit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleEffectCommit()
              if (e.key === 'Escape') handleEffectCommit()
            }}
            aria-label="Problem statement"
            className="flex-1 rounded-md border bg-bg px-3 py-1.5 font-display text-sm font-bold text-ink focus:border-red focus:outline-none focus:ring-1 focus:ring-red/20"
            style={{ borderColor: T.border }}
          />
        ) : (
          <button
            type="button"
            onClick={handleEffectEdit}
            className="flex-1 cursor-pointer border-b border-dashed border-border/50 text-left font-display text-sm font-bold text-ink transition-colors hover:text-red"
          >
            {effect}
          </button>
        )}
      </Panel>

      {/* Ishikawa categories */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {ISHIKAWA_CATEGORIES.map((cat) => {
          const catNodes = rootNodes.filter((n) => n.category === cat)
          const catColor = CAT_COLORS[cat]

          return (
            <Panel
              key={cat}
              className="flex flex-col gap-3 p-4"
              style={{ borderColor: `${catColor}40`, borderTopWidth: '3px' }}
            >
              <div
                className="font-mono text-xs font-bold uppercase tracking-widest"
                style={{ color: catColor }}
              >
                {cat}
              </div>

              <div className="flex flex-col gap-1">
                {catNodes.map((n) => (
                  <NodeItem
                    key={n.id}
                    node={n}
                    allNodes={nodes}
                    onVerify={handleVerify}
                    onAddWhy={handleAddWhy}
                    onDelete={handleDelete}
                  />
                ))}
                {catNodes.length === 0 && (
                  <div
                    className="py-4 text-center font-mono text-[0.65rem] italic"
                    style={{ color: `${T.textDim}80` }}
                  >
                    No causes identified.
                  </div>
                )}
              </div>
            </Panel>
          )
        })}
      </div>

      {/* Add Cause Form */}
      <div ref={formRef}>
        <Panel>
          <Section
            subtitle={parent ? '5-Why Drilldown' : 'Fishbone Branch'}
            title={parent ? 'Add Sub-cause (Why)' : 'Add Root Cause'}
            color={parent ? T.cyan : T.text}
          />

          {parent && (
            <div
              className="mb-4 flex items-center justify-between rounded-lg border px-4 py-2"
              style={{
                backgroundColor: `${T.cyan}1A`,
                borderColor: `${T.cyan}40`,
              }}
            >
              <span
                className="truncate font-mono text-[0.65rem] font-bold"
                style={{ color: T.cyan }}
              >
                Adding child of: &quot;{parentNode?.text}&quot;
              </span>
              <button
                type="button"
                onClick={handleCancelWhy}
                className="shrink-0 font-mono text-[0.6rem] font-bold uppercase text-red hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50"
                style={{ color: T.red }}
              >
                ✕ Cancel 5-Why
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-end gap-4">
            {!parent && (
              <div className="w-full sm:w-48">
                <Select
                  label="Category (6M)"
                  value={newCat}
                  onChange={(e) =>
                    setNewCat(e.target.value as IshikawaCategory)
                  }
                  options={ISHIKAWA_CATEGORIES.map((c) => ({
                    value: c,
                    label: c,
                  }))}
                />
              </div>
            )}

            <div className="min-w-[240px] flex-1">
              <Input
                ref={causeInputRef}
                label="Cause Description"
                value={newText}
                onChange={(e) => setNewText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAdd()
                }}
                placeholder="Why did this happen?"
              />
            </div>

            <Button
              variant="primary"
              onClick={handleAdd}
              haptic="medium"
              className="w-full sm:w-auto"
            >
              {parent ? '+ Add Why' : '+ Add Cause'}
            </Button>
          </div>
        </Panel>
      </div>
    </motion.div>
  )
}
