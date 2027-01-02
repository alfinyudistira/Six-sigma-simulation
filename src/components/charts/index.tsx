// src/components/charts/index.tsx
/**
 * ============================================================================
 * AURORA/OS v2.0 — CHARTS
 * Recharts wrappers with theme, accessibility, loading/empty/error states,
 * and reduced-motion awareness.
 * ============================================================================
 */

import React, {
  memo,
  useMemo,
  useId,
  useSyncExternalStore,
} from 'react'
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  ComposedChart,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  RadarChart,
  Radar,
  PolarGrid,
  PolarAngleAxis,
  PolarRadiusAxis,
  Cell,
  Area,
  AreaChart,
  type TooltipProps,
} from 'recharts'

import { tokens } from '@/lib/tokens'
import { useConfigStore } from '@/lib/config'
import { cn } from '@/lib/utils'

// ─────────────────────────────────────────────────────────────
// Theme — static, exported for custom charts
// ─────────────────────────────────────────────────────────────

export const chartTheme = {
  colors: {
    primary: tokens.cyan,
    success: tokens.green,
    danger: tokens.red,
    warning: tokens.yellow,
    info: tokens.amber,
    accent: tokens.violet,
  },
  grid: tokens.border,
  axis: tokens.textDim,
  tooltip: {
    bg: tokens.panel,
    border: tokens.borderHi,
    text: tokens.text,
    textMid: tokens.textMid,
    label: tokens.cyan,
  },
} as const

// ─────────────────────────────────────────────────────────────
// Hooks
// ─────────────────────────────────────────────────────────────

/** Subscribe to `prefers-reduced-motion` without double-render on mount. */
function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined') return () => {}
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
      mq.addEventListener('change', cb)
      return () => mq.removeEventListener('change', cb)
    },
    () => {
      if (typeof window === 'undefined') return false
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    },
    () => false, // SSR fallback
  )
}

export interface ChartConfig {
  animated: boolean
  axis: {
    tick: { fill: string; fontFamily: string; fontSize: number }
    axisLine: { stroke: string }
    tickLine: { stroke: string }
  }
  grid: { stroke: string; strokeDasharray: string }
  tooltip: {
    contentStyle: React.CSSProperties
    labelStyle: React.CSSProperties
    itemStyle: React.CSSProperties
  }
  colors: typeof chartTheme.colors
}

/**
 * Shared chart config (theme + animation). Memoized on animation state.
 *
 * Subscribes only to `config.ui.animationsEnabled` — other config changes
 * (theme, fontSize) won't cause chart rerenders.
 */
export function useChartConfig(): ChartConfig {
  const animationsEnabled = useConfigStore(
    (s) => s.config.ui.animationsEnabled,
  )
  const prefersReduced = usePrefersReducedMotion()
  const animated = animationsEnabled && !prefersReduced

  return useMemo<ChartConfig>(
    () => ({
      animated,
      axis: {
        tick: {
          fill: tokens.textDim,
          fontFamily: tokens.font.mono,
          fontSize: 9,
        },
        axisLine: { stroke: tokens.border },
        tickLine: { stroke: tokens.border },
      },
      grid: { stroke: tokens.border, strokeDasharray: '3 3' },
      tooltip: {
        contentStyle: {
          background: tokens.panel,
          border: `1px solid ${tokens.borderHi}`,
          borderRadius: tokens.borderRadius.md,
          fontFamily: tokens.font.mono,
          fontSize: '0.65rem',
          color: tokens.text,
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
          backdropFilter: 'blur(12px)',
        },
        labelStyle: { color: tokens.cyan, fontSize: '0.6rem' },
        itemStyle: { color: tokens.textMid, fontSize: '0.62rem' },
      },
      colors: chartTheme.colors,
    }),
    [animated],
  )
}

// ─────────────────────────────────────────────────────────────
// Primitives
// ─────────────────────────────────────────────────────────────

export interface KPICardProps {
  label: string
  value: React.ReactNode
  sub?: string
  color?: string
  icon?: string
  trend?: number
  onClick?: () => void
}

