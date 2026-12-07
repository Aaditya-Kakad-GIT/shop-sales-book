import { createContext, useCallback, useContext, useEffect, useRef, type ReactNode } from 'react'

/**
 * A bottom sheet on phones, a centred dialog on wider screens.
 *
 * Motion is driven by one requestAnimationFrame loop that always starts from the value on screen,
 * so any animation can be grabbed and reversed mid-flight:
 * - enter and exit follow the same path (up from the bottom, back down), eased with the iOS sheet curve;
 * - the sheet tracks a drag 1:1 from where it was grabbed, resists rubber-band style when pulled up,
 *   and on release projects the gesture's momentum to decide between dismissing and springing back,
 *   handing the finger's velocity to the spring so there is no seam;
 * - with reduced motion, everything becomes a short opacity cross-fade.
 */

type Dismiss = (after?: () => void) => void
const DismissCtx = createContext<Dismiss | null>(null)

/** Close the surrounding sheet along its exit path, then run `after` (defaults to the sheet's onClose). */
export function useSheetDismiss(): Dismiss {
  const d = useContext(DismissCtx)
  return d ?? ((after) => after?.())
}

const ENTER_MS = 400
const FADE_MS = 200

// cubic-bezier(0.32, 0.72, 0, 1) — the curve iOS uses for sheets
function bezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t
  const sy = (t: number) => ((ay * t + by) * t + cy) * t
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx
  return (x: number) => {
    let t = x
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x
      const d = dx(t)
      if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break
      t -= e / d
    }
    return sy(Math.min(1, Math.max(0, t)))
  }
}
const easeSheet = bezier(0.32, 0.72, 0, 1)

/** Where a flick would come to rest (Apple's projection, scroll-like deceleration). */
const project = (velocity: number, rate = 0.998) => ((velocity / 1000) * rate) / (1 - rate)

/** Progressive resistance past a boundary. */
const rubberband = (over: number, dim: number, c = 0.55) => (over * dim * c) / (dim + c * Math.abs(over))

const capture = (el: HTMLElement, id: number) => {
  try {
    el.setPointerCapture(id)
  } catch {
    /* pointer already gone; tracking still works while it stays over the sheet */
  }
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const isDialog = () => window.matchMedia('(min-width: 700px)').matches

/**
 * When a parent removes an open sheet, React deletes its DOM at once. To keep enter and exit on the
 * same path, animate a detached copy from where the sheet was on screen, then drop it.
 */
function exitGhost(scrim: HTMLDivElement, m: 'sheet' | 'dialog' | 'fade', y0: number, p0: number) {
  const bg0 = scrim.querySelector<HTMLElement>('.scrim-bg')
  const visible = Number(bg0?.style.opacity || 0) > 0.02 || Number((scrim.querySelector('.sheet') as HTMLElement | null)?.style.opacity || 0) > 0.02
  if (!visible || !scrim.isConnected) return
  const ghost = scrim.cloneNode(true) as HTMLDivElement
  ghost.style.pointerEvents = 'none'
  ghost.setAttribute('aria-hidden', 'true')
  ghost.querySelectorAll('[role]').forEach((n) => n.removeAttribute('role'))
  document.body.appendChild(ghost)
  const panel = ghost.querySelector('.sheet') as HTMLElement
  const bg = ghost.querySelector('.scrim-bg') as HTMLElement
  const h = panel.offsetHeight || window.innerHeight
  const ms = m === 'sheet' ? 320 : m === 'dialog' ? 200 : FADE_MS
  const t0 = performance.now()
  const s0 = Number(bg0?.style.opacity || 1)
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms)
    const e = m === 'fade' ? k : easeSheet(k)
    if (m === 'sheet') {
      const yy = y0 + (h + 24 - y0) * e
      panel.style.transform = `translate3d(0, ${yy}px, 0)`
      bg.style.opacity = String(Math.max(0, s0 * (1 - e)))
    } else {
      const pp = p0 * (1 - e)
      panel.style.opacity = String(pp)
      if (m === 'dialog') panel.style.transform = `translate3d(0, ${(1 - pp) * 16}px, 0) scale(${0.97 + 0.03 * pp})`
      bg.style.opacity = String(pp)
    }
    if (k < 1) requestAnimationFrame(step)
    else ghost.remove()
  }
  requestAnimationFrame(step)
}

