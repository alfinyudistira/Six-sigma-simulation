// src/pages/UniversalCOPQ.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Universal COPQ
 * Enterprise quality cost ledger with taxonomy breakdown and ROI analysis.
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'

import { feedback } from '@/lib/feedback'
import { useHaptic, useCurrency } from '@/hooks'
import { useConfigStore } from '@/lib/config'
import { useI18n } from '@/providers/I18nProvider'
import { persist, retrieve } from '@/lib/storage'

import {
  Section,
  Panel,
  KPICard,
  SimpleBarChart,
} from '@/components/charts'
import { Button } from '@/components/ui/Button'
import { ConfirmButton } from '@/components/ui/Confirm'
import { HelpTooltip } from '@/components/ui/Tooltip'
import { tokens as T } from '@/lib/tokens'
import { downloadCSV, cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────

type COPQCategory = 'internal' | 'external' | 'appraisal' | 'prevention'

interface COPQLineItem {
  id: string
  label: string
  monthly: number | ''
  category: COPQCategory
}

interface CategoryMeta {
  label: string
  color: string
  type: 'CoPQ' | 'CoGQ'
}

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const CATEGORY_CONFIG: Record<COPQCategory, CategoryMeta> = {
  internal: { label: 'Internal Failure', color: T.orange, type: 'CoPQ' },
  external: { label: 'External Failure', color: T.red, type: 'CoPQ' },
  appraisal: { label: 'Appraisal (Insp.)', color: T.cyan, type: 'CoGQ' },
  prevention: { label: 'Prevention', color: T.violet, type: 'CoGQ' },
}

const CATEGORY_OPTIONS = Object.entries(CATEGORY_CONFIG).map(
  ([value, { label }]) => ({ value, label }),
)

const DEMO_LINES: COPQLineItem[] = [
  { id: '1', label: 'Rework labor', monthly: 4500, category: 'internal' },
  { id: '2', label: 'Scrap material waste', monthly: 2100, category: 'internal' },
  { id: '3', label: 'Customer warranty claims', monthly: 3800, category: 'external' },
  { id: '4', label: 'Lost sales (LTV)', monthly: 8500, category: 'external' },
  { id: '5', label: 'QA Inspection labor', monthly: 1200, category: 'appraisal' },
  { id: '6', label: 'Six Sigma Training', monthly: 800, category: 'prevention' },
]

const STORAGE_KEY = 'universal_copq_items' as const
const MAX_LINES = 100

// ─────────────────────────────────────────────────────────────
// Validation
// ─────────────────────────────────────────────────────────────

const VALID_CATEGORIES = new Set<COPQCategory>([
  'internal',
  'external',
  'appraisal',
  'prevention',
])

function isValidCategory(v: unknown): v is COPQCategory {
  return typeof v === 'string' && VALID_CATEGORIES.has(v as COPQCategory)
}

function sanitizeLineItem(raw: unknown): COPQLineItem | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string') return null
  if (!isValidCategory(r.category)) return null

  const label = typeof r.label === 'string' ? r.label : ''
  const monthly =
    r.monthly === '' || r.monthly === undefined || r.monthly === null
      ? ''
      : Number.isFinite(Number(r.monthly))
        ? Number(r.monthly)
        : ''

  return { id: r.id, label, monthly, category: r.category }
}

function sanitizeItems(raw: unknown): COPQLineItem[] {
  if (!Array.isArray(raw)) return DEMO_LINES
  const out: COPQLineItem[] = []
  for (const r of raw) {
    const item = sanitizeLineItem(r)
    if (item) out.push(item)
  }
  return out.length > 0 ? out : DEMO_LINES
}

// ─────────────────────────────────────────────────────────────
// Animation variants
// ─────────────────────────────────────────────────────────────

const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.04 } },
}