export const KPICard = memo(function KPICard({
  label,
  value,
  sub,
  color = tokens.cyan,
  icon,
  trend,
  onClick,
}: KPICardProps) {
  const interactive = !!onClick

  const trendMeta = useMemo(() => {
    if (trend === undefined) return null
    if (trend > 0)
      return { symbol: '▲', color: tokens.green, text: `${Math.abs(trend).toFixed(1)}%` }
    if (trend < 0)
      return { symbol: '▼', color: tokens.red, text: `${Math.abs(trend).toFixed(1)}%` }
    return { symbol: '—', color: tokens.textDim, text: '0%' }
  }, [trend])

  return (
    <div
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={(e) => {
        if (interactive && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault()
          onClick?.()
        }
      }}
      className={cn(
        'relative flex flex-col gap-1 overflow-hidden rounded-xl border p-5 transition-all',
        interactive &&
          'cursor-pointer hover:scale-[1.02] active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
      )}
      style={{
        background: tokens.panel,
        borderColor: tokens.border,
        borderLeft: `3px solid ${color}`,
        outlineColor: interactive ? color : undefined,
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-6 -right-6 h-20 w-20 rounded-full blur-2xl opacity-20"
        style={{ background: color }}
      />

      <div className="flex items-start justify-between gap-2">
        <span
          className="font-mono text-[0.55rem] font-semibold uppercase tracking-[1px]"
          style={{ color: tokens.textDim }}
        >
          {label}
        </span>
        {icon && (
          <span className="text-xl shrink-0" style={{ color }} aria-hidden="true">
            {icon}
          </span>
        )}
      </div>

      <div
        className="font-mono text-2xl font-bold tracking-tighter"
        style={{ color }}
      >
        {value}
      </div>

      <div className="flex items-center gap-3">
        {sub && (
          <span
            className="font-mono text-[10px]"
            style={{ color: tokens.textDim }}
          >
            {sub}
          </span>
        )}
        {trendMeta && (
          <span
            className="flex items-center gap-px font-mono text-[10px] font-bold"
            style={{ color: trendMeta.color }}
            aria-label={`Trend: ${trendMeta.symbol} ${trendMeta.text}`}
          >
            <span aria-hidden="true">{trendMeta.symbol}</span> {trendMeta.text}
          </span>
        )}
      </div>
    </div>
  )
})

// ─────────────────────────────────────────────────────────────
// Section / Panel
// ─────────────────────────────────────────────────────────────

export interface SectionProps {
  title: string
  subtitle?: string
  action?: React.ReactNode
  color?: string
}

export const Section = memo(function Section({
  title,
  subtitle,
  action,
  color = tokens.cyan,
}: SectionProps) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4 px-1">
      <div className="min-w-0">
        {subtitle && (
          <div
            className="mb-1 font-mono text-[10px] font-bold uppercase tracking-[0.2em]"
            style={{ color }}
          >
            {subtitle}
          </div>
        )}
        <h2
          className="font-display text-2xl font-bold tracking-tight"
          style={{ color: tokens.text }}
        >
          {title}
        </h2>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
})

export interface PanelProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode
}

export const Panel = memo(function Panel({
  children,
  className,
  style,
  ...rest
}: PanelProps) {
  return (
    <div
      className={cn('rounded-2xl border bg-[var(--panel)] p-6 shadow-sm', className)}
      style={{ borderColor: tokens.border, ...style }}
      {...rest}
    >
      {children}
    </div>
  )
})

// ─────────────────────────────────────────────────────────────
// States (loading / empty / error)
// ─────────────────────────────────────────────────────────────

export const ChartLoading = memo(function ChartLoading({
  height = 240,
  message = 'Loading chart…',
}: {
  height?: number
  message?: string
}) {
  return (
    <div
      className="flex items-center justify-center gap-2 rounded-lg border border-dashed font-mono text-xs"
      style={{
        height,
        borderColor: tokens.border,
        color: tokens.textDim,
      }}
      role="status"
      aria-live="polite"
    >
      <span
        className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-t-transparent"
        style={{ borderColor: tokens.cyan, borderTopColor: 'transparent' }}
        aria-hidden="true"
      />
      {message}
    </div>
  )
})