export function Sheet({ title, onClose, children, className = '' }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  const scrimRef = useRef<HTMLDivElement>(null)
  const bgRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })

  // live presentation values
  const y = useRef(0) // px down from resting (sheet mode)
  const p = useRef(0) // 0 hidden … 1 shown (dialog and reduced-motion modes)
  const raf = useRef(0)
  // 'soft' closes (Escape, scrim, Cancel, a swipe) can be grabbed back; a 'locked' close carries an action and finishes
  const closing = useRef<false | 'soft' | 'locked'>(false)
  const drag = useRef<{ id: number; grabY: number; startY: number; hist: { t: number; y: number }[]; active: boolean } | null>(null)

  const mode = (): 'sheet' | 'dialog' | 'fade' => (reducedMotion() ? 'fade' : isDialog() ? 'dialog' : 'sheet')
  const height = () => panelRef.current?.offsetHeight || window.innerHeight

  const paint = useCallback(() => {
    const panel = panelRef.current
    const scrim = bgRef.current
    if (!panel || !scrim) return
    const m = mode()
    if (m === 'sheet') {
      const h = height()
      panel.style.transform = `translate3d(0, ${y.current}px, 0)`
      panel.style.opacity = '1'
      scrim.style.opacity = String(Math.max(0, Math.min(1, 1 - y.current / h)))
    } else if (m === 'dialog') {
      panel.style.transform = `translate3d(0, ${(1 - p.current) * 16}px, 0) scale(${0.97 + 0.03 * p.current})`
      panel.style.opacity = String(p.current)
      scrim.style.opacity = String(p.current)
    } else {
      panel.style.transform = 'none'
      panel.style.opacity = String(p.current)
      scrim.style.opacity = String(p.current)
    }
  }, [])

  const stop = () => cancelAnimationFrame(raf.current)

  /** Eased tween from the current value (sheet y or progress p) to a target. */
  const tween = useCallback((to: number, ms: number, done?: () => void) => {
    stop()
    const m = mode()
    const ref = m === 'sheet' ? y : p
    const from = ref.current
    const t0 = performance.now()
    const ease = m === 'fade' ? (x: number) => x : easeSheet
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms)
      ref.current = from + (to - from) * ease(k)
      paint()
      if (k < 1) raf.current = requestAnimationFrame(step)
      else done?.()
    }
    raf.current = requestAnimationFrame(step)
  }, [paint])

  /** Critically damped spring (damping 1, response in seconds) on y, starting with the given velocity. */
  const spring = useCallback((to: number, velocity: number, response: number, done?: () => void) => {
    stop()
    const k = (2 * Math.PI / response) ** 2
    const c = (4 * Math.PI * 1) / response
    let v = velocity
    let last = performance.now()
    const step = (now: number) => {
      let dt = Math.min(0.064, (now - last) / 1000)
      last = now
      while (dt > 0) {
        const h = Math.min(dt, 1 / 240)
        const a = -k * (y.current - to) - c * v
        v += a * h
        y.current += v * h
        dt -= h
      }
      paint()
      if (Math.abs(y.current - to) < 0.5 && Math.abs(v) < 8) {
        y.current = to
        paint()
        done?.()
      } else raf.current = requestAnimationFrame(step)
    }
    raf.current = requestAnimationFrame(step)
  }, [paint])

  const dismiss = useCallback<Dismiss>((after) => {
    if (closing.current) return
    // An action (Add, Send, Got it) runs at once so the screen behind updates instantly;
    // when the parent then removes the sheet, a copy animates out along the exit path.
    if (after) {
      closing.current = 'locked'
      after()
      return
    }
    closing.current = 'soft'
    const finish = () => close.current()
    const m = mode()
    if (m === 'sheet') tween(height() + 24, ENTER_MS, finish)
    else tween(0, m === 'fade' ? FADE_MS : 250, finish)
  }, [tween])

  // enter, focus, keyboard
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const m = mode()
    if (m === 'sheet') {
      y.current = height() + 24
      paint()
      tween(0, ENTER_MS)
    } else {
      p.current = 0
      paint()
      tween(1, m === 'fade' ? FADE_MS : 250)
    }
    // focus the sheet itself (screen readers announce it) without popping a phone keyboard open
    panelRef.current?.focus({ preventScroll: true })
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss() }
    window.addEventListener('keydown', onKey)
    // let the whole sheet be dragged when its content doesn't need to scroll
    const panel = panelRef.current
    if (panel && panel.scrollHeight <= panel.clientHeight + 1) panel.classList.add('whole-drag')
    const scrim = scrimRef.current
    return () => {
      stop()
      window.removeEventListener('keydown', onKey)
      prev?.focus?.({ preventScroll: true })
      if (scrim) exitGhost(scrim, mode(), y.current, p.current)
    }
  }, [paint, tween, dismiss])

  // ----- drag to dismiss (sheet mode) -----
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (mode() !== 'sheet' || e.button !== 0 || closing.current === 'locked') return
    const panel = panelRef.current!
    const onGrabber = (e.target as HTMLElement).closest('.sheet-grabber')
    if (!onGrabber && (panel.scrollTop > 0 || (e.target as HTMLElement).closest('input, textarea, select'))) return
    // grab the sheet where it is right now, even mid-animation
    stop()
    closing.current = false
    drag.current = { id: e.pointerId, grabY: e.clientY, startY: y.current, hist: [{ t: e.timeStamp, y: y.current }], active: !!onGrabber }
    if (onGrabber) capture(panel, e.pointerId)
  }
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dy = e.clientY - d.grabY
    if (!d.active) {
      // small threshold before committing, and only for a downward pull
      if (Math.abs(dy) < 10) return
      if (dy < 0) { drag.current = null; return }
      d.active = true
      d.grabY = e.clientY
      capture(panelRef.current!, e.pointerId)
      return
    }
    const raw = d.startY + dy
    y.current = raw >= 0 ? raw : -rubberband(-raw, height())
    d.hist.push({ t: e.timeStamp, y: y.current })
    while (d.hist.length > 2 && e.timeStamp - d.hist[0].t > 100) d.hist.shift()
    paint()
  }
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (!d.active) {
      // a tap, not a drag: if we interrupted an enter animation, finish it
      if (y.current !== 0) spring(0, 0, 0.3)
      return
    }
    // velocity over the last 100ms up to the release; a finger that stopped before lifting has none
    d.hist.push({ t: e.timeStamp, y: y.current })
    const recent = d.hist.filter((pt) => e.timeStamp - pt.t <= 100)
    const a = recent[0]
    const b = recent[recent.length - 1]
    const dt = recent.length > 1 ? (b.t - a.t) / 1000 : 0
    const v = dt > 0.008 ? (b.y - a.y) / dt : 0 // px/s, positive = downward
    const h = height()
    const projected = y.current + project(v)
    if (v >= 0 && projected > h * 0.35) {
      closing.current = 'soft'
      // keep the finger's speed: spring to just off-screen starting at release velocity
      spring(h + 24, Math.max(v, 600), 0.32, () => close.current())
    } else {
      spring(0, v, 0.3)
    }
  }

  return (
    <DismissCtx.Provider value={dismiss}>
      <div ref={scrimRef} className="scrim">
        <div ref={bgRef} className="scrim-bg" onMouseDown={() => dismiss()} />
        <div
          ref={panelRef}
          className={`sheet ${className}`}
          role="dialog"
          tabIndex={-1}
          aria-modal="true"
          aria-label={title}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <div className="sheet-grabber" aria-hidden="true" />
          {children}
        </div>
      </div>
    </DismissCtx.Provider>
  )
}