const itemVariants = {
  hidden: { opacity: 0, x: -12, scale: 0.98 },
  show: {
    opacity: 1,
    x: 0,
    scale: 1,
    transition: { type: 'spring', stiffness: 300, damping: 24 },
  },
  exit: { opacity: 0, x: 12, scale: 0.98 },
}

// ─────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────

export default function UniversalCOPQ() {
  const { format, symbol: currencySymbol } = useCurrency()
  const config = useConfigStore((s) => s.config)
  const { light, medium, success } = useHaptic()
  const { formatNumber } = useI18n()

  const [items, setItems] = useState<COPQLineItem[]>(DEMO_LINES)
  const [hydrated, setHydrated] = useState(false)
  const labelInputRefs = useRef<Map<string, HTMLInputElement>>(new Map())

  // ── Load from storage ─────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const stored = await retrieve<unknown>(STORAGE_KEY)
        if (cancelled) return
        if (stored) {
          setItems(sanitizeItems(stored))
        }
      } catch (err) {
        console.warn('[COPQ] failed to load persisted items', err)
      } finally {
        if (!cancelled) setHydrated(true)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  // ── Persist on changes ────────────────────────────────────
  useEffect(() => {
    if (!hydrated) return
    // Skip persisting DEMO_LINES on first hydrate (avoid overwrite)
    if (items === DEMO_LINES) return
    void persist(STORAGE_KEY, items).catch((err) => {
      console.warn('[COPQ] persist failed', err)
    })
  }, [items, hydrated])

  // ── Derived analytics ─────────────────────────────────────
  const analytics = useMemo(() => {
    const breakdown: Record<COPQCategory, number> = {
      internal: 0,
      external: 0,
      appraisal: 0,
      prevention: 0,
    }
    let totalFailure = 0
    let totalInvest = 0
    let biggestBleeder: COPQLineItem | null = null
    let biggestBleederValue = -1

    for (const item of items) {
      const val = typeof item.monthly === 'number' ? item.monthly : 0
      breakdown[item.category] += val

      if (CATEGORY_CONFIG[item.category].type === 'CoPQ') {
        totalFailure += val
        // Deterministic tie-break: strictly greater (first wins on tie)
        if (val > biggestBleederValue) {
          biggestBleeder = item
          biggestBleederValue = val
        }
      } else {
        totalInvest += val
      }
    }

    return {
      breakdown,
      totalFailure,
      totalInvest,
      grandTotal: totalFailure + totalInvest,
      biggestBleeder,
      biggestBleederValue: Math.max(0, biggestBleederValue),
    }
  }, [items])

  const chartData = useMemo(
    () =>
      (Object.keys(analytics.breakdown) as COPQCategory[]).map((cat) => ({
        category: CATEGORY_CONFIG[cat].label,
        cost: analytics.breakdown[cat],
      })),
    [analytics.breakdown],
  )

  // ── CRUD ──────────────────────────────────────────────────
  const addLine = useCallback(() => {
    if (items.length >= MAX_LINES) {
      feedback.notifyWarning(`Maximum ${MAX_LINES} line items reached`)
      return
    }
    medium()
    const id = `copq_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const newItem: COPQLineItem = {
      id,
      label: '',
      monthly: '',
      category: 'internal',
    }
    setItems((prev) => [newItem, ...prev])
    // Focus new input after paint
    requestAnimationFrame(() => {
      labelInputRefs.current.get(id)?.focus()
    })
  }, [items.length, medium])

  const updateLine = useCallback(
    (
      id: string,
      field: keyof COPQLineItem,
      value: string | number,
    ) => {
      setItems((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, [field]: value } : item,
        ),
      )
    },
    [],
  )

  const deleteLine = useCallback(
    (id: string) => {
      medium()
      setItems((prev) => prev.filter((item) => item.id !== id))
      feedback.notifySuccess('Line item removed')
    },
    [medium],
  )

  const handleReset = useCallback(() => {
    medium()
    setItems(DEMO_LINES)
    feedback.notifyInfo('Restored baseline simulation data')
  }, [medium])

  const handleExport = useCallback(() => {
    light()
    const exportData = items.map((item) => {
      const val = typeof item.monthly === 'number' ? item.monthly : 0
      return {
        Type: CATEGORY_CONFIG[item.category].type,
        Category: CATEGORY_CONFIG[item.category].label,
        'Cost Item': item.label || 'Unnamed',
        'Monthly Cost': val,
        Annualized: val * 12,
      }
    })
    if (downloadCSV(exportData, 'enterprise-copq-analysis.csv')) {
      success()
      feedback.notifySuccess('Financial dataset exported')
    } else {
      feedback.notifyError('Export failed')
    }
  }, [items, success, light])

  const animated = config.ui.animationsEnabled

  // ── Render ────────────────────────────────────────────────
  return (
    <motion.div
      {...(animated
        ? { initial: { opacity: 0, y: 15 }, animate: { opacity: 1, y: 0 } }
        : {})}
      transition={animated ? { duration: 0.4, ease: 'easeOut' } : { duration: 0 }}
      className="flex flex-col gap-6 overflow-x-hidden p-4 md:p-6 lg:p-8"
    >
      <Section
        subtitle="Module 10 — Financial Analysis"
        title="Universal COPQ & Quality ROI"
        action={
          <div className="flex items-center gap-3">
            <ConfirmButton
              variant="warning"
              label="Reset Data"
              message="Restore baseline demo data? Current ledger will be replaced."
              confirmLabel="Reset"
              onConfirm={handleReset}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={handleExport}
              className="border-cyan/50 text-cyan"
            >
              ↓ CSV Export
            </Button>
            <Button
              size="md"
              variant="primary"
              onClick={addLine}
              disabled={items.length >= MAX_LINES}
              className="font-bold tracking-wider shadow-[0_0_15px_rgba(0,212,255,0.3)]"
            >
              + Add Line Item
            </Button>
          </div>
        }
      />

      {/* ── KPI strip ── */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-5">
        <KPICard
          label="Total Failure Cost (CoPQ)"
          value={format(analytics.totalFailure)}
          color={T.red}
          sub={`Annualized ${format(analytics.totalFailure * 12)}`}
        />
        <KPICard
          label="Total Investment (CoGQ)"
          value={format(analytics.totalInvest)}
          color={T.cyan}
          sub="Prevention & Appraisal"
        />
        <KPICard
          label="Quality Cost Ratio"
          value={`${
            analytics.totalInvest > 0
              ? (analytics.totalFailure / analytics.totalInvest).toFixed(1)
              : '0'
          }x`}
          color={T.yellow}
          sub="Target: < 3.0x"
        />

        {/* Biggest Bleeder */}
        <div
          className="relative col-span-2 flex flex-col justify-center overflow-hidden rounded-lg border p-4 shadow-sm"
          style={{
            borderColor: `${T.red}40`,
            backgroundColor: `${T.red}05`,
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 h-24 w-24 rounded-full opacity-10 blur-3xl"
            style={{ backgroundColor: T.red }}
          />
          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div
                className="mb-1 flex items-center gap-2 font-mono text-[0.65rem] font-bold uppercase tracking-widest"
                style={{ color: T.textDim }}
              >
                <span
                  className="h-2 w-2 animate-pulse rounded-full"
                  style={{ backgroundColor: T.red }}
                />
                Biggest Financial Bleeder
              </div>
              <div
                className="truncate font-display font-bold"
                style={{ color: T.text }}
              >
                {analytics.biggestBleeder?.label || 'No Active Failures'}
              </div>
            </div>
            <div className="shrink-0 text-right">
              <div
                className="font-mono text-lg font-bold"
                style={{ color: T.red }}
              >
                {format(analytics.biggestBleederValue)}
              </div>
              <div
                className="font-mono text-[0.6rem] uppercase"
                style={{ color: T.textDim }}
              >
                / month
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Chart */}
        <Panel className="flex flex-col border lg:col-span-4" >
          <Section
            subtitle="Cost Distribution"
            title="CoPQ vs CoGQ"
            color={T.cyan}
            action={
              <HelpTooltip
                title="TQC Taxonomy"
                description="Failure (CoPQ) destroys value. Appraisal/Prevention (CoGQ) protects value. Goal: shift spending from Failure to Prevention."
              />
            }
          />
          <div className="mt-6 min-h-[300px] flex-1">
            <SimpleBarChart
              data={chartData}
              xKey="category"
              bars={[{ key: 'cost', color: T.cyan, label: 'Cost/Mo' }]}
              height={280}
              valueFormatter={(v) => format(v)}
              ariaLabel="Monthly quality cost by taxonomy category"
            />
          </div>
        </Panel>

        {/* Line items editor */}
        <Panel className="flex flex-col lg:col-span-8">
          <Section subtitle="Ledger" title="Financial Line Items" />

          <div className="mt-4 flex max-h-[500px] flex-col gap-2 overflow-y-auto pr-2">
            {/* Column headers */}
            <div
              className="hidden items-center gap-3 border-b px-3 pb-2 font-mono text-[0.65rem] font-bold uppercase tracking-widest sm:flex"
              style={{ color: T.textDim, borderColor: `${T.border}80` }}
            >
              <div className="flex-1 pl-1">Cost Description</div>
              <div className="w-[140px]">Monthly Amount</div>
              <div className="w-[180px]">Taxonomy Category</div>
              <div className="w-[40px]" />
            </div>

            {animated ? (
              <motion.div
                variants={containerVariants}
                initial="hidden"
                animate="show"
              >
                <AnimatePresence>
                  {items.map((item) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      isBleeder={item.id === analytics.biggestBleeder?.id}
                      animated={animated}
                      currencySymbol={currencySymbol}
                      onUpdate={updateLine}
                      onDelete={deleteLine}
                      registerInputRef={(el) => {
                        if (el) labelInputRefs.current.set(item.id, el)
                        else labelInputRefs.current.delete(item.id)
                      }}
                      onHaptic={light}
                    />
                  ))}
                </AnimatePresence>
              </motion.div>
            ) : (
              items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  isBleeder={item.id === analytics.biggestBleeder?.id}
                  animated={false}
                  currencySymbol={currencySymbol}
                  onUpdate={updateLine}
                  onDelete={deleteLine}
                  registerInputRef={(el) => {
                    if (el) labelInputRefs.current.set(item.id, el)
                    else labelInputRefs.current.delete(item.id)
                  }}
                  onHaptic={light}
                />
              ))
            )}

            {items.length === 0 && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed py-16 text-center"
                style={{ borderColor: `${T.border}80` }}
              >
                <div
                  className="mb-3 font-mono text-4xl opacity-20"
                  aria-hidden="true"
                >
                  ∅
                </div>
                <div
                  className="font-mono text-sm font-bold uppercase tracking-[0.2em]"
                  style={{ color: T.textDim }}
                >
                  Zero Financial Data
                </div>
                <div
                  className="mt-2 max-w-xs text-xs"
                  style={{ color: `${T.textDim}80` }}
                >
                  The ledger is empty. Click &quot;+ Add Line Item&quot; to
                  start tracking quality costs.
                </div>
              </motion.div>
            )}
          </div>

          {/* Total footer */}
          {items.length > 0 && (
            <div
              className="mt-4 flex items-center justify-between border-t pt-4 font-mono text-xs"
              style={{ borderColor: `${T.border}80`, color: T.textDim }}
            >
              <span className="font-bold uppercase tracking-widest">
                {items.length} line item{items.length === 1 ? '' : 's'}
              </span>
              <span
                className="font-mono text-sm font-bold"
                style={{ color: T.text }}
              >
                {formatNumber(analytics.grandTotal, 0)} / mo
              </span>
            </div>
          )}
        </Panel>
      </div>
    </motion.div>
  )
}

// ─────────────────────────────────────────────────────────────
// ItemRow — extracted for clarity + stable memoization
// ─────────────────────────────────────────────────────────────

interface ItemRowProps {
  item: COPQLineItem
  isBleeder: boolean
  animated: boolean
  currencySymbol: string
  onUpdate: (
    id: string,
    field: keyof COPQLineItem,
    value: string | number,
  ) => void
  onDelete: (id: string) => void
  registerInputRef: (el: HTMLInputElement | null) => void
  onHaptic: () => void
}

function ItemRow({
  item,
  isBleeder,
  animated,
  currencySymbol,
  onUpdate,
  onDelete,
  registerInputRef,
  onHaptic,
}: ItemRowProps) {
  const catConfig = CATEGORY_CONFIG[item.category]
  const rowClass = cn(
    'group mb-2 flex flex-col items-start gap-3 rounded-lg border p-2.5 transition-all sm:flex-row sm:items-center',
    isBleeder
      ? 'bg-surface shadow-[0_0_10px_rgba(255,59,92,0.15)]'
      : 'bg-bg hover:bg-surface/50',
  )
  const rowStyle = {
    borderColor: isBleeder ? T.red : `${catConfig.color}40`,
    borderLeftWidth: isBleeder ? '4px' : '1px',
  }

  const content = (
    <>
      <div className="w-full flex-1 sm:w-auto">
        <input
          ref={registerInputRef}
          type="text"
          value={item.label}
          onChange={(e) => onUpdate(item.id, 'label', e.target.value)}
          placeholder="E.g., Production Rework Labor"
          aria-label="Cost item description"
          className="w-full rounded border-none bg-transparent px-1 py-1 text-sm font-medium focus:ring-0"
          style={{ color: T.text }}
        />
      </div>

      <div className="relative w-full sm:w-[140px]">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm opacity-50"
          style={{ color: T.textDim }}
        >
          {currencySymbol}
        </span>
        <input
          type="number"
          inputMode="decimal"
          value={item.monthly}
          onChange={(e) => {
            onHaptic()
            const raw = e.target.value
            onUpdate(item.id, 'monthly', raw === '' ? '' : Number(raw))
          }}
          aria-label="Monthly amount"
          className={cn(
            'w-full rounded-md border px-3 py-1.5 pl-9 font-mono text-sm transition-colors focus:ring-1 focus:outline-none',
            isBleeder
              ? 'border-red/50 text-red focus:border-red'
              : 'border-border text-ink focus:border-cyan',
          )}
          style={{
            borderColor: isBleeder ? T.red : T.border,
            color: isBleeder ? T.red : T.text,
            backgroundColor: T.panel,
          }}
          placeholder="0"
        />
      </div>

      <div className="flex w-full items-center gap-3 sm:w-[180px]">
        <select
          value={item.category}
          onChange={(e) => {
            onHaptic()
            onUpdate(item.id, 'category', e.target.value as COPQCategory)
          }}
          aria-label="Cost category"
          className="flex-1 appearance-none rounded-md border p-2 font-mono text-[0.7rem] font-bold uppercase tracking-wider focus:outline-none focus:ring-1"
          style={{
            color: catConfig.color,
            backgroundColor: T.panel,
            borderColor: T.border,
          }}
        >
          {CATEGORY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => onDelete(item.id)}
          aria-label={`Delete ${item.label || 'line item'}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-transparent text-ink-dim transition-all hover:border-red/20 hover:bg-red/10 hover:text-red"
        >
          <span aria-hidden="true">✕</span>
        </button>
      </div>
    </>
  )

  if (!animated) {
    return (
      <div className={rowClass} style={rowStyle}>
        {content}
      </div>
    )
  }

  return (
    <motion.div
      layout
      variants={itemVariants}
      exit="exit"
      className={rowClass}
      style={rowStyle}
    >
      {content}
    </motion.div>
  )
}