export const ChartEmpty = memo(function ChartEmpty({
  height = 240,
  message = 'No data available',
}: {
  height?: number
  message?: string
}) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed font-mono text-xs"
      style={{
        height,
        borderColor: tokens.border,
        color: tokens.textDim,
      }}
      role="status"
    >
      <span aria-hidden="true" style={{ fontSize: '1.5rem', opacity: 0.5 }}>
        ∅
      </span>
      {message}
    </div>
  )
})

export const ChartError = memo(function ChartError({
  height = 240,
  message = 'Chart failed to render',
}: {
  height?: number
  message?: string
}) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 text-center font-mono text-xs"
      style={{
        height,
        borderColor: tokens.red,
        color: tokens.red,
        background: 'rgba(255, 59, 92, 0.05)',
      }}
      role="alert"
    >
      <span aria-hidden="true" style={{ fontSize: '1.5rem' }}>
        ⚠
      </span>
      <span>{message}</span>
    </div>
  )
})

class ChartErrorBoundary extends React.Component<
  { children: React.ReactNode; height?: number; fallback?: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  state = { hasError: false, error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[chart] render error:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        this.props.fallback ?? (
          <ChartError
            height={this.props.height}
            message={this.state.error?.message ?? 'Chart failed to render'}
          />
        )
      )
    }
    return this.props.children
  }
}

// ─────────────────────────────────────────────────────────────
// ChartContainer — wrapper with title/state handling
// ─────────────────────────────────────────────────────────────

export interface ChartContainerProps {
  title?: string
  subtitle?: string
  actions?: React.ReactNode
  loading?: boolean
  error?: string | null
  empty?: boolean
  emptyMessage?: string
  height?: number
  children: React.ReactNode
  className?: string
}

export const ChartContainer = memo(function ChartContainer({
  title,
  subtitle,
  actions,
  loading = false,
  error = null,
  empty = false,
  emptyMessage,
  height = 240,
  children,
  className,
}: ChartContainerProps) {
  return (
    <Panel className={className}>
      {(title || subtitle || actions) && (
        <div className="mb-4 flex items-end justify-between gap-3">
          <div className="min-w-0">
            {subtitle && (
              <div
                className="mb-1 font-mono text-[10px] font-bold uppercase tracking-[0.2em]"
                style={{ color: tokens.cyan }}
              >
                {subtitle}
              </div>
            )}
            {title && (
              <h3
                className="font-display text-lg font-bold tracking-tight"
                style={{ color: tokens.text }}
              >
                {title}
              </h3>
            )}
          </div>
          {actions && <div className="shrink-0">{actions}</div>}
        </div>
      )}

      {loading ? (
        <ChartLoading height={height} />
      ) : error ? (
        <ChartError height={height} message={error} />
      ) : empty ? (
        <ChartEmpty height={height} message={emptyMessage} />
      ) : (
        <ChartErrorBoundary height={height}>{children}</ChartErrorBoundary>
      )}
    </Panel>
  )
})

// ─────────────────────────────────────────────────────────────
// Tooltip formatter helper
// ─────────────────────────────────────────────────────────────

type ValueFormatter = (value: number) => string

const defaultFormat: ValueFormatter = (v) => v.toLocaleString()

function makeTooltipFormatter(fmt?: ValueFormatter) {
  const format = fmt ?? defaultFormat
  return (
    value: TooltipProps<number, string>['payload'] extends Array<infer P>
      ? P extends { value?: infer V }
        ? V
        : unknown
      : unknown,
    name: unknown,
  ): [string, string] => {
    if (typeof value === 'number') return [format(value), String(name)]
    return [String(value ?? ''), String(name)]
  }
}

// ─────────────────────────────────────────────────────────────
// SimpleBarChart
// ─────────────────────────────────────────────────────────────

