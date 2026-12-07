import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'
import { fmtTime, istDay } from '../lib/format'
import type { FeedbackRow, ShopStat } from '../lib/types'

/** For the two of us: is each shop actually using it, and what are they telling us? */
export function Admin() {
  const [stats, setStats] = useState<ShopStat[] | null>(null)
  const [feedback, setFeedback] = useState<FeedbackRow[]>([])
  const [err, setErr] = useState('')

  useEffect(() => {
    void Promise.all([api.adminStats(), api.adminFeedback()])
      .then(([s, f]) => { setStats(s); setFeedback(f) })
      .catch((e: Error) => setErr(e.message))
  }, [])

  const names = new Map((stats ?? []).map((s) => [s.shop_id, s.name]))
  const when = (iso: string | null) => {
    if (!iso) return 'never'
    const d = istDay(new Date(iso))
    return d === istDay() ? `today ${fmtTime(iso)}` : d
  }

  return (
    <main className="page wrap stack">
      <div className="between">
        <h1 className="page-title">All shops</h1>
        <Link className="btn" to="/app">Back to my shop</Link>
      </div>
      {err && <div className="banner">{err === 'admins only' ? 'This page is for platform admins only.' : err}</div>}
      {stats && (
        <section className="group">
          <h2 className="group-header"><span>Shops</span><span>{stats.length}</span></h2>
          <div className="list">
            {stats.map((s) => (
              <div key={s.shop_id} className="list-row">
                <div style={{ display: 'grid', gap: 3 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <b>{s.name}</b>
                    <span className={`pill ${s.active_days_7d >= 5 ? 'good' : s.active_days_7d >= 2 ? 'warn' : 'bad'}`}>{s.active_days_7d} of 7 days active</span>
                  </div>
                  <span className="note">/s/{s.slug} · last order {when(s.last_order_at)}</span>
                  <span className="note num">
                    {s.orders_today} today · {s.orders_7d} in 7 days · {s.events_7d} app uses · {s.feedback_count} feedback
                  </span>
                </div>
              </div>
            ))}
          </div>
          <p className="note" style={{ padding: '6px 16px 0' }}>A shop that is really using it records orders every day. Watch days active and when the last order came in.</p>
        </section>
      )}
      <section className="group">
        <h2 className="group-header"><span>Feedback</span><span>{feedback.length}</span></h2>
        <div className="list">
          {!feedback.length && <p className="empty">No feedback yet.</p>}
          {feedback.map((f) => (
            <div key={f.id} className="list-row" style={{ gridTemplateColumns: '1fr' }}>
              <div className="note">{names.get(f.shop_id) ?? 'Shop'} · {f.page ?? ''} · {istDay(new Date(f.created_at))}</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{f.message}</div>
            </div>
          ))}
        </div>
      </section>
    </main>
  )
}
