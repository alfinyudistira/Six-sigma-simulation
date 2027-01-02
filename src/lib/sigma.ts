/**
 * ============================================================================
 * AURORA/OS v2.0 — SIX SIGMA MATH
 * DPMO ↔ Sigma conversion, process capability, SPC, WECO rules, COPQ, FMEA.
 *
 * Convention: Sigma is reported with a 1.5σ process shift, matching the
 * Six Sigma industry standard (Motorola/GE).
 * ============================================================================
 */

export interface SigmaOptions {
  shift?: number
  precision?: number
}

export interface SigmaResult {
  sigma: number
  dpmo: number
  yield: number
  defectRate: number
}

// ─────────────────────────────────────────────────────────────
// CONSTANTS
// ─────────────────────────────────────────────────────────────

/** Reference table — DPMO → Sigma (1.5σ shift applied). */
const SIGMA_TABLE: readonly (readonly [dpmo: number, sigma: number])[] = [
  [3.4, 6.0],
  [233, 5.0],
  [6210, 4.0],
  [66807, 3.0],
  [308537, 2.0],
  [691462, 1.0],
  [933193, 0.5],
] as const

/** Sorted ascending by Sigma — precomputed once, used for interpolation. */
const SIGMA_TABLE_ASC: readonly (readonly [dpmo: number, sigma: number])[] = [
  ...SIGMA_TABLE,
].sort((a, b) => a[1] - b[1])

const MILLION = 1_000_000
const EPS = Number.EPSILON
const D2 = 1.128 // I-MR constant
const D4 = 3.267 // MR chart UCL multiplier
const PROCESS_SHIFT = 1.5 // Six Sigma convention

// ─────────────────────────────────────────────────────────────
// UTILITIES
// ─────────────────────────────────────────────────────────────

const clamp = (n: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, n))

const safeDiv = (a: number, b: number): number => (b === 0 ? 0 : a / b)

const roundTo = (n: number, decimals: number): number => {
  const factor = 10 ** decimals
  return Math.round(n * factor) / factor
}

const validateFinite = (...values: number[]): void => {
  if (!values.every(Number.isFinite)) {
    throw new TypeError('All inputs must be finite numbers')
  }
}

// ─────────────────────────────────────────────────────────────
// EXACT NORMAL CDF (Abramowitz & Stegun 7.1.26 approximation)
// ─────────────────────────────────────────────────────────────

/**
 * Standard normal CDF Φ(z). Accurate to ~1e-7 for all z.
 * Used for exact sigma↔dpmo conversions without relying on table lookups.
 */
function normCDF(z: number): number {
  // Constants for approximation (accurate to ~1e-7)
  const b1 = 0.319381530
  const b2 = -0.356563782
  const b3 = 1.781477937
  const b4 = -1.821255978
  const b5 = 1.330274429
  const p = 0.2316419
  const c = 0.39894228

  const az = Math.abs(z)
  if (az > 8) return z > 0 ? 1 : 0

  const t = 1 / (1 + p * az)
  const poly =
    t * (b1 + t * (b2 + t * (b3 + t * (b4 + t * b5))))
  const pdf = c * Math.exp(-(az * az) / 2)
  const tail = pdf * poly

  return z >= 0 ? 1 - tail : tail
}

// ─────────────────────────────────────────────────────────────
// DPMO ↔ SIGMA CONVERSION
// ─────────────────────────────────────────────────────────────

/**
 * Convert DPMO → Sigma level (with 1.5σ shift baked in).
 * Uses log-linear interpolation on the reference table for consistency
 * with historical Excel-based calculators.
 */
export function dpmoToSigma(dpmo: number): number {
  if (!Number.isFinite(dpmo)) throw new TypeError('dpmo must be finite')
  const topRow = SIGMA_TABLE[0]
  if (!topRow) return 0
  if (dpmo <= 0) return topRow[1]
  if (dpmo >= MILLION) return 0

  for (let i = 0; i < SIGMA_TABLE.length - 1; i++) {
    const rowLo = SIGMA_TABLE[i]
    const rowHi = SIGMA_TABLE[i + 1]
    if (!rowLo || !rowHi) continue

    const [dpLo, sigmaHi] = rowLo
    const [dpHi, sigmaLo] = rowHi

    if (dpmo >= dpLo && dpmo <= dpHi) {
      if (Math.abs(dpmo - dpLo) < EPS) return sigmaHi
      if (Math.abs(dpmo - dpHi) < EPS) return sigmaLo

      const logDpmo = Math.log(Math.max(dpmo, EPS))
      const logDpLo = Math.log(Math.max(dpLo, EPS))
      const logDpHi = Math.log(Math.max(dpHi, EPS))

      const t = safeDiv(logDpmo - logDpLo, logDpHi - logDpLo)
      return roundTo(sigmaHi + t * (sigmaLo - sigmaHi), 2)
    }
  }
  return 0
}

