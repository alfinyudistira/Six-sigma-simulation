import { SystemDiagnostics } from '@/components/settings/SystemDiagnostics'
// src/pages/Settings.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — Settings
 * Threshold configuration + feature toggles + data management.
 * ============================================================================
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'

import { useConfigStore, DEFAULT_CONFIG } from '@/lib/config'
import { feedback } from '@/lib/feedback'
import { useHaptic } from '@/hooks'
import { useI18n } from '@/providers/I18nProvider'
import { clearAll } from '@/lib/storage'
import { dataEngine } from '@/lib/dataEngine'
import { cn } from '@/lib/utils'

import { Section, Panel } from '@/components/charts'
import { Button } from '@/components/ui/Button'
import { ConfirmButton } from '@/components/ui/Confirm'
import { LocaleSwitcher } from '@/components/ui/LocaleSwitcher'
import { Badge } from '@/components/ui/Badge'
import { NumberInput } from '@/components/ui/Input'
import { tokens as T } from '@/lib/tokens'

// ─────────────────────────────────────────────────────────────
// Toggle — accessible switch
// ─────────────────────────────────────────────────────────────

interface ToggleProps {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  description?: string
  id?: string
}

function Toggle({ label, checked, onChange, description, id }: ToggleProps) {
  const { light } = useHaptic()

  const handleToggle = () => {
    light()
    onChange(!checked)
  }

  return (
    <div className="flex items-start gap-4 p-1">
      <button
        type="button"
        id={id}
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault()
            handleToggle()
          }
        }}
        className={cn(
          'relative mt-0.5 h-5 w-9 shrink-0 cursor-pointer rounded-full border transition-all duration-200',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50 focus-visible:ring-offset-2',
          checked ? 'bg-cyan' : 'bg-surface',
        )}
        style={{
          borderColor: checked ? T.cyan : T.border,
          backgroundColor: checked ? T.cyan : undefined,
        }}
      >
        <span
          aria-hidden="true"
          className={cn(
            'absolute top-[1px] h-4 w-4 rounded-full transition-all duration-200',
            checked ? 'left-[17px]' : 'left-[1px]',
          )}
          style={{
            backgroundColor: checked ? T.bg : T.textDim,
          }}
        />
      </button>
      <label htmlFor={id} className="flex cursor-pointer flex-col gap-0.5">
        <span
          className="font-mono text-xs font-bold uppercase tracking-wider"
          style={{ color: T.text }}
        >
          {label}
        </span>
        {description && (
          <span
            className="text-xs leading-relaxed opacity-80"
            style={{ color: T.textDim }}
          >
            {description}
          </span>
        )}
      </label>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Divider
// ─────────────────────────────────────────────────────────────

