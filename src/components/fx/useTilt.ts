import { useCallback, useRef, type PointerEvent } from 'react'

/** Miring 3D untuk anak langsung dari elemen ber-class `tilt-grid` (mouse saja). */
export function useTilt() {
  const last = useRef<HTMLElement | null>(null)
  const reset = useCallback(() => {
    if (last.current) last.current.style.transform = ''
    last.current = null
  }, [])
  const move = useCallback((e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const el = (e.target as Element).closest<HTMLElement>('.tilt-grid > *')
    if (el !== last.current) reset()
    if (!el) return
    last.current = el
    const r = el.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width - 0.5
    const y = (e.clientY - r.top) / r.height - 0.5
    el.style.transform = `perspective(700px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg)`
  }, [reset])
  return { onPointerMove: move, onPointerLeave: reset }
}