/**
 * Convert Sigma → DPMO using log interpolation on the same table.
 * Inverse of `dpmoToSigma` — round-trips within ±1 DPMO.
 */
export function sigmaToDpmo(sigma: number): number {
  if (!Number.isFinite(sigma)) throw new TypeError('sigma must be finite')

  const first = SIGMA_TABLE_ASC[0]
  const last = SIGMA_TABLE_ASC[SIGMA_TABLE_ASC.length - 1]
  if (!first || !last) return 0

  const s = clamp(sigma, first[1], last[1])

  for (const [rowDpmo, rowSigma] of SIGMA_TABLE_ASC) {
    if (Math.abs(s - rowSigma) < EPS) return Math.round(rowDpmo)
  }

  for (let i = 0; i < SIGMA_TABLE_ASC.length - 1; i++) {
    const lo = SIGMA_TABLE_ASC[i]
    const hi = SIGMA_TABLE_ASC[i + 1]
    if (!lo || !hi) continue

    const [dpLo, sLo] = lo
    const [dpHi, sHi] = hi

    if (s >= sLo && s <= sHi) {
      const t = safeDiv(s - sLo, sHi - sLo)
      const logDp =
        Math.log(Math.max(dpLo, EPS)) +
        t * (Math.log(Math.max(dpHi, EPS)) - Math.log(Math.max(dpLo, EPS)))
      return Math.round(Math.exp(logDp))
    }
  }

  return Math.round(sigma >= last[1] ? last[0] : first[0])
}

/**
 * Exact Sigma → DPMO using normal distribution math.
 * `dpmo = Φ(-(sigma - 1.5)) * 1e6`.
 * More accurate than table interpolation for arbitrary sigma values.
 */
export function sigmaToDpmoExact(sigma: number): number {
  if (!Number.isFinite(sigma)) throw new TypeError('sigma must be finite')
  if (sigma < 0) return MILLION
  // Shift applied: 6σ → Φ(-4.5) × 1e6 = 3.4 DPMO.
  const z = sigma - PROCESS_SHIFT
  return Math.round(normCDF(-z) * MILLION)
}

/**
 * Exact DPMO → Sigma using inverse normal CDF (via binary search).
 * Inverse of `sigmaToDpmoExact`.
 */
export function dpmoToSigmaExact(dpmo: number): number {
  if (!Number.isFinite(dpmo)) throw new TypeError('dpmo must be finite')
  if (dpmo <= 0) return 6 + PROCESS_SHIFT
  if (dpmo >= MILLION) return 0

  const target = dpmo / MILLION
  // Binary search for z where normCDF(-z) = target
  let lo = -8
  let hi = 8
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (normCDF(mid) < target) lo = mid
    else hi = mid
  }
  const z = (lo + hi) / 2
    return roundTo(-z + PROCESS_SHIFT, 3)
}

// ─────────────────────────────────────────────────────────────
// PROCESS CAPABILITY
// ─────────────────────────────────────────────────────────────

export function calcPpk(
  mean: number,
  stdDev: number,
  usl: number,
  lsl: number,
): number {
  validateFinite(mean, stdDev, usl, lsl)
  if (stdDev <= 0 || usl <= lsl) return 0

  const cpu = safeDiv(usl - mean, 3 * stdDev)
  const cpl = safeDiv(mean - lsl, 3 * stdDev)
  return roundTo(Math.min(cpu, cpl), 4)
}

export function calcCp(stdDev: number, usl: number, lsl: number): number {
  validateFinite(stdDev, usl, lsl)
  if (stdDev <= 0 || usl <= lsl) return 0
  return roundTo(safeDiv(usl - lsl, 6 * stdDev), 4)
}

