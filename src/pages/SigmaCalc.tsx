// src/pages/SigmaCalc.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Sigma Calculator
 * Process capability analysis with live DPMO ↔ Sigma conversion.
 * ============================================================================
 */

import { useCallback, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import { useShallow } from 'zustand/react/shallow'

import { useAppStore } from '@/store/useAppStore'
import { useConfigStore, getSigmaColor, getPpkStatus } from '@/lib/config'
import {
  calcPpk,
  calcCp,
  dpmoToSigma,
  sigmaToDpmo,
  calcDpmo,
  calcYield,
} from '@/lib/sigma'
import { useCurrency, useHaptic } from '@/hooks'
import { useI18n } from '@/providers/I18nProvider'
import { feedback } from '@/lib/feedback'

import {
  KPICard,
  Section,
  Panel,
  SimpleLineChart,
  Gauge,
} from '@/components/charts'
import { Counter } from '@/components/ui/Counter'
import { Badge, type BadgeColor } from '@/components/ui/Badge'
import { Slider, NumberInput } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { tokens as T } from '@/lib/tokens'
import { downloadCSV, copyToClipboard, cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────

const SIGMA_REF = [
  { level: 1, dpmo: 691462, yield: 30.85 },
  { level: 2, dpmo: 308538, yield: 69.15 },
  { level: 3, dpmo: 66807, yield: 93.32 },
  { level: 4, dpmo: 6210, yield: 99.38 },
  { level: 5, dpmo: 233, yield: 99.977 },
  { level: 6, dpmo: 3.4, yield: 99.99966 },
] as const

type CalcMode = 'from-company' | 'manual-dpmo' | 'from-defects'

/** Map sigma result label → badge color. */
function labelToBadgeColor(label: string): BadgeColor {
  switch (label) {
    case 'WORLD CLASS':
      return 'green'
    case 'EXCELLENT':
    case 'CAPABLE':
      return 'cyan'
    case 'ACCEPTABLE':
    case 'MARGINAL':
      return 'yellow'
    case 'POOR':
      return 'orange'
    case 'CRITICAL':
    case 'INCAPABLE':
      return 'red'
    default:
      return 'cyan'
  }
}

/** Safe numeric coercion — NaN / Infinity → 0. */
function safeNum(v: unknown, fallback = 0): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

// ─────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────

export default function SigmaCalc() {
  const company = useAppStore(useShallow((s) => s.company))
  const config = useConfigStore((s) => s.config)
  const { format: formatCurrency } = useCurrency()
  const { formatNumber } = useI18n()
  const { light, success } = useHaptic()

  const [mode, setMode] = useState<CalcMode>('from-company')
  const [manualDpmo, setManualDpmo] = useState<number>(6210)
  const [defects, setDefects] = useState<number>(50)
  const [units, setUnits] = useState<number>(1000)
  const [opps, setOpps] = useState<number>(5)

  // ── Derived metrics ───────────────────────────────────────
  const derived = useMemo(() => {
    const {
      baselineMean,
      baselineStdDev,
      usl,
      lsl,
      laborRate,
      monthlyVolume,
    } = company

    const stdDev = Math.max(baselineStdDev, 0.0001) // avoid div/0
    const specRange = usl - lsl

    // DPMO derivation differs by mode
    let dpmo = 0
    if (mode === 'from-company') {
      // Heuristic: proportion of distribution outside spec × 1e6
      // This is an approximation; real DPMO would need integration.
      dpmo =
        specRange > 0 && stdDev > 0
          ? Math.round(
              Math.max(0, 1 - specRange / (6 * stdDev)) * 1_000_000,
            )
          : 0
    } else if (mode === 'manual-dpmo') {
      dpmo = Math.max(0, Math.min(1_000_000, safeNum(manualDpmo)))
    } else {
      dpmo = calcDpmo(safeNum(defects), safeNum(opps, 1), safeNum(units, 1))
    }

    const sigma = dpmoToSigma(dpmo)
    const yieldPct = calcYield(dpmo)
    const ppk = calcPpk(baselineMean, stdDev, usl, lsl)
    const cp = calcCp(stdDev, usl, lsl)
    const monthlyCopq = laborRate * monthlyVolume * (1 - yieldPct / 100)

    // What-if: target 4σ (or configured target)
    const targetSigma = 4
    const targetDpmo = sigmaToDpmo(targetSigma)
    const targetYield = calcYield(targetDpmo)
    const savedYield = Math.max(0, targetYield - yieldPct)
    const savedCopq = Math.max(
      0,
      laborRate * monthlyVolume * (savedYield / 100),
    )

    // Long-term sigma (1.5σ shift convention)
    const longTermSigma = Math.max(0, sigma - 1.5)

    // Bell curve for visualization
    const bellData = Array.from({ length: 40 }, (_, i) => {
      const x =
        specRange > 0
          ? lsl + specRange * (i / 39)
          : baselineMean - 3 * stdDev + 6 * stdDev * (i / 39)
      const z = (x - baselineMean) / stdDev
      const y = Math.exp(-0.5 * z * z) / (stdDev * Math.sqrt(2 * Math.PI))
      return {
        x: Number(x.toFixed(2)),
        normal: Number(y.toFixed(6)),
        spec: x >= lsl && x <= usl ? y : 0,
      }
    })

    return {
      dpmo,
      sigma,
      longTermSigma,
      yield: yieldPct,
      ppk,
      cp,
      monthlyCopq,
      savedCopq,
      bellData,
      targetYield,
      savedYield,
    }
  }, [company, mode, manualDpmo, defects, units, opps])

  const sigmaStatus = getSigmaColor(derived.sigma, config)
  const ppkStatus = getPpkStatus(derived.ppk, config)
  const animated = config.ui.animationsEnabled
  const motionProps = animated
    ? { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } }
    : {}

  // ── Handlers ──────────────────────────────────────────────
  const handleExport = useCallback(() => {
    light()
    const exportData = [
      {
        Company: company.name,
        Process: company.processName,
        Sigma: derived.sigma,
        Ppk: derived.ppk,
        Cp: derived.cp,
        DPMO: derived.dpmo,
        Yield: derived.yield,
        Monthly_COPQ: derived.monthlyCopq,
        Potential_Savings: derived.savedCopq,
      },
    ]
    const ok = downloadCSV(exportData, `sigma-results-${Date.now()}.csv`)
    if (ok) {
      success()
      feedback.notifySuccess('Data exported')
    } else {
      feedback.notifyError('Export failed')
    }
  }, [company, derived, success, light])

  const handleCopy = useCallback(async () => {
    light()
    const text = `Sigma: ${derived.sigma.toFixed(2)} | Ppk: ${derived.ppk.toFixed(3)} | DPMO: ${formatNumber(derived.dpmo, 0)}`
    const ok = await copyToClipboard(text)
    if (ok) {
      success()
      feedback.notifySuccess('Results copied')
    } else {
      feedback.notifyError('Copy failed')
    }
  }, [derived, formatNumber, success, light])

  return (
    <motion.div
      {...motionProps}
      transition={animated ? { duration: 0.3 } : { duration: 0 }}
      className="flex flex-col gap-6 p-4 md:p-6 lg:p-8"
    >
      <Section
        subtitle="Module 2 — Process Capability"
        title="Sigma Calculator"
        action={
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleCopy}>
              Copy
            </Button>
            <Button size="sm" variant="primary" onClick={handleExport}>
              CSV
            </Button>
          </div>
        }
      />

      {/* ── Mode selector ── */}
      <Panel>
        <div
          className="mb-6 flex flex-wrap gap-2 rounded-lg p-1.5"
          style={{
            backgroundColor: `${T.surface}80`,
            border: `1px solid ${T.border}`,
          }}
          role="tablist"
          aria-label="Calculation mode"
        >
          {(
            [
              ['from-company', 'Company Profile'],
              ['manual-dpmo', 'Manual DPMO'],
              ['from-defects', 'Defect Count'],
            ] as [CalcMode, string][]
          ).map(([m, label]) => {
            const active = mode === m
            return (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  light()
                  setMode(m)
                }}
                className={cn(
                  'flex-1 rounded-md px-3 py-2 font-mono text-xs font-bold uppercase tracking-wide transition-all',
                  active ? '' : 'hover:opacity-100',
                )}
                style={
                  active
                    ? { backgroundColor: T.cyan, color: T.bg }
                    : { color: T.textDim }
                }
              >
                {label}
              </button>
            )
          })}
        </div>

        {mode === 'manual-dpmo' && (
          <div className="max-w-xl space-y-6">
            <Slider
              label="DPMO Value"
              valueLabel={formatNumber(manualDpmo, 0)}
              min={1}
              max={1_000_000}
              step={10}
              value={manualDpmo}
              onChange={(e) =>
                setManualDpmo(safeNum((e.target as HTMLInputElement).value))
              }
            />
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {SIGMA_REF.map((ref) => {
                const s = getSigmaColor(ref.level, config)
                return (
                  <button
                    key={ref.level}
                    type="button"
                    onClick={() => {
                      light()
                      setManualDpmo(ref.dpmo)
                    }}
                    className="flex flex-col items-center justify-center rounded-lg border py-2 transition-colors hover:brightness-125"
                    style={{
                      backgroundColor: T.surface,
                      borderColor: `${s.color}4D`,
                    }}
                    aria-label={`Set DPMO to ${ref.level} sigma value`}
                  >
                    <span
                      className="font-mono text-sm font-black"
                      style={{ color: s.color }}
                    >
                      {ref.level}σ
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {mode === 'from-defects' && (
          <div className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-3">
            <NumberInput
              label="Defects"
              value={defects}
              min={0}
              onChange={(e) => setDefects(safeNum((e.target as HTMLInputElement).value))}
            />
            <NumberInput
              label="Units"
              value={units}
              min={1}
              onChange={(e) => setUnits(safeNum((e.target as HTMLInputElement).value, 1))}
            />
            <NumberInput
              label="Opps/Unit"
              value={opps}
              min={1}
              onChange={(e) => setOpps(safeNum((e.target as HTMLInputElement).value, 1))}
            />
          </div>
        )}

        {mode === 'from-company' && (
          <div
            className="flex items-center gap-3 rounded-lg border p-4"
            style={{
              borderColor: `${T.cyan}33`,
              backgroundColor: `${T.cyan}0D`,
            }}
          >
            <span className="text-xl" style={{ color: T.cyan }}>
              ℹ
            </span>
            <p className="text-xs" style={{ color: T.textDim }}>
              Using organizational baseline data (mean, std dev, USL, LSL) for
              calculation.
            </p>
          </div>
        )}
      </Panel>

      {/* ── KPI strip ── */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <KPICard
          label="Sigma"
          value={
            <Counter
              value={derived.sigma}
              decimals={2}
              color={sigmaStatus.color}
            />
          }
          color={sigmaStatus.color}
        />
        <KPICard
          label="Ppk"
          value={
            <Counter
              value={derived.ppk}
              decimals={3}
              color={ppkStatus.color}
            />
          }
          color={ppkStatus.color}
        />
        <KPICard
          label="Cp"
          value={
            <Counter value={derived.cp} decimals={3} color={T.cyan} />
          }
          color={T.cyan}
        />
        <KPICard
          label="DPMO"
          value={formatNumber(derived.dpmo, 0)}
          color={derived.dpmo < 6210 ? T.green : T.red}
        />
        <KPICard
          label="Yield"
          value={`${derived.yield.toFixed(2)}%`}
          color={derived.yield > 99 ? T.green : T.yellow}
        />
        <KPICard
          label="Z-Shift (LT)"
          value={
            <Counter
              value={derived.longTermSigma}
              decimals={2}
              color={T.orange}
            />
          }
          color={T.orange}
        />
      </div>

      {/* ── Charts ── */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Panel className="lg:col-span-7">
          <Section subtitle="Distribution" title="Process Capability" />
          <div className="mt-4 h-[260px]">
            <SimpleLineChart
              data={derived.bellData}
              xKey="x"
              lines={[
                { key: 'normal', color: T.cyan, label: 'Short-Term' },
                { key: 'spec', color: T.green, label: 'Within Spec' },
              ]}
              areas
              height={260}
              ariaLabel="Process capability distribution with specification limits"
            />
          </div>
        </Panel>

        <Panel className="flex flex-wrap items-center justify-around lg:col-span-5">
          <Gauge
            value={derived.sigma}
            max={6}
            color={sigmaStatus.color}
            size={110}
            label="Sigma"
          />
          <Gauge
            value={derived.ppk}
            max={2}
            color={ppkStatus.color}
            size={110}
            label="Ppk"
          />
        </Panel>
      </div>

      {/* ── Reference table + scenario ── */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <Section title="Sigma Reference" />
          <div
            className="overflow-x-auto rounded-lg border"
            style={{ borderColor: T.border }}
          >
            <table className="w-full text-left font-mono text-[10px]">
              <thead
                className="uppercase"
                style={{
                  backgroundColor: T.surface,
                  color: T.textDim,
                  borderBottom: `1px solid ${T.border}`,
                }}
              >
                <tr>
                  <th className="p-2">Sigma</th>
                  <th className="p-2">DPMO</th>
                  <th className="p-2">Yield</th>
                  <th className="p-2">Status</th>
                </tr>
              </thead>
              <tbody>
                {SIGMA_REF.map((ref) => {
                  const isCurrent = Math.abs(derived.sigma - ref.level) < 0.5
                  const status = getSigmaColor(ref.level, config)
                  const color = status.color
                  const badgeColor = labelToBadgeColor(status.label)
                  return (
                    <tr
                      key={ref.level}
                      className={cn(
                        'transition-colors',
                        isCurrent ? '' : 'hover:bg-white/5',
                      )}
                      style={
                        isCurrent
                          ? { backgroundColor: `${T.cyan}1A` }
                          : undefined
                      }
                    >
                      <td
                        className="p-2 font-bold"
                        style={{ color }}
                      >
                        {ref.level}σ{isCurrent && ' •'}
                      </td>
                      <td className="p-2" style={{ color: T.text }}>
                        {formatNumber(ref.dpmo, 0)}
                      </td>
                      <td className="p-2" style={{ color: T.text }}>
                        {ref.yield}%
                      </td>
                      <td className="p-2">
                        <Badge label={status.label} color={badgeColor} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel style={{ borderTop: `4px solid ${T.green}` }}>
          <div className="flex flex-col gap-3">
            <span
              className="font-mono text-[10px] font-bold uppercase"
              style={{ color: T.green }}
            >
              Scenario Analysis
            </span>
            <span className="text-lg font-bold" style={{ color: T.text }}>
              Target 4 Sigma Improvement
            </span>
            <div
              className="rounded-lg border p-3"
              style={{
                backgroundColor: T.surface,
                borderColor: T.border,
              }}
            >
              <span
                className="mb-1 block text-[8px] uppercase"
                style={{ color: T.textDim }}
              >
                Monthly Potential Savings
              </span>
              <span
                className="text-xl font-bold"
                style={{ color: T.green }}
              >
                {formatCurrency(derived.savedCopq)}
              </span>
            </div>
            <p
              className="text-[10px] leading-relaxed"
              style={{ color: T.textDim }}
            >
              Moving to 4σ (+{derived.savedYield.toFixed(2)}% yield) can save
              your department approximately{' '}
              <span className="font-bold" style={{ color: T.text }}>
                {formatCurrency(derived.savedCopq * 12)}
              </span>{' '}
              annually.
            </p>
          </div>
        </Panel>
      </div>
    </motion.div>
  )
}
