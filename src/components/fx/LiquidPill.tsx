import { useLayoutEffect, useRef } from 'react'
import { animate, useMotionTemplate, useMotionValue, motion, useReducedMotion } from 'framer-motion'

/** Sorotan "cair": tepi depan bergerak lebih cepat daripada tepi belakang. */
export function LiquidPill({ active }: { active: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const left = useMotionValue(0)
  const width = useMotionValue(0)
  const right = useMotionValue(0)
  const clip = useMotionTemplate`inset(6px ${right}px 6px ${left}px round 10px)`
  const calm = useReducedMotion()

  useLayoutEffect(() => {
    const nav = ref.current?.parentElement
    if (!nav) return
    const move = () => {
      const tab = nav.querySelector<HTMLElement>('[aria-selected="true"]')
      if (!tab) return
      const full = nav.scrollWidth
      width.set(full)
      const l = tab.offsetLeft, r = full - l - tab.offsetWidth
      const forward = l > left.get()
      const lead = { duration: calm ? 0 : 0.36, ease: [0.22, 1, 0.36, 1] as const }
      const trail = { duration: calm ? 0 : 0.55, ease: [0.65, 0, 0.35, 1] as const }
      void animate(left, l, forward ? trail : lead)
      void animate(right, r, forward ? lead : trail)
    }
    move()
    const ro = new ResizeObserver(move)
    ro.observe(nav)
    return () => ro.disconnect()
  }, [active, calm, left, right, width])

  return (
    <motion.div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 left-0"
      style={{ width, clipPath: clip, background: 'linear-gradient(120deg, rgba(53,101,240,.45), rgba(0,212,255,.22))' }}
    />
  )
}