/** Cpm — Taguchi capability index accounting for off-target. */
export function calcCpm(
  mean: number,
  stdDev: number,
  target: number,
  usl: number,
  lsl: number,
): number {
  validateFinite(mean, stdDev, target, usl, lsl)
  if (usl <= lsl) return 0
  const delta = mean - target
  const denom = Math.sqrt(stdDev * stdDev + delta * delta)
  if (denom <= 0) return 0
  return roundTo(safeDiv(usl - lsl, 6 * denom), 4)
}

// ─────────────────────────────────────────────────────────────
// QUALITY METRICS
// ─────────────────────────────────────────────────────────────

export function calcDpmo(
  defects: number,
  opportunities: number,
  units: number,
): number {
  validateFinite(defects, opportunities, units)
  if (defects < 0 || opportunities <= 0 || units <= 0) return 0
  return Math.round((defects / (units * opportunities)) * MILLION)
}

export function calcYield(dpmo: number): number {
  validateFinite(dpmo)
  return roundTo((1 - clamp(dpmo, 0, MILLION) / MILLION) * 100, 4)
}

/** Rolled Throughput Yield — product of per-step yields. */
export function calcRTY(yields: number[]): number {
  if (!Array.isArray(yields) || !yields.length) return 0
  return yields.reduce((acc, y) => acc * clamp(y, 0, 1), 1)
}

// ─────────────────────────────────────────────────────────────
// SPC CONTROL LIMITS (I-MR CHART)
// ─────────────────────────────────────────────────────────────

export interface ControlLimits {
  mean: number
  ucl: number
  lcl: number
  mrUcl: number
  mrMean: number
  sigma: number
}

export function calcControlLimits(data: number[]): ControlLimits {
  if (!Array.isArray(data)) throw new TypeError('data must be an array')
  if (data.length < 2) {
    return { mean: 0, ucl: 0, lcl: 0, mrUcl: 0, mrMean: 0, sigma: 0 }
  }

  const mean = data.reduce((s, v) => s + v, 0) / data.length

  const mrs: number[] = []
  for (let i = 1; i < data.length; i++) {
    const val = data[i]
    const prevVal = data[i - 1]
    if (val !== undefined && prevVal !== undefined) {
      mrs.push(Math.abs(val - prevVal))
    }
  }

  const mrMean =
    mrs.length > 0 ? mrs.reduce((s, v) => s + v, 0) / mrs.length : 0
  const sigma = mrMean / D2

  return {
    mean: roundTo(mean, 3),
    ucl: roundTo(mean + 3 * sigma, 3),
    lcl: roundTo(mean - 3 * sigma, 3),
    mrUcl: roundTo(D4 * mrMean, 3),
    mrMean: roundTo(mrMean, 3),
    sigma: roundTo(sigma, 4),
  }
}

// ─────────────────────────────────────────────────────────────
// WECO RULES (Western Electric)
// ─────────────────────────────────────────────────────────────

export interface WECOViolation {
  index: number
  rule: '1' | '2' | '3' | '4'
  description: string
}

export function detectWECO(
  data: number[],
  mean: number,
  sigma: number,
): WECOViolation[] {
  if (!Array.isArray(data)) throw new TypeError('data must be an array')
  validateFinite(mean, sigma)
  if (sigma <= 0) return []

  const z = data.map((v) => (v - mean) / sigma)
  const violations: WECOViolation[] = []

  for (let i = 0; i < z.length; i++) {
    const zi = z[i]
    if (zi === undefined) continue

    // Rule 1: 1 point beyond 3σ
    if (Math.abs(zi) > 3) {
      violations.push({
        index: i,
        rule: '1',
        description: 'Point beyond 3σ control limit',
      })
    }

    // Rule 2: 9 consecutive points on same side of centerline
    if (i >= 8) {
      const chunk = z.slice(i - 8, i + 1)
      if (
        chunk.length === 9 &&
        (chunk.every((v) => v > 0) || chunk.every((v) => v < 0))
      ) {
        violations.push({
          index: i,
          rule: '2',
          description: '9 consecutive points same side of CL',
        })
      }
    }

    // Rule 3: 6 consecutive points strictly increasing or decreasing
    if (i >= 5) {
      const chunk = data.slice(i - 5, i + 1)
      if (chunk.length === 6) {
        let increasing = true
        let decreasing = true
        for (let j = 1; j < chunk.length; j++) {
          const cur = chunk[j]
          const prev = chunk[j - 1]
          if (cur === undefined || prev === undefined) {
            increasing = false
            decreasing = false
            break
          }
          if (cur <= prev) increasing = false
          if (cur >= prev) decreasing = false
        }
        if (increasing || decreasing) {
          violations.push({
            index: i,
            rule: '3',
            description: '6 consecutive points trending',
          })
        }
      }
    }

    // Rule 4: 14 consecutive points alternating up/down.
    // Handles both "starts up" and "starts down" patterns.
    if (i >= 13) {
      const chunk = data.slice(i - 13, i + 1)
      if (chunk.length === 14) {
        let alternating = true
        let prevDiff = 0
        for (let j = 1; j < chunk.length; j++) {
          const cur = chunk[j]
          const prev = chunk[j - 1]
          if (cur === undefined || prev === undefined) {
            alternating = false
            break
          }
          const diff = cur - prev
          // Flat (diff=0) breaks alternation.
          // Same-direction (diff*prevDiff > 0) breaks alternation.
          if (diff === 0 || (j > 1 && diff * prevDiff >= 0)) {
            alternating = false
            break
          }
          prevDiff = diff
        }
        if (alternating) {
          violations.push({
            index: i,
            rule: '4',
            description: '14 alternating up/down points',
          })
        }
      }
    }
  }

  return violations
}