function Divider({ label }: { label: string }) {
  return (
    <div
      className="mb-4 mt-1 border-b pb-2 font-mono text-[0.6rem] font-bold uppercase tracking-[0.15em]"
      style={{ color: T.cyan, borderColor: T.border }}
    >
      {label}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────
// Number config field with NaN guard
// ─────────────────────────────────────────────────────────────

interface ConfigNumberProps {
  label: string
  value: number
  onChange: (n: number) => void
  min: number
  max: number
  step: number
}

function ConfigNumber({
  label,
  value,
  onChange,
  min,
  max,
  step,
}: ConfigNumberProps) {
  const [draft, setDraft] = useState(String(value))

  // Sync draft when external value changes
  useEffect(() => {
    setDraft(String(value))
  }, [value])

  const commit = () => {
    const parsed = Number(draft)
    if (!Number.isFinite(parsed)) {
      setDraft(String(value))
      return
    }
    const clamped = Math.min(max, Math.max(min, parsed))
    if (clamped !== value) onChange(clamped)
    setDraft(String(clamped))
  }

  return (
    <NumberInput
      label={label}
      value={draft}
      min={min}
      max={max}
      step={step}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}

// ─────────────────────────────────────────────────────────────
// Settings page
// ─────────────────────────────────────────────────────────────

export default function Settings() {
  const { config, setConfig, resetConfig } = useConfigStore()
  const { medium, heavy } = useHaptic()
  const { t } = useI18n()
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [dirty, setDirty] = useState(false)

  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleSave = useCallback(() => {
    medium()
    setSavedAt(Date.now())
    setDirty(false)
    feedback.notifySuccess('Settings saved successfully')
    if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    savedTimerRef.current = setTimeout(() => setSavedAt(null), 2000)
  }, [medium])

  // Save on Ctrl+S / Cmd+S
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        handleSave()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleSave])

  // Cleanup timer
  useEffect(() => {
    return () => {
      if (savedTimerRef.current) clearTimeout(savedTimerRef.current)
    }
  }, [])

  // ── Reset helpers ─────────────────────────────────────────
  const handleResetSettings = useCallback(() => {
    medium()
    resetConfig()
    setDirty(false)
    feedback.notifyInfo('Settings reset to defaults')
  }, [medium, resetConfig])

  const handleWipeAll = useCallback(async () => {
    heavy()
    // Order matters: reset in-memory state FIRST, then wipe persistence.
    // Otherwise persist middleware might re-write defaults after clearAll.
    dataEngine.resetAll()
    await clearAll()
    feedback.notifyInfo('All data cleared. Reloading…')
    setTimeout(() => window.location.reload(), 600)
  }, [heavy])

  const animated = config.ui.animationsEnabled
  const motionProps = animated
    ? { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } }
    : {}

  const update = (partial: Parameters<typeof setConfig>[0]) => {
    setConfig(partial)
    setDirty(true)
  }

  // ── Render ────────────────────────────────────────────────
  return (
    <motion.div
      {...motionProps}
      transition={animated ? { duration: 0.3 } : { duration: 0 }}
      className="mx-auto flex w-full max-w-4xl flex-col gap-6 p-4 md:p-6 lg:p-8"
    >
      <Section
        subtitle="Global Configuration"
        title="Platform Settings"
        action={
          <div className="flex items-center gap-3">
            {savedAt !== null && <Badge label="SAVED ✓" color="green" glow />}
            {dirty && savedAt === null && (
              <Badge label="UNSAVED" color="yellow" />
            )}
            <Button
              variant="primary"
              size="sm"
              onClick={handleSave}
              haptic="medium"
              aria-keyshortcuts="Control+S Meta+S"
            >
              ✓ Save Changes
            </Button>
          </div>
        }
      />

      {/* ── Sigma Thresholds ── */}
      <Panel>
        <Divider label="Sigma Level Thresholds" />
        <p className="mb-4 text-xs leading-relaxed" style={{ color: T.textDim }}>
          Defines the sigma levels at which color indicators switch. All
          modules adapt automatically.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ConfigNumber
            label="World Class (≥)"
            value={config.sigma.worldClass}
            min={4}
            max={6}
            step={0.1}
            onChange={(n) => update({ sigma: { worldClass: n } })}
          />
          <ConfigNumber
            label="Excellent (≥)"
            value={config.sigma.excellent}
            min={3}
            max={5}
            step={0.1}
            onChange={(n) => update({ sigma: { excellent: n } })}
          />
          <ConfigNumber
            label="Acceptable (≥)"
            value={config.sigma.acceptable}
            min={2}
            max={4}
            step={0.1}
            onChange={(n) => update({ sigma: { acceptable: n } })}
          />
          <ConfigNumber
            label="Poor (≥)"
            value={config.sigma.poor}
            min={1}
            max={3}
            step={0.1}
            onChange={(n) => update({ sigma: { poor: n } })}
          />
        </div>
        <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              { v: config.sigma.poor, color: T.red, label: 'Poor' },
              { v: config.sigma.acceptable, color: T.yellow, label: 'Acceptable' },
              { v: config.sigma.excellent, color: T.cyan, label: 'Excellent' },
              { v: config.sigma.worldClass, color: T.green, label: 'World Class' },
            ] as const
          ).map((item) => (
            <div
              key={item.label}
              className="rounded-lg border px-3 py-2 text-center"
              style={{
                backgroundColor: `${item.color}1A`,
                borderColor: `${item.color}4D`,
              }}
            >
              <div
                className="font-mono text-sm font-bold"
                style={{ color: item.color }}
              >
                {item.v}σ
              </div>
              <div
                className="mt-1 font-mono text-[0.55rem] font-bold uppercase tracking-widest"
                style={{ color: T.textDim }}
              >
                {item.label}
              </div>
            </div>
          ))}
        </div>
      </Panel>

      {/* ── Ppk Thresholds ── */}
      <Panel>
        <Divider label="Process Capability (Ppk) Thresholds" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <ConfigNumber
            label="World Class Ppk (≥)"
            value={config.ppk.worldClass}
            min={1.33}
            max={3}
            step={0.01}
            onChange={(n) => update({ ppk: { worldClass: n } })}
          />
          <ConfigNumber
            label="Capable Ppk (≥)"
            value={config.ppk.capable}
            min={1.0}
            max={2}
            step={0.01}
            onChange={(n) => update({ ppk: { capable: n } })}
          />
          <ConfigNumber
            label="Marginal Ppk (≥)"
            value={config.ppk.marginal}
            min={0.5}
            max={1.33}
            step={0.01}
            onChange={(n) => update({ ppk: { marginal: n } })}
          />
        </div>
      </Panel>

      {/* ── RPN Thresholds ── */}
      <Panel>
        <Divider label="FMEA Risk Priority Number (RPN) Thresholds" />
        <p className="mb-4 text-xs leading-relaxed" style={{ color: T.textDim }}>
          Controls when FMEA rows are flagged as Critical / High / Medium.
          Range 1–1000.
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <ConfigNumber
            label="Critical RPN (≥)"
            value={config.rpn.critical}
            min={100}
            max={1000}
            step={10}
            onChange={(n) => update({ rpn: { critical: n } })}
          />
          <ConfigNumber
            label="High RPN (≥)"
            value={config.rpn.high}
            min={50}
            max={500}
            step={10}
            onChange={(n) => update({ rpn: { high: n } })}
          />
          <ConfigNumber
            label="Medium RPN (≥)"
            value={config.rpn.medium}
            min={10}
            max={200}
            step={5}
            onChange={(n) => update({ rpn: { medium: n } })}
          />
        </div>
      </Panel>

      {/* ── COPQ Alert ── */}
      <Panel>
        <Divider label="COPQ Alert Thresholds (% of Revenue)" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ConfigNumber
            label="Critical COPQ %"
            value={config.copq.criticalPct}
            min={1}
            max={50}
            step={0.5}
            onChange={(n) => update({ copq: { criticalPct: n } })}
          />
          <ConfigNumber
            label="Warning COPQ %"
            value={config.copq.warnPct}
            min={0.5}
            max={20}
            step={0.5}
            onChange={(n) => update({ copq: { warnPct: n } })}
          />
        </div>
      </Panel>

      {/* ── WECO Rules ── */}
      <Panel>
        <Divider label="SPC Western Electric Rules" />
        <div className="flex flex-col gap-5">
          <Toggle
            id="weco-rule1"
            label="Rule 1 — 1 point beyond 3σ"
            description="Immediate out-of-control signal. Recommended: always ON."
            checked={config.weco.rule1}
            onChange={(v) => update({ weco: { rule1: v } })}
          />
          <Toggle
            id="weco-rule2"
            label="Rule 2 — 9 consecutive points same side of CL"
            description="Process shift detection. Recommended: ON."
            checked={config.weco.rule2}
            onChange={(v) => update({ weco: { rule2: v } })}
          />
          <Toggle
            id="weco-rule3"
            label="Rule 3 — 6 consecutive trending up or down"
            description="Drift detection. Recommended: ON."
            checked={config.weco.rule3}
            onChange={(v) => update({ weco: { rule3: v } })}
          />
          <Toggle
            id="weco-rule4"
            label="Rule 4 — 14 alternating up/down points"
            description="Stratification or mixture detection. Optional."
            checked={config.weco.rule4}
            onChange={(v) => update({ weco: { rule4: v } })}
          />
        </div>
      </Panel>

      {/* ── Pareto & UI Preferences ── */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Panel>
          <Divider label="Pareto Settings" />
          <div className="flex flex-col gap-4">
            <ConfigNumber
              label="Vital Few Cutoff %"
              value={config.pareto.cutoffPct}
              min={50}
              max={95}
              step={5}
              onChange={(n) => update({ pareto: { cutoffPct: n } })}
            />
            <ConfigNumber
              label="Max Categories Shown"
              value={config.pareto.maxCategories}
              min={5}
              max={50}
              step={1}
              onChange={(n) => update({ pareto: { maxCategories: n } })}
            />
          </div>
        </Panel>

        <Panel>
          <Divider label="UI Preferences" />
          <div className="flex flex-col gap-5">
            <Toggle
              id="ui-anim"
              label="Enable Animations"
              description="Chart entrance animations and page transitions."
              checked={config.ui.animationsEnabled}
              onChange={(v) => update({ ui: { animationsEnabled: v } })}
            />
            <Toggle
              id="ui-haptic"
              label="Enable Haptic Feedback"
              description="Vibration on button presses (mobile only)."
              checked={config.ui.hapticsEnabled}
              onChange={(v) => update({ ui: { hapticsEnabled: v } })}
            />
          </div>
        </Panel>
      </div>

      {/* ── Language ── */}
      <Panel>
        <Divider label="Language & Locale" />
        <div className="flex flex-wrap items-center gap-4">
          <span
            className="font-mono text-xs font-bold uppercase tracking-wider"
            style={{ color: T.textDim }}
          >
            Current Language:
          </span>
          <LocaleSwitcher />
          <span className="text-xs opacity-70" style={{ color: T.textDim }}>
            Numbers, dates, and currency will reformat based on your selection.
          </span>
        </div>
      </Panel>

      {/* ── Actions ── */}
      <Panel>
        <Divider label="Data Management" />
        <div className="flex flex-wrap items-center gap-4">
          <Button variant="primary" onClick={handleSave} haptic="medium">
            ✓ Save All Settings
          </Button>
          <ConfirmButton
            variant="warning"
            label="↺ Reset Settings Only"
            message="Reset all thresholds and preferences to defaults?"
            confirmLabel="Yes, Reset Settings"
            onConfirm={handleResetSettings}
          />
          <ConfirmButton
            variant="danger"
            label="✕ Clear ALL Data & Reset"
            message="This will delete ALL data — FMEA rows, SPC data, tasks, company profile, and reset settings. Cannot be undone."
            confirmLabel="Yes, Clear Everything"
            onConfirm={handleWipeAll}
          />
        </div>
        <p
          className="mt-4 text-xs leading-relaxed opacity-60"
          style={{ color: T.textDim }}
        >
          All data is stored locally in your browser (IndexedDB + localStorage).
          Nothing is sent to any server.
        </p>
      </Panel>
      <SystemDiagnostics />
    </motion.div>
  )
}
