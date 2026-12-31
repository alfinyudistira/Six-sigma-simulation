import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'framer-motion'
import { sigmaToDpmo } from '@/lib/sigma'
import { tokens } from '@/lib/tokens'

/** Kurva distribusi 3D interaktif: seret untuk memutar, slider untuk level sigma. */
export function SigmaBell3D() {
  const ref = useRef<HTMLCanvasElement>(null)
  const [sigma, setSigma] = useState(3)
  const goal = useRef(3)
  const yaw = useRef(-0.45)
  const drag = useRef<number | null>(null)
  const calm = useReducedMotion()
  goal.current = sigma

  useEffect(() => {
    const c = ref.current
    const g = c?.getContext('2d')
    if (!c || !g) return
    let raf = 0
    let s = goal.current
    const draw = (t: number) => {
      const w = c.clientWidth, h = c.clientHeight, d = window.devicePixelRatio || 1
      if (c.width !== Math.round(w * d) || c.height !== Math.round(h * d)) {
        c.width = Math.round(w * d); c.height = Math.round(h * d)
      }
      g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h)
      s += (goal.current - s) * 0.12
      const a = yaw.current + (calm ? 0 : Math.sin(t / 2600) * 0.08)
      const size = Math.min(w / 15, 44), cp = Math.cos(0.38), sp = Math.sin(0.38)
      const line = (pts: [number, number, number][], color: string, width = 1) => {
        g.beginPath()
        pts.forEach(([x, y, z], i) => {
          const X = x * Math.cos(a) - z * Math.sin(a), Z = x * Math.sin(a) + z * Math.cos(a)
          const k = 18 / (18 + Z * cp + y * sp)
          const px = w / 2 + X * size * k, py = h * 0.8 - (y * cp - Z * sp) * size * k
          if (i) g.lineTo(px, py); else g.moveTo(px, py)
        })
        g.strokeStyle = color; g.lineWidth = width; g.stroke()
      }
      const f = (x: number, z: number) => 4 * Math.exp((-x * x) / 2 - (z * z) / 3)
      for (let z = -3; z <= 3; z += 0.5) {
        const pts: [number, number, number][] = []
        for (let i = -30; i <= 30; i++) pts.push([i / 5, f(i / 5, z), z])
        line(pts, z === 0 ? tokens.cyan : 'rgba(76,125,255,.35)', z === 0 ? 3 : 1)
      }
      for (let x = -6; x <= 6; x++) {
        const pts: [number, number, number][] = []
        for (let z = -3; z <= 3; z += 0.5) pts.push([x, f(x, z), z])
        line(pts, 'rgba(0,255,156,.28)')
      }
      for (const x of [-s, s]) line([[x, 0, -3], [x, 3, -3], [x, 3, 3], [x, 0, 3], [x, 0, -3]], tokens.red, 2)
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [calm])

  return (
    <div className="mx-auto mt-8 max-w-2xl font-mono text-xs" style={{ color: tokens.textMid }}>
      <canvas
        ref={ref}
        className="block h-64 w-full cursor-grab touch-pan-y sm:h-80"
        aria-label="Kurva distribusi normal 3D dengan batas spesifikasi"
        onPointerDown={(e) => { drag.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId) }}
        onPointerMove={(e) => {
          if (drag.current === null) return
          yaw.current += (e.clientX - drag.current) * 0.008
          drag.current = e.clientX
        }}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
      />
      <input
        type="range" min={1} max={6} step={0.1} value={sigma} className="w-full"
        aria-label="Level sigma" onChange={(e) => setSigma(Number(e.target.value))}
      />
      <p className="mt-2">{sigma.toFixed(1)}σ · {sigmaToDpmo(sigma).toLocaleString('id-ID')} DPMO</p>
    </div>
  )
}
