import { ChevronLeft } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'

/*
 * A report card that grows into a full page and shrinks back into the same card.
 *
 * The page is laid out full size from the first frame and revealed with clip-path, so the text
 * never reflows while it moves. One critically damped spring drives the whole thing, and it always
 * starts from where it is now, so closing halfway through opening just turns around.
 * Pull the header down to close: the page follows the finger, and a flick or a long pull lets go.
 */

const RESPONSE = 0.38 // seconds, Apple's "response"
const K = (2 * Math.PI / RESPONSE) ** 2
const C = (4 * Math.PI) / RESPONSE // damping ratio 1: no bounce

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function ExpandPage({ id, title, eyebrow, closing, onClose, onClosed, toolbar, children }: {
  id: string
  title: string
  eyebrow?: string
  closing: boolean // set when the page should animate back into its card
  onClose: () => void // asks the parent to close (it changes the address, then sets `closing`)
  onClosed: () => void // the card has taken the page back
  toolbar?: ReactNode
  children: ReactNode
}) {
  const shell = useRef<HTMLDivElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const state = useRef({ p: 0, v: 0, target: 1, raf: 0, drag: 0, dragStart: null as number | null })
  const cb = useRef({ onClosed, onClose })
  cb.current = { onClosed, onClose }

  const cardRect = () => document.querySelector<HTMLElement>(`[data-expand="${id}"]`)?.getBoundingClientRect() ?? null

  const paint = () => {
    const el = shell.current
    const inner = body.current
    if (!el || !inner) return
    const { p, drag } = state.current
    const r = cardRect()
    const vw = innerWidth
    const vh = innerHeight
    const q = 1 - Math.min(1, Math.max(0, p))
    if (r && !reduced()) {
      const top = Math.max(0, r.top) * q
      const left = r.left * q
      const right = (vw - r.right) * q
      const bottom = Math.max(0, vh - r.bottom) * q
      el.style.clipPath = `inset(${top}px ${right}px ${bottom}px ${left}px round ${18 * q + 0.001}px)`
      el.style.opacity = '1'
    } else {
      el.style.clipPath = 'none'
      el.style.opacity = String(Math.min(1, Math.max(0, p)))
    }
    // The content fades in once the page is mostly open, so the grow reads as one surface.
    inner.style.opacity = String(Math.min(1, Math.max(0, (p - 0.3) / 0.55)))
    const scale = 1 - Math.min(0.08, drag / 4000)
    el.style.transform = drag ? `translateY(${drag}px) scale(${scale})` : ''
    el.style.borderRadius = drag ? `${Math.min(24, drag / 6)}px` : ''
  }

  const run = (target: number, velocity = state.current.v) => {
    const s = state.current
    s.target = target
    s.v = velocity
    cancelAnimationFrame(s.raf)
    const dragFrom = s.drag
    const pFrom = s.p
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      const a = -K * (s.p - s.target) - C * s.v
      s.v += a * dt
      s.p += s.v * dt
      // A pulled-down page eases back to its place in step with the spring.
      if (dragFrom) s.drag = target === 0 ? dragFrom * Math.max(0, s.p / (pFrom || 1)) : dragFrom * Math.max(0, (1 - s.p) / (1 - pFrom || 1))
      paint()
      if (Math.abs(s.p - s.target) < 0.001 && Math.abs(s.v) < 0.01) {
        s.p = s.target
        s.drag = 0
        paint()
        if (s.target === 1 && shell.current) shell.current.style.clipPath = 'none'
        if (s.target === 0) cb.current.onClosed()
        return
      }
      s.raf = requestAnimationFrame(step)
    }
    s.raf = requestAnimationFrame(step)
  }

  useLayoutEffect(() => {
    paint()
    run(1, 0)
    const s = state.current
    return () => cancelAnimationFrame(s.raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (closing) run(0)
    else if (state.current.target === 0) run(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing])

  // Keep the page underneath still, Escape closes, focus moves in and comes back to the card.
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const back = document.activeElement as HTMLElement | null
    shell.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') cb.current.onClose() }
    addEventListener('keydown', key)
    return () => {
      document.body.style.overflow = prev
      removeEventListener('keydown', key)
      const card = document.querySelector<HTMLElement>(`[data-expand="${id}"] .panel-open`)
      ;(card ?? back)?.focus({ preventScroll: true })
    }
  }, [id])

  // Pull the header down to close (the header takes vertical drags; the page below scrolls as usual).
  const track = useRef<{ y: number; t: number }[]>([])
  const onDown = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement
    if (!t.closest('.xhead') || t.closest('button, a, input, select, label, .no-drag')) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    state.current.dragStart = e.clientY
    track.current = [{ y: e.clientY, t: e.timeStamp }]
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) } catch { /* synthetic events */ }
  }
  const onMove = (e: React.PointerEvent) => {
    const s = state.current
    if (s.dragStart == null) return
    const dy = e.clientY - s.dragStart
    if (dy <= 0) { s.drag = 0; paint(); return }
    cancelAnimationFrame(s.raf)
    s.drag = dy
    track.current.push({ y: e.clientY, t: e.timeStamp })
    if (track.current.length > 8) track.current.shift()
    paint()
  }
  const onUp = (e: React.PointerEvent) => {
    const s = state.current
    if (s.dragStart == null) return
    s.dragStart = null
    const pts = track.current.filter((p) => e.timeStamp - p.t < 100)
    const first = pts[0]
    const v = first && e.timeStamp > first.t ? ((e.clientY - first.y) / (e.timeStamp - first.t)) * 1000 : 0
    const projected = s.drag + ((v / 1000) * 0.99) / (1 - 0.99)
    if (s.drag > 0 && (projected > innerHeight * 0.3 || s.drag > 160)) cb.current.onClose()
    else if (s.drag > 0) { const d = s.drag; s.p = 1; s.v = 0; settleDrag(d) }
  }
  const settleDrag = (from: number) => {
    const s = state.current
    let x = from
    let v = 0
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000)
      last = now
      v += (-K * x - C * v) * dt
      x += v * dt
      s.drag = Math.max(0, x)
      paint()
      if (Math.abs(x) < 0.5 && Math.abs(v) < 5) { s.drag = 0; paint(); return }
      s.raf = requestAnimationFrame(step)
    }
    s.raf = requestAnimationFrame(step)
  }

  return (
    <div className="xpage" ref={shell} role="dialog" aria-modal="true" aria-labelledby={`x-${id}`}
      onScroll={(e) => e.currentTarget.classList.toggle('scrolled', e.currentTarget.scrollTop > 72)}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      <div ref={body} className="xbody">
        <header className="xhead">
          <div className="wrap xhead-row">
            <button type="button" className="xback" onClick={onClose}><ChevronLeft /> Reports</button>
            <span className="xgrab" aria-hidden="true" />
            <span className="xhead-title" aria-hidden="true">{title}</span>
          </div>
        </header>
        <div className="wrap xtitle">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h1 id={`x-${id}`} tabIndex={-1}>{title}</h1>
          {toolbar && <div className="xtools">{toolbar}</div>}
        </div>
        <div className="wrap xcontent">{children}</div>
      </div>
    </div>
  )
}
