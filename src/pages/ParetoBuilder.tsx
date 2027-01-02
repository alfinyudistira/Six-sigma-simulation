// src/pages/ParetoBuilder.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Pareto Builder
 * Add/edit/delete cause categories, visualize Pareto distribution.
 * ============================================================================
 */

import { useCallback, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'

import { useAppDispatch, useAppSelector } from '@/store/store'
import {
  addParetoItem,
  deleteParetoItem,
  setPareto,
  paretoSelectors,
  type ParetoItem,
} from '@/store/moduleSlice'

import { useConfigStore } from '@/lib/config'
import { useI18n } from '@/providers/I18nProvider'
import { useModulePersist, useHaptic } from '@/hooks'
import { feedback } from '@/lib/feedback'

import { Section, Panel, KPICard, ParetoChart } from '@/components/charts'
import { Button } from '@/components/ui/Button'
import { Input, NumberInput } from '@/components/ui/Input'
import { ConfirmButton } from '@/components/ui/Confirm'
import { tokens } from '@/lib/tokens'
import { downloadCSV } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const COLOR_PALETTE = [
  tokens.red,
  tokens.orange,
  tokens.yellow,
  tokens.cyan,
  tokens.green,
  '#9B8EC4',
  '#7EB5A6',
  '#E07B54',
  '#4CC9F0',
  '#F72585',
] as const

const DEMO_ITEMS: ParetoItem[] = [
  { id: 'd1', category: 'Software Config', count: 153, color: tokens.red },
  { id: 'd2', category: 'Network Conn.', count: 120, color: tokens.orange },
  { id: 'd3', category: 'Hardware Failure', count: 98, color: tokens.yellow },
  { id: 'd4', category: 'Account Access', count: 76, color: tokens.cyan },
  { id: 'd5', category: 'Integration Error', count: 54, color: tokens.green },
]

/** Deterministic color picker from item id — avoids double-click color collisions. */
function pickColor(id: string): string {
  let hash = 0
  for (let i = 0; i < id.length; i++) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0
  }
  const idx = Math.abs(hash) % COLOR_PALETTE.length
  return COLOR_PALETTE[idx] ?? tokens.cyan
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `par_${crypto.randomUUID().slice(0, 8)}`
  }
  return `par_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

// ─────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────

export default function ParetoBuilder() {
  const dispatch = useAppDispatch()

  const userItems = useAppSelector(paretoSelectors.selectAll)
  const hydrated = useAppSelector((s) => s.modules.hydrated)

  const config = useConfigStore((s) => s.config)
  const { formatNumber } = useI18n()
  const { light, medium, success } = useHaptic()

  const [showDemo, setShowDemo] = useState(userItems.length === 0)
  const [newCategory, setNewCategory] = useState('')
  const [newCount, setNewCount] = useState<string>('')

  const categoryInputRef = useRef<HTMLInputElement>(null)

  const items = showDemo ? DEMO_ITEMS : userItems

  // ── Persist ARRAY (not entity state) — CRITICAL FIX ──────
  useModulePersist('pareto_items', userItems, {
    debounceMs: 800,
    enabled: hydrated,
  })

  // ── Derived chart data ────────────────────────────────────
  const { chartData, total } = useMemo(() => {
    if (items.length === 0) return { chartData: [], total: 0 }

    const sorted = [...items].sort((a, b) => b.count - a.count)
    const totalVal = sorted.reduce((s, i) => s + i.count, 0)

    let cum = 0
    const chart = sorted.map((item) => {
      cum += item.count
      const pct = totalVal > 0 ? (item.count / totalVal) * 100 : 0
      const cumPct = totalVal > 0 ? (cum / totalVal) * 100 : 0
      return {
        ...item,
        pct: Number(pct.toFixed(1)),
        cumPct: Number(cumPct.toFixed(1)),
      }
    })
    return { chartData: chart, total: totalVal }
  }, [items])

  const vitalFew = useMemo(
    () => chartData.filter((d) => d.cumPct <= config.pareto.cutoffPct),
    [chartData, config.pareto.cutoffPct],
  )

  const dominant = chartData[0]

  // ── Actions ───────────────────────────────────────────────
  const handleAdd = useCallback(() => {
    const trimmed = newCategory.trim()
    const count = Number(newCount)

    if (!trimmed) {
      feedback.notifyWarning('Category name is required')
      light()
      return
    }
    if (!Number.isFinite(count) || count <= 0) {
      feedback.notifyWarning('Count must be a valid positive number')
      light()
      return
    }

    medium()
    if (showDemo) {
      dispatch(setPareto([]))
      setShowDemo(false)
    }

    const id = generateId()
    dispatch(
      addParetoItem({
        id,
        category: trimmed,
        count,
        color: pickColor(id),
      }),
    )

    setNewCategory('')
    setNewCount('')
    success()
    feedback.notifySuccess(`Added: ${trimmed}`)
    // Return focus for rapid entry
    requestAnimationFrame(() => categoryInputRef.current?.focus())
  }, [newCategory, newCount, showDemo, dispatch, light, medium, success])

  const handleReset = useCallback(() => {
    medium()
    dispatch(setPareto([]))
    setShowDemo(true)
    feedback.notifyInfo('Restored demo dataset')
  }, [dispatch, medium])

  const handleDelete = useCallback(
    (id: string, category: string) => {
      medium()
      dispatch(deleteParetoItem(id))
      feedback.notifySuccess(`Deleted: ${category}`)
    },
    [dispatch, medium],
  )

  const handleExport = useCallback(() => {
    const ok = downloadCSV(
      chartData.map((d) => ({
        Category: d.category,
        Count: d.count,
        Percentage: `${d.pct}%`,
        Cumulative: `${d.cumPct}%`,
      })),
      'pareto-analysis.csv',
    )
    if (ok) {
      success()
      feedback.notifySuccess('Pareto exported to CSV')
    } else {
      feedback.notifyError('Export failed')
    }
  }, [chartData, success])

  const animated = config.ui.animationsEnabled
  const motionProps = animated
    ? { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } }
    : {}

  // ── Render ────────────────────────────────────────────────
  return (
    <motion.div
      {...motionProps}
      transition={animated ? { duration: 0.3 } : { duration: 0 }}
      className="flex flex-col gap-6 p-4 md:p-6 lg:p-8"
    >
      <Section
        subtitle="Module 7 — Root Cause Prioritization"
        title="Pareto Intelligence Builder"
        action={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleExport} icon="↓">
              CSV
            </Button>
            {!showDemo && (
              <ConfirmButton
                variant="danger"
                label="Reset"
                message="Clear all Pareto categories and show demo data?"
                confirmLabel="Reset"
                onConfirm={handleReset}
                size="sm"
              />
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <KPICard label="Categories" value={items.length} color={tokens.cyan} />
        <KPICard
          label="Total Occurrences"
          value={formatNumber(total, 0)}
          color={tokens.textMid}
        />
        <KPICard
          label="Vital Few"
          value={vitalFew.length}
          color={tokens.red}
          sub={`${config.pareto.cutoffPct}% cutoff rule`}
        />
        <KPICard
          label="Dominant Cause"
          value={dominant?.category ?? '—'}
          color={tokens.orange}
          sub={dominant ? `${dominant.pct}% of total` : ''}
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Chart */}
        <Panel className="flex flex-col justify-between lg:col-span-8">
          <Section subtitle="Visualization" title="Pareto Distribution" />
          {chartData.length > 0 ? (
            <div className="mt-4 flex-1">
              <ParetoChart
                data={chartData}
                cutoff={config.pareto.cutoffPct}
                height={320}
                ariaLabel="Pareto chart showing defect categories by frequency with cumulative percentage"
              />
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center py-16 text-center">
              <div
                className="mb-4 font-mono text-5xl opacity-20"
                style={{ color: tokens.cyan }}
                aria-hidden="true"
              >
                ▌
              </div>
              <div
                className="font-mono text-sm font-bold uppercase tracking-widest"
                style={{ color: tokens.text }}
              >
                No Data Available
              </div>
              <div
                className="mt-2 font-mono text-xs"
                style={{ color: tokens.textDim }}
              >
                Add categories below to generate insight
              </div>
            </div>
          )}
        </Panel>

        {/* Form + Vital Few */}
        <div className="flex flex-col gap-6 lg:col-span-4">
          {/* Add form */}
          <Panel>
            <Section subtitle="Data Entry" title="Add Cause Category" />
            <div className="mt-2 flex flex-col gap-4">
              <Input
                ref={categoryInputRef}
                label="Defect / Category Name"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="e.g., Software Bug"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleAdd()
                }}
              />
              <div className="flex items-end gap-3">
                <div className="flex-1">
                  <NumberInput
                    label="Frequency (Count)"
                    value={newCount}
                    onChange={(e) => setNewCount(e.target.value)}
                    placeholder="e.g., 42"
                    min={1}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleAdd()
                    }}
                  />
                </div>
                <Button
                  onClick={handleAdd}
                  variant="primary"
                  className="mb-[2px]"
                >
                  + Add
                </Button>
              </div>
            </div>
          </Panel>

          {/* Vital Few */}
          {vitalFew.length > 0 && (
            <Panel
              className="border-t-4"
              style={{ borderColor: tokens.red }}
            >
              <Section
                subtitle="80/20 Insight"
                title="Focus Here First"
                color={tokens.red}
              />
              <div className="mt-2 flex flex-col gap-2">
                {vitalFew.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 rounded-lg border bg-surface/50 p-2.5 transition-colors hover:bg-surface"
                    style={{ borderColor: `${item.color}33` }}
                  >
                    <div className="flex items-center gap-3 overflow-hidden">
                      <span
                        className="font-mono text-[10px] font-bold opacity-50"
                      >
                        #{idx + 1}
                      </span>
                      <span
                        className="truncate font-mono text-xs font-bold"
                        style={{ color: item.color }}
                      >
                        {item.category}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span
                        className="font-mono text-xs font-bold"
                        style={{ color: tokens.text }}
                      >
                        {formatNumber(item.count, 0)}{' '}
                        <span className="text-[10px] opacity-60">
                          ({item.cumPct}%)
                        </span>
                      </span>
                      <ConfirmButton
                        variant="danger"
                        label="✕"
                        size="xs"
                        message={`Delete "${item.category}"?`}
                        confirmLabel="Delete"
                        onConfirm={() => handleDelete(item.id, item.category)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </Panel>
          )}
        </div>
      </div>
    </motion.div>
  )
}