export interface SimpleBarChartProps {
  data: Record<string, unknown>[]
  xKey: string
  bars: { key: string; color: string; label?: string }[]
  height?: number
  referenceLines?: { value: number; color: string; label: string }[]
  valueFormatter?: ValueFormatter
  ariaLabel?: string
}

export const SimpleBarChart = memo(function SimpleBarChart({
  data,
  xKey,
  bars,
  height = 240,
  referenceLines,
  valueFormatter,
  ariaLabel,
}: SimpleBarChartProps) {
  const cfg = useChartConfig()

  if (!data.length) {
    return <ChartEmpty height={height} />
  }

  return (
    <div role="img" aria-label={ariaLabel ?? 'Bar chart'}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart
          data={data}
          margin={{ top: 10, right: 10, left: -20, bottom: 10 }}
        >
          <CartesianGrid {...cfg.grid} vertical={false} />
          <XAxis dataKey={xKey} {...cfg.axis} />
          <YAxis {...cfg.axis} />
          <Tooltip
            {...cfg.tooltip}
            formatter={makeTooltipFormatter(valueFormatter)}
            cursor={{ fill: 'rgba(255,255,255,0.03)' }}
          />

          {referenceLines?.map((rl) => (
            <ReferenceLine
              key={rl.label}
              y={rl.value}
              stroke={rl.color}
              strokeDasharray="4 4"
              label={{
                value: rl.label,
                fill: rl.color,
                fontSize: 10,
                fontFamily: tokens.font.mono,
              }}
            />
          ))}

          {bars.map((bar) => (
            <Bar
              key={bar.key}
              dataKey={bar.key}
              name={bar.label ?? bar.key}
              fill={bar.color}
              radius={[4, 4, 0, 0]}
              isAnimationActive={cfg.animated}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
})

// ─────────────────────────────────────────────────────────────
// SimpleLineChart (line or area)
// ─────────────────────────────────────────────────────────────

export interface SimpleLineChartProps {
  data: Record<string, unknown>[]
  xKey: string
  lines: { key: string; color: string; label?: string; dashed?: boolean }[]
  areas?: boolean
  height?: number
  referenceLines?: { value: number; color: string; label: string }[]
  valueFormatter?: ValueFormatter
  ariaLabel?: string
}

export const SimpleLineChart = memo(function SimpleLineChart({
  data,
  xKey,
  lines,
  areas = false,
  height = 240,
  referenceLines,
  valueFormatter,
  ariaLabel,
}: SimpleLineChartProps) {
  const cfg = useChartConfig()
  const uid = useId().replace(/:/g, '')

  const gradientIds = useMemo(
    () => lines.map((line, i) => `${uid}-grad-${i}-${line.key}`),
    [lines, uid],
  )

  if (!data.length) {
    return <ChartEmpty height={height} />
  }

  const ChartComponent = areas ? AreaChart : LineChart

  return (
    <div role="img" aria-label={ariaLabel ?? 'Line chart'}>
      <ResponsiveContainer width="100%" height={height}>
        <ChartComponent
          data={data}
          margin={{ top: 10, right: 10, left: -20, bottom: 10 }}
        >
          {areas && (
            <defs>
              {lines.map((line, i) => (
                <linearGradient
                  key={gradientIds[i]}
                  id={gradientIds[i]}
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="1"
                >
                  <stop offset="5%" stopColor={line.color} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={line.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
          )}

          <CartesianGrid {...cfg.grid} vertical={false} />
          <XAxis dataKey={xKey} {...cfg.axis} />
          <YAxis {...cfg.axis} />
          <Tooltip
            {...cfg.tooltip}
            formatter={makeTooltipFormatter(valueFormatter)}
          />

          {referenceLines?.map((rl) => (
            <ReferenceLine
              key={rl.label}
              y={rl.value}
              stroke={rl.color}
              strokeDasharray="4 4"
              label={{
                value: rl.label,
                fill: rl.color,
                fontSize: 10,
                fontFamily: tokens.font.mono,
              }}
            />
          ))}

          {lines.map((line, i) =>
            areas ? (
              <Area
                key={line.key}
                type="monotone"
                dataKey={line.key}
                name={line.label ?? line.key}
                stroke={line.color}
                strokeWidth={2}
                fill={`url(#${gradientIds[i]})`}
                strokeDasharray={line.dashed ? '5 5' : undefined}
                isAnimationActive={cfg.animated}
              />
            ) : (
              <Line
                key={line.key}
                type="monotone"
                dataKey={line.key}
                name={line.label ?? line.key}
                stroke={line.color}
                strokeWidth={2}
                dot={{ fill: line.color, r: 3, strokeWidth: 0 }}
                activeDot={{ r: 5, stroke: tokens.bg, strokeWidth: 2 }}
                strokeDasharray={line.dashed ? '5 5' : undefined}
                isAnimationActive={cfg.animated}
              />
            ),
          )}
        </ChartComponent>
      </ResponsiveContainer>
    </div>
  )
})

// ─────────────────────────────────────────────────────────────
// SimpleRadarChart
// ─────────────────────────────────────────────────────────────

export interface SimpleRadarChartProps {
  data: { subject: string; value: number; fullMark?: number }[]
  color?: string
  height?: number
  ariaLabel?: string
}

export const SimpleRadarChart = memo(function SimpleRadarChart({
  data,
  color = tokens.cyan,
  height = 260,
  ariaLabel,
}: SimpleRadarChartProps) {
  const cfg = useChartConfig()

  if (!data.length) {
    return <ChartEmpty height={height} />
  }

  return (
    <div role="img" aria-label={ariaLabel ?? 'Radar chart'}>
      <ResponsiveContainer width="100%" height={height}>
        <RadarChart data={data}>
          <PolarGrid stroke={tokens.border} />
          <PolarAngleAxis
            dataKey="subject"
            tick={{
              fill: tokens.textDim,
              fontFamily: tokens.font.mono,
              fontSize: 9,
            }}
          />
          <PolarRadiusAxis
            tick={{ fill: tokens.textDim, fontSize: 8 }}
            axisLine={false}
          />
          <Radar
            dataKey="value"
            stroke={color}
            fill={color}
            fillOpacity={0.2}
            strokeWidth={2}
            isAnimationActive={cfg.animated}
          />
          <Tooltip {...cfg.tooltip} />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  )
})

// ─────────────────────────────────────────────────────────────
// Gauge
// ─────────────────────────────────────────────────────────────

export interface GaugeProps {
  value: number
  max: number
  color: string
  size?: number
  label?: string
  ariaLabel?: string
}

export const Gauge = memo(function Gauge({
  value,
  max,
  color,
  size = 88,
  label,
  ariaLabel,
}: GaugeProps) {
  const cfg = useChartConfig()
  const uid = useId().replace(/:/g, '')
  const filterId = `${uid}-glow`

  const percent = Math.max(0, Math.min(max > 0 ? value / max : 0, 1))
  const radius = (size - 12) / 2
  const circumference = 2 * Math.PI * radius
  const offset = circumference * (1 - percent)

  return (
    <div className="flex flex-col items-center gap-2">
      <svg
        width={size}
        height={size}
        role="img"
        aria-label={
          ariaLabel ??
          label
            ? `${label ?? 'Value'}: ${Math.round(percent * 100)}%`
            : `${Math.round(percent * 100)}%`
        }
      >
        <defs>
          <filter id={filterId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="2.5" result="blur" />
            <feComposite in="SourceGraphic" in2="blur" operator="over" />
          </filter>
        </defs>

        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={tokens.border}
          strokeWidth={8}
        />

        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          filter={`url(#${filterId})`}
          style={{
            transition: cfg.animated
              ? 'stroke-dashoffset 1s ease-out'
              : 'none',
          }}
        />

        <text
          x={size / 2}
          y={size / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fill={color}
          fontFamily={tokens.font.mono}
          fontWeight={700}
          fontSize={size < 80 ? 14 : 18}
        >
          {Math.round(percent * 100)}%
        </text>
      </svg>
      {label && (
        <span
          className="font-mono text-[10px] font-bold uppercase tracking-widest"
          style={{ color: tokens.textDim }}
        >
          {label}
        </span>
      )}
    </div>
  )
})

// ─────────────────────────────────────────────────────────────
// ParetoChart
// ─────────────────────────────────────────────────────────────

export interface ParetoChartProps {
  data: { category: string; count: number; cumPct: number; color?: string }[]
  cutoff?: number
  height?: number
  ariaLabel?: string
}

export const ParetoChart = memo(function ParetoChart({
  data,
  cutoff = 80,
  height = 300,
  ariaLabel,
}: ParetoChartProps) {
  const cfg = useChartConfig()

  if (!data.length) {
    return <ChartEmpty height={height} />
  }

  return (
    <div role="img" aria-label={ariaLabel ?? 'Pareto chart'}>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart
          data={data}
          margin={{ top: 10, right: 40, left: -20, bottom: 40 }}
        >
          <CartesianGrid {...cfg.grid} vertical={false} />
          <XAxis
            dataKey="category"
            {...cfg.axis}
            angle={-30}
            textAnchor="end"
            height={60}
            interval={0}
          />
          <YAxis yAxisId="left" {...cfg.axis} />
          <YAxis
            yAxisId="right"
            orientation="right"
            domain={[0, 100]}
            tickFormatter={(v: number) => `${v}%`}
            {...cfg.axis}
          />
          <Tooltip {...cfg.tooltip} />

          <Bar
            yAxisId="left"
            dataKey="count"
            radius={[4, 4, 0, 0]}
            isAnimationActive={cfg.animated}
          >
            {data.map((entry) => (
              <Cell key={entry.category} fill={entry.color ?? tokens.cyan} />
            ))}
          </Bar>

          <Line
            yAxisId="right"
            type="monotone"
            dataKey="cumPct"
            stroke={tokens.red}
            strokeWidth={2}
            dot={{ fill: tokens.red, r: 3, strokeWidth: 0 }}
            name="Cumulative %"
            isAnimationActive={cfg.animated}
          />

          <ReferenceLine
            yAxisId="right"
            y={cutoff}
            stroke={tokens.yellow}
            strokeDasharray="5 5"
            label={{
              value: `${cutoff}%`,
              fill: tokens.yellow,
              fontSize: 10,
              position: 'insideTopRight',
              fontFamily: tokens.font.mono,
            }}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
})

// ─────────────────────────────────────────────────────────────
// Sparkline — inline mini chart
// ─────────────────────────────────────────────────────────────

export interface SparklineProps {
  data: number[]
  color?: string
  width?: number
  height?: number
  showArea?: boolean
  ariaLabel?: string
}

export const Sparkline = memo(function Sparkline({
  data,
  color = tokens.cyan,
  width = 60,
  height = 20,
  showArea = true,
  ariaLabel,
}: SparklineProps) {
  const uid = useId().replace(/:/g, '')
  const gradientId = `${uid}-spark`

  if (!data.length) return null

  // Single-point — render a dot
  if (data.length === 1) {
    return (
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={ariaLabel ?? `Single value: ${data[0]}`}
      >
        <circle
          cx={width / 2}
          cy={height / 2}
          r={2}
          fill={color}
        />
      </svg>
    )
  }

  const min = Math.min(...data)
  const max = Math.max(...data)
  const range = max - min || 1

  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * width
    const y = height - ((v - min) / range) * height
    return [x, y] as const
  })

  const pathD = points
    .map(
      ([x, y], i) =>
        `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`,
    )
    .join(' ')

  const areaD = `${pathD} L${width},${height} L0,${height} Z`

  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label={
        ariaLabel ?? `Trend from ${min.toFixed(1)} to ${max.toFixed(1)}`
      }
      className="overflow-visible"
    >
      {showArea && (
        <>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.3} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={areaD} fill={`url(#${gradientId})`} />
        </>
      )}
      <path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
})
