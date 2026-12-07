// A short two-note chime for new table orders. Browsers allow sound only after the page
// has been tapped once, which always happens at a counter.
let ctx: AudioContext | null = null

export function chime() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const t = ctx.currentTime
    ;[880, 1320].forEach((f, i) => {
      const o = ctx!.createOscillator()
      const g = ctx!.createGain()
      o.frequency.value = f
      o.type = 'sine'
      g.gain.setValueAtTime(0.0001, t + i * 0.18)
      g.gain.exponentialRampToValueAtTime(0.35, t + i * 0.18 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.35)
      o.connect(g).connect(ctx!.destination)
      o.start(t + i * 0.18)
      o.stop(t + i * 0.18 + 0.4)
    })
  } catch {
    /* no audio available */
  }
  try {
    navigator.vibrate?.([120, 60, 120])
  } catch {
    /* ignore */
  }
}
