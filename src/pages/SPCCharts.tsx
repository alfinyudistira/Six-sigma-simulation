// src/pages/SPCCharts.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — SPC Charts
 * I-MR control charts with WECO rule detection, live limits, and data entry.
 * ============================================================================
 */

import React, { useCallback, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import {
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from 'recharts'

import { useAppStore } from '@/store/useAppStore'
import { useAppDispatch, useAppSelector } from '@/store/store'
import {
  addSPCPoint,
  deleteSPCPoint,
  setSPC,
  spcSelectors,
  type SPCPoint,
} from '@/store/moduleSlice'

import { useConfigStore } from '@/lib/config'
import { calcControlLimits, detectWECO } from '@/lib/sigma'
import { feedback } from '@/lib/feedback'
import { useHaptic, useModulePersist } from '@/hooks'
import { useI18n } from '@/providers/I18nProvider'

import { Section, Panel, KPICard } from '@/components/charts'
import { Button } from '@/components/ui/Button'
import { Input, NumberInput } from '@/components/ui/Input'
import { Badge } from '@/components/ui/Badge'
import { ConfirmButton } from '@/components/ui/Confirm'
import { tokens as T } from '@/lib/tokens'
import { downloadCSV } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const DEMO_POINTS: SPCPoint[] = Array.from({ length: 20 }, (_, i) => ({
  id: `demo_${i}`,
  label: `W${i + 1}`,
  // Deterministic sine wave with spike at index 12 → out-of-control demo
  value: 48 + Math.sin(i * 0.7) * 8 + (i === 12 ? 22 : 0),
  timestamp: new Date(Date.now() - (19 - i) * 7 * 86400000).toISOString(),
}))

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `spc_${crypto.randomUUID().slice(0, 8)}`
  }
  return `spc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
}

// ─────────────────────────────────────────────────────────────
// Chart config (static, exported for reuse)
// ─────────────────────────────────────────────────────────────

const chartTooltipStyle = {
  contentStyle: {
    background: T.panel,
    border: `1px solid ${T.border}`,
    borderRadius: '8px',
    fontFamily: T.font.mono,
    fontSize: '11px',
    color: T.text,
    boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
  },
  labelStyle: {
    color: T.cyan,
    fontSize: '10px',
    fontWeight: 'bold',
    marginBottom: '4px',
  },
  itemStyle: { color: T.text, fontSize: '11px', fontWeight: 'bold' },
}

// ─────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────

export default function SPCCharts() {
  const dispatch = useAppDispatch()
  const { formatNumber } = useI18n()
  const { light, medium, success } = useHaptic()

  const companyProcessName = useAppStore((s) => s.company.processName)
  const userPoints = useAppSelector(spcSelectors.selectAll)
  const hydrated = useAppSelector((s) => s.modules.hydrated)
  const config = useConfigStore((s) => s.config)

  const [showDemo, setShowDemo] = useState(userPoints.length === 0)
  const [form, setForm] = useState<{
    label: string
    value: string
    note: string
  }>({ label: '', value: '', note: '' })

  const labelInputRef = useRef<HTMLInputElement>(null)

  const points = showDemo ? DEMO_POINTS : userPoints

  // ── Persist ARRAY — CRITICAL FIX ──────────────────────────
  useModulePersist('spc_points', userPoints, {
    debounceMs: 800,
    enabled: hydrated,
  })

  // ── Derived analytics ─────────────────────────────────────
  const { limits, violations, chartData, mrData, stabilityScore } =
    useMemo(() => {
      const vals = points.map((p) => p.value)
      const defaultLimits = {
        mean: 0,
        ucl: 0,
        lcl: 0,
        mrMean: 0,
        mrUcl: 0,
        sigma: 0,
      }

      if (vals.length < 2) {
        return {
          limits: defaultLimits,
          violations: [],
          chartData: [],
          mrData: [],
          stabilityScore: 100,
        }
      }

      const lim = calcControlLimits(vals)
      const sigmaS = Math.abs(lim.ucl - lim.mean) / 3

      // Filter WECO violations by enabled rules — FIX for rules 3 & 4
      const rawViolations = detectWECO(vals, lim.mean, sigmaS)
      const ruleEnabled: Record<string, boolean> = {
        '1': config.weco.rule1,
        '2': config.weco.rule2,
        '3': config.weco.rule3,
        '4': config.weco.rule4,
      }
      const weco = rawViolations.filter((v) => ruleEnabled[v.rule] ?? false)

      const violationSet = new Set(weco.map((v) => v.index))

      const chart = points.map((p, idx) => ({
        name: p.label,
        value: p.value,
        ucl: lim.ucl,
        cl: lim.mean,
        lcl: lim.lcl,
        isViolation: violationSet.has(idx),
      }))

      const mr = points.slice(1).map((p, idx) => ({
        name: p.label,
        mr: Math.abs(p.value - points[idx]!.value),
        mrUcl: lim.mrUcl,
        mrMean: lim.mrMean,
      }))

      const stablePoints = points.length - violationSet.size
      const score = Math.round((stablePoints / points.length) * 100)

      return {
        limits: lim,
        violations: weco,
        chartData: chart,
        mrData: mr,
        stabilityScore: score,
      }
    }, [points, config.weco])

  const outOfControl = violations.length > 0
  const animated = config.ui.animationsEnabled
  const motionProps = animated
    ? { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } }
    : {}

  // ── Actions ───────────────────────────────────────────────
  const handleAddPoint = useCallback(() => {
    const label = form.label.trim()
    const val = Number(form.value)

    if (!label || form.value === '' || !Number.isFinite(val)) {
      feedback.notifyWarning('Label and a valid numeric value are required')
      light()
      return
    }

    medium()
    if (showDemo) setShowDemo(false)

    const newNote = form.note.trim()
    dispatch(
      addSPCPoint({
        id: generateId(),
        label,
        value: val,
        timestamp: new Date().toISOString(),
        ...(newNote ? { note: newNote } : {}),
      }),
    )

    setForm({ label: '', value: '', note: '' })
    success()
    feedback.notifySuccess(`Added: ${label} (${val})`)
    requestAnimationFrame(() => labelInputRef.current?.focus())
  }, [form, dispatch, showDemo, light, medium, success])

  const handleResetDemo = useCallback(() => {
    medium()
    dispatch(setSPC([]))
    setShowDemo(true)
    feedback.notifyInfo('Reset to demo dataset')
  }, [dispatch, medium])

  const handleDelete = useCallback(
    (id: string) => {
      medium()
      dispatch(deleteSPCPoint(id))
      feedback.notifySuccess('Point removed')
    },
    [dispatch, medium],
  )

  const handleExport = useCallback(() => {
    light()
    const exportData = points.map((p) => ({
      Label: p.label,
      Value: p.value,
      Timestamp: p.timestamp,
      Note: p.note ?? '',
    }))
    const ok = downloadCSV(exportData, 'spc-data.csv')
    if (ok) {
      success()
      feedback.notifySuccess('Data exported')
    } else {
      feedback.notifyError('Export failed')
    }
  }, [points, light, success])

  // ── Render ────────────────────────────────────────────────
  return (
    <motion.div
      {...motionProps}
      transition={animated ? { duration: 0.3 } : { duration: 0 }}
      className="flex flex-col gap-6 p-4 md:p-6 lg:p-8"
    >
      <Section
        subtitle="Module 6 — Statistical Control"
        title={`I-MR Chart — ${companyProcessName || 'Process Control'}`}
        action={
          <div className="flex items-center gap-3">
            {showDemo && <Badge label="DEMO" color="yellow" size="sm" glow />}
            <Button size="sm" variant="outline" onClick={handleExport}>
              CSV
            </Button>
            {!showDemo && (
              <ConfirmButton
                variant="danger"
                label="Reset"
                message="Clear all SPC points and restore demo dataset?"
                confirmLabel="Reset"
                onConfirm={handleResetDemo}
                size="sm"
              />
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        <KPICard label="Points" value={points.length} color={T.cyan} />
        <KPICard
          label="Mean"
          value={formatNumber(limits.mean, 2)}
          color={T.green}
        />
        <KPICard
          label="UCL"
          value={formatNumber(limits.ucl, 2)}
          color={T.red}
        />
        <KPICard
          label="Stability"
          value={`${stabilityScore}%`}
          color={stabilityScore > 90 ? T.green : T.red}
        />
        <KPICard
          label="Status"
          value={outOfControl ? 'Unstable' : 'Stable'}
          color={outOfControl ? T.red : T.green}
        />
      </div>

      {/* I-Chart */}
      <Panel>
        <Section subtitle="I-Chart" title="Individual Values" color={T.cyan} />
        <div className="mt-4 h-[300px] w-full">
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={chartData}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={T.border}
                  vertical={false}
                />
                <XAxis
                  dataKey="name"
                  tick={{
                    fill: T.textDim,
                    fontSize: 10,
                    fontFamily: T.font.mono,
                  }}
                />
                <YAxis
                  tick={{
                    fill: T.textDim,
                    fontSize: 10,
                    fontFamily: T.font.mono,
                  }}
                />
                <Tooltip {...chartTooltipStyle} />

                <ReferenceLine
                  y={limits.ucl}
                  stroke={T.red}
                  strokeDasharray="4 4"
                />
                <ReferenceLine y={limits.mean} stroke={T.green} />
                <ReferenceLine
                  y={limits.lcl}
                  stroke={T.red}
                  strokeDasharray="4 4"
                />

                <Line
                  type="monotone"
                  dataKey="value"
                  stroke={T.cyan}
                  strokeWidth={2}
                  isAnimationActive={animated}
                  dot={(props: {
                    cx?: number
                    cy?: number
                    payload?: { isViolation?: boolean }
                  }) => {
                    const { cx, cy, payload } = props
                    if (typeof cx !== 'number' || typeof cy !== 'number') {
                      return <g />
                    }
                    const violation = payload?.isViolation
                    return (
                      <circle
                        key={`${cx}-${cy}`}
                        cx={cx}
                        cy={cy}
                        r={violation ? 5 : 3}
                        fill={violation ? T.red : T.bg}
                        stroke={violation ? T.red : T.cyan}
                        strokeWidth={2}
                      />
                    )
                  }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          ) : (
            <div
              className="flex h-full items-center justify-center font-mono text-xs"
              style={{ color: T.textDim }}
            >
              Add at least 2 points to compute control limits
            </div>
          )}
        </div>
      </Panel>

      {/* MR-Chart */}
      {mrData.length > 0 && (
        <Panel>
          <Section subtitle="MR-Chart" title="Moving Range" color={T.orange} />
          <div className="mt-4 h-[180px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={mrData}
                margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={T.border}
                  vertical={false}
                />
                <XAxis
                  dataKey="name"
                  tick={{
                    fill: T.textDim,
                    fontSize: 10,
                    fontFamily: T.font.mono,
                  }}
                />
                <YAxis
                  tick={{
                    fill: T.textDim,
                    fontSize: 10,
                    fontFamily: T.font.mono,
                  }}
                />
                <Tooltip {...chartTooltipStyle} />
                <ReferenceLine
                  y={limits.mrUcl}
                  stroke={T.red}
                  strokeDasharray="4 4"
                />
                <Line
                  type="stepAfter"
                  dataKey="mr"
                  stroke={T.orange}
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={animated}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      )}

      {/* Violations + Form */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {violations.length > 0 && (
          <Panel className="border-red/40 bg-red/5 lg:col-span-4">
            <Section title="Violations" color={T.red} />
            <div className="mt-2 flex flex-col gap-2">
              {violations.map((v, idx) => (
                <div
                  key={`${v.rule}-${v.index}-${idx}`}
                  className="rounded border border-red/20 bg-bg p-2 font-mono text-[10px]"
                >
                  <span className="font-bold" style={{ color: T.red }}>
                    RULE {v.rule}:
                  </span>{' '}
                  <span style={{ color: T.textDim }}>{v.description}</span>{' '}
                  <span style={{ color: T.text }}>(Point {v.index + 1})</span>
                </div>
              ))}
            </div>
          </Panel>
        )}

        <Panel
          className={
            violations.length > 0 ? 'lg:col-span-8' : 'lg:col-span-12'
          }
        >
          <Section title="Add Measurement" />
          <div className="mt-2 flex flex-wrap items-end gap-4">
            <div className="min-w-[120px] flex-1">
              <Input
                ref={labelInputRef}
                label="Label"
                value={form.label}
                onChange={(e) =>
                  setForm({ ...form, label: e.target.value })
                }
                placeholder="e.g., W1"
              />
            </div>
            <div className="w-32">
              <NumberInput
                label="Value"
                value={form.value}
                onChange={(e) =>
                  setForm({ ...form, value: e.target.value })
                }
                placeholder="0.00"
              />
            </div>
            <div className="flex-1">
              <Input
                label="Note"
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
                placeholder="Optional"
              />
            </div>
            <Button onClick={handleAddPoint} variant="primary">
              + Add
            </Button>
          </div>

          {points.length > 0 && (
            <div
              className="mt-6 overflow-x-auto rounded-lg border"
              style={{ borderColor: T.border }}
            >
              <table className="w-full text-left font-mono text-[10px]">
                <thead
                  className="uppercase"
                  style={{
                    backgroundColor: T.surface,
                    borderBottom: `1px solid ${T.border}`,
                    color: T.textDim,
                  }}
                >
                  <tr>
                    <th className="p-2">#</th>
                    <th className="p-2">Label</th>
                    <th className="p-2">Value</th>
                    <th className="p-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {points.map((p, i) => (
                    <tr
                      key={p.id}
                      className="hover:bg-white/5"
                      style={{
                        borderBottom: `1px solid ${T.border}80`,
                      }}
                    >
                      <td className="p-2" style={{ color: T.textDim }}>
                        {i + 1}
                      </td>
                      <td
                        className="p-2 font-bold"
                        style={{ color: T.text }}
                      >
                        {p.label}
                      </td>
                      <td className="p-2" style={{ color: T.cyan }}>
                        {p.value}
                      </td>
                      <td className="p-2 text-right">
                        <ConfirmButton
                          label="✕"
                          variant="danger"
                          size="xs"
                          message={`Delete point "${p.label}"?`}
                          confirmLabel="Delete"
                          onConfirm={() => handleDelete(p.id)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </motion.div>
  )
}