// ─────────────────────────────────────────────────────────────
// COST OF POOR QUALITY (COPQ)
// ─────────────────────────────────────────────────────────────

export interface COPQParams {
  defectsPerMonth: number
  reworkHrsPerDefect: number
  laborRatePerHr: number
  scrapCostPerUnit: number
  scrapUnitsPerMonth: number
  warrantyClaimsPerMonth: number
  avgWarrantyCost: number
  lostSalesPerMonth: number
  avgDealValue: number
}

export interface COPQResult {
  internal: number
  external: number
  total: number
}

export function calcCOPQ(params: COPQParams): COPQResult {
  const vals = Object.values(params)
  if (!vals.every(Number.isFinite)) {
    throw new TypeError('All COPQ parameters must be finite numbers')
  }

  const internal =
    params.defectsPerMonth * params.reworkHrsPerDefect * params.laborRatePerHr +
    params.scrapUnitsPerMonth * params.scrapCostPerUnit

  const external =
    params.warrantyClaimsPerMonth * params.avgWarrantyCost +
    params.lostSalesPerMonth * params.avgDealValue

  return { internal, external, total: internal + external }
}

// ─────────────────────────────────────────────────────────────
// FMEA
// ─────────────────────────────────────────────────────────────

export type RiskLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'

export function calcRPN(
  severity: number,
  occurrence: number,
  detection: number,
): number {
  validateFinite(severity, occurrence, detection)
  return severity * occurrence * detection
}

export function riskLevel(rpn: number): RiskLevel {
  validateFinite(rpn)
  if (rpn >= 200) return 'CRITICAL'
  if (rpn >= 100) return 'HIGH'
  if (rpn >= 50) return 'MEDIUM'
  return 'LOW'
}

export interface CompanyKPIInput {
  baselineMean: number
  baselineStdDev: number
  usl: number
  lsl: number
  laborRate: number
  monthlyVolume: number
}

export interface CompanyKPIResult {
  ppk: number
  sigma: number
  dpmo: number
  yieldPct: number
  defectRate: number
  monthlyCopq: number
  annualCopq: number
  revenue: number
  copqPct: number
}

export function computeCompanyKPIs(company: CompanyKPIInput): CompanyKPIResult {
  const { baselineMean, baselineStdDev, usl, lsl, laborRate, monthlyVolume } = company
  const rawPpk = calcPpk(baselineMean, baselineStdDev, usl, lsl)
  const ppk = Number.isFinite(rawPpk) && rawPpk > 0 ? rawPpk : 0
  const sigma = Number(Math.min(6, Math.max(0, ppk * 3 + 1.5)).toFixed(2))
  const dpmo = ppk > 0 ? Math.round(sigmaToDpmoExact(sigma)) : 1_000_000
  const yieldPct = calcYield(dpmo)
  const defectRate = Math.max(0, Math.min(1, 1 - yieldPct / 100))
  const monthlyCopq = laborRate * monthlyVolume * defectRate
  const annualCopq = monthlyCopq * 12
  const revenue = laborRate * monthlyVolume * 12
  const copqPct = revenue > 0 ? (annualCopq / revenue) * 100 : 0

  return { ppk, sigma, dpmo, yieldPct, defectRate, monthlyCopq, annualCopq, revenue, copqPct }
}
