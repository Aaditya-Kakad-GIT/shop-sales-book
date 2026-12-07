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
        <section className="card" style={{ overflowX: 'auto' }}>
          <p className="note">A shop that is really using it records orders every day. Watch "days active" and when the last order came in.</p>
          <table className="rtable">
            <thead>
              <tr>
                <th>Shop</th><th className="r">Orders today</th><th className="r">Orders, 7 days</th>
                <th className="r">Days active of 7</th><th>Last order</th><th className="r">App use, 7 days</th><th className="r">Feedback</th>
              </tr>
            </thead>
            <tbody>
              {stats.map((s) => (
                <tr key={s.shop_id}>
                  <td><b>{s.name}</b><div className="note">/s/{s.slug}</div></td>
                  <td className="r num">{s.orders_today}</td>
                  <td className="r num">{s.orders_7d}</td>
                  <td className="r num"><span className={`pill ${s.active_days_7d >= 5 ? 'good' : s.active_days_7d >= 2 ? 'warn' : 'bad'}`}>{s.active_days_7d}</span></td>
                  <td>{when(s.last_order_at)}</td>
                  <td className="r num">{s.events_7d}</td>
                  <td className="r num">{s.feedback_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="card">
        <h2 className="section-title">Feedback</h2>
        {!feedback.length && <p className="empty">No feedback yet.</p>}
        {feedback.map((f) => (
          <div key={f.id} className="mrow">
            <div>
              <div className="note">{names.get(f.shop_id) ?? 'Shop'} · {f.page ?? ''} · {istDay(new Date(f.created_at))}</div>
              <div style={{ whiteSpace: 'pre-wrap' }}>{f.message}</div>
            </div>
          </div>
        ))}
      </section>
    </main>
  )
}
