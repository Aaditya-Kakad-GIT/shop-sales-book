import { useEffect, useMemo, useState } from 'react'
import { DeliveryAppsSheet } from '../../components/ShopSettings'
import { api } from '../../lib/api'
import { addDays, fmtDay, fmtHour, istDay, money, plural, WEEKDAYS } from '../../lib/format'
import { buildInsights } from '../../lib/insights'
import { buildReport, ordersToCsv, RANGES, rangeBounds, type RangeId, type Ranked } from '../../lib/reports'
import { channelName, type Order } from '../../lib/types'
import { LOOKBACK, useShop } from '../../state/shop'

export function ReportsPage() {
  const { shop, items, orders: live, log, toast } = useShop()
  const [range, setRange] = useState<RangeId>(() => (localStorage.getItem('ssb-range') as RangeId) || '7')
  const [fetched, setFetched] = useState<{ key: string; orders: Order[] } | null>(null)
  const [sortBy, setSortBy] = useState<'qty' | 'revenue'>('qty')
  const [showAll, setShowAll] = useState(false)
  const [appsOpen, setAppsOpen] = useState(false)
  const today = istDay()
  const m = (n: number) => money(Math.round(n), shop.currency)

  useEffect(() => {
    localStorage.setItem('ssb-range', range)
    log('report_viewed', { range })
  }, [range, log])

  // Ranges up to 60 days back are already loaded live; "All time" and long months are fetched.
  const loadedFrom = addDays(today, -LOOKBACK * 2)
  const bounds = rangeBounds(range, today, null)
  const needFrom = bounds.prev?.from ?? bounds.from
  const needsFetch = range === 'all' || needFrom < loadedFrom
  const fetchKey = `${shop.id}|${range}|${today}`
  useEffect(() => {
    if (!needsFetch || fetched?.key === fetchKey) return
    let alive = true
    void api.listOrders(shop.id, range === 'all' ? undefined : needFrom, today)
      .then((o) => alive && setFetched({ key: fetchKey, orders: o }))
      .catch(() => toast("Couldn't load older orders."))
    return () => { alive = false }
  }, [needsFetch, fetchKey, fetched?.key, shop.id, range, needFrom, today, toast])

  const source = needsFetch ? (fetched?.key === fetchKey ? fetched.orders : null) : live
  const firstDay = source?.length ? source[0].day : today
  const b = rangeBounds(range, today, firstDay)

  const data = useMemo(() => {
    if (!source) return null
    const cur = buildReport(source, b.from, b.to)
    // Compare only against a period we have full data for: a shop's first weeks have no "before".
    const earliest = source.length ? source[0].day : today
    const prev = b.prev && earliest <= b.prev.from ? buildReport(source, b.prev.from, b.prev.to) : null
    return { cur, prev, insights: buildInsights(cur, prev, b.label, items, shop.currency) }
  }, [source, b.from, b.to, b.prev?.from, b.prev?.to, b.label, items, shop.currency, today])

  const downloadCsv = () => {
    if (!source) return
    const rows = source.filter((o) => o.day >= b.from && o.day <= b.to)
    const blob = new Blob([ordersToCsv(rows)], { type: 'text/csv' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${shop.slug}-orders-${b.from}-to-${b.to}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
    log('csv_downloaded', { range })
  }

  return (
    <div className="stack">
      <div className="between">
        <div className="chips" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.id} type="button" className="chip" aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>
          ))}
        </div>
        <button type="button" className="btn small" onClick={downloadCsv} disabled={!data?.cur.orders}>Download CSV</button>
      </div>

      {!data && <p className="empty">Loading…</p>}
      {data && !data.cur.orders && <div className="card empty">No orders in this period yet.</div>}
      {data && data.cur.orders > 0 && (() => {
        const { cur, prev, insights } = data
        const ranked = [...cur.items].sort((x, y) => (sortBy === 'qty' ? y.qty - x.qty : y.revenue - x.revenue))
        const shown = showAll ? ranked : ranked.slice(0, 10)
        const avgDay = cur.revenue / cur.dayCount
        const maxDaily = Math.max(...cur.daily.map((d) => d.revenue), 1)
        const hourMax = Math.max(...cur.hours.map((h) => h.orders), 1)
        const hourFirst = cur.hours.findIndex((h) => h.orders > 0)
        const hourLast = 23 - [...cur.hours].reverse().findIndex((h) => h.orders > 0)
        const wdAvg = cur.weekdays.map((w) => (w.days ? w.revenue / w.days : 0))
        const wdMax = Math.max(...wdAvg, 1)
        const order = [1, 2, 3, 4, 5, 6, 0]
        return (
          <>
            <div className="kpis">
              <Kpi label="Sales" value={m(cur.revenue)} prev={prev?.revenue} cur={cur.revenue} />
              <Kpi label="Orders" value={cur.orders.toLocaleString('en-IN')} prev={prev?.orders} cur={cur.orders} />
              <Kpi label="Average order" value={m(cur.avg)} />
              {cur.commission > 0 ? <Kpi label="Kept after app commission" value={m(cur.net)} /> : cur.dayCount > 1 && <Kpi label="Per day" value={m(avgDay)} />}
            </div>

            {cur.dayCount > 1 && cur.daily.length > 1 && cur.daily.length <= 62 && (
              <section className="card">
                <h2 className="section-title">Sales by day</h2>
                <div className="cols" role="img" aria-label="Sales by day">
                  {cur.daily.map((d) => (
                    <div className="col" key={d.day} title={`${fmtDay(d.day)}: ${m(d.revenue)} · ${plural(d.orders, 'order')}`}>
                      <div className={`bar ${d.revenue === maxDaily ? 'top' : ''}`} style={{ height: `${(d.revenue / maxDaily) * 100}%` }} />
                      <small>{cur.daily.length <= 10 ? fmtDay(d.day, { weekday: 'short' }) : '\u00a0'}</small>
                    </div>
                  ))}
                </div>
                {cur.daily.length > 10 && <div className="chart-foot"><span>{fmtDay(cur.from)}</span><span>{fmtDay(cur.to)}</span></div>}
              </section>
            )}

            {/* Best sellers is the tallest card, so the column beside it carries busy hours and payments. */}
            <div className="two">
              <section className="card">
                <div className="between" style={{ marginBottom: 6 }}>
                  <h2 className="section-title">Best sellers</h2>
                  <div className="chips">
                    <button type="button" className="chip" aria-pressed={sortBy === 'qty'} onClick={() => setSortBy('qty')}>By number</button>
                    <button type="button" className="chip" aria-pressed={sortBy === 'revenue'} onClick={() => setSortBy('revenue')}>By sales</button>
                  </div>
                </div>
                <RankTable rows={shown} by={sortBy} m={m} />
                {ranked.length > 10 && (
                  <button type="button" className="btn ghost small" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show top 10' : `Show all ${ranked.length}`}</button>
                )}
                <p className="note" style={{ marginTop: 6 }}>Extras are listed separately so they don't crowd this list.</p>
              </section>
              <div className="stack">
                <section className="card">
                  <h2 className="section-title">Busy hours</h2>
                  <p className="note">Orders in each hour</p>
                  <div className="cols" role="img" aria-label="Orders by hour">
                    {cur.hours.slice(hourFirst, hourLast + 1).map((h, i) => {
                      const hr = hourFirst + i
                      return (
                        <div className="col" key={hr} title={`${fmtHour(hr)}: ${plural(h.orders, 'order')}`}>
                          <div className={`bar ${h.orders === hourMax ? 'top' : ''}`} style={{ height: `${(h.orders / hourMax) * 100}%` }} />
                          <small>{hr % 3 === 0 || hourLast - hourFirst < 9 ? fmtHour(hr) : '\u00a0'}</small>
                        </div>
                      )
                    })}
                  </div>
                </section>
                <section className="card">
                  <h2 className="section-title">Payments at the shop</h2>
                  <p className="note">Counter, table and phone orders (delivery apps pay you separately)</p>
                  <table className="rtable">
                    <thead><tr><th>Paid by</th><th className="r">Orders</th><th className="r">Amount</th></tr></thead>
                    <tbody>
                      <tr><td>Cash</td><td className="r num">{cur.payments.cashOrders}</td><td className="r num">{m(cur.payments.cash)}</td></tr>
                      <tr><td>UPI</td><td className="r num">{cur.payments.upiOrders}</td><td className="r num">{m(cur.payments.upi)}</td></tr>
                      {cur.payments.pendingOrders > 0 && <tr><td>Not paid yet</td><td className="r num">{cur.payments.pendingOrders}</td><td className="r num">{m(cur.payments.pending)}</td></tr>}
                    </tbody>
                  </table>
                  {cur.addons.length > 0 && (
                    <>
                      <h2 className="section-title" style={{ marginTop: 20 }}>Extras</h2>
                      <RankTable rows={cur.addons} by="qty" m={m} />
                    </>
                  )}
                </section>
              </div>
            </div>

            {cur.dayCount >= 14 ? (
              <div className="two">
              <section className="card">
                <div className="between">
                  <h2 className="section-title">Where orders came from</h2>
                  <button type="button" className="btn small" onClick={() => setAppsOpen(true)}>App commission</button>
                </div>
                <div className="tscroll">
                <table className="rtable">
                  <thead><tr><th>Channel</th><th className="r">Orders</th><th className="r">Sales</th><th className="r hide-sm">Commission</th><th className="r">You keep</th></tr></thead>
                  <tbody>
                    {cur.channels.map((c) => (
                      <tr key={c.channel}>
                        <td>{channelName(c.channel)}{c.commission > 0 && <div className="note show-sm num">−{m(c.commission)} fee</div>}</td>
                        <td className="r num">{c.orders}</td>
                        <td className="r num">{m(c.revenue)}</td>
                        <td className="r num hide-sm">{c.commission ? m(c.commission) : '—'}</td>
                        <td className="r num">{m(c.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </section>
              <section className="card">
                <h2 className="section-title">Days of the week</h2>
                <p className="note">Average sales on each day</p>
                <div className="cols" role="img" aria-label="Average sales by weekday">
                  {order.map((d) => (
                    <div className="col" key={d} title={`${WEEKDAYS[d]}: ${m(wdAvg[d])} on average`}>
                      <div className={`bar ${wdAvg[d] === wdMax ? 'top' : ''}`} style={{ height: `${(wdAvg[d] / wdMax) * 100}%` }} />
                      <small>{WEEKDAYS[d].slice(0, 3)}</small>
                    </div>
                  ))}
                </div>
              </section>
              </div>
            ) : (
              <section className="card">
                <div className="between">
                  <h2 className="section-title">Where orders came from</h2>
                  <button type="button" className="btn small" onClick={() => setAppsOpen(true)}>App commission</button>
                </div>
                <div className="tscroll">
                <table className="rtable">
                  <thead><tr><th>Channel</th><th className="r">Orders</th><th className="r">Sales</th><th className="r hide-sm">Commission</th><th className="r">You keep</th></tr></thead>
                  <tbody>
                    {cur.channels.map((c) => (
                      <tr key={c.channel}>
                        <td>{channelName(c.channel)}{c.commission > 0 && <div className="note show-sm num">−{m(c.commission)} fee</div>}</td>
                        <td className="r num">{c.orders}</td>
                        <td className="r num">{m(c.revenue)}</td>
                        <td className="r num hide-sm">{c.commission ? m(c.commission) : '—'}</td>
                        <td className="r num">{m(c.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </section>
            )}

            {insights.length > 0 && (
              <section className="group" aria-labelledby="insights-h">
                <h2 id="insights-h" className="group-header">What stands out</h2>
                <div className="list">
                  {insights.map((i) => (
                    <div key={i.id} className={`list-row insight ${i.tone}`}>
                      <span className="dot" aria-hidden="true" />
                      <p>{i.text}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )
      })()}
      {appsOpen && <DeliveryAppsSheet onClose={() => setAppsOpen(false)} />}
    </div>
  )
}

function Kpi({ label, value, prev, cur }: { label: string; value: string; prev?: number; cur?: number }) {
  const ch = prev && cur != null && prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null
  return (
    <div className="kpi">
      <span>{label}</span>
      <div className="kpi-value">
        <b>{value}</b>
        {ch != null && Math.abs(ch) >= 1 && (
          <span className={`pill ${ch > 0 ? 'good' : 'bad'}`}>{ch > 0 ? '▲' : '▼'} {Math.abs(ch)}%</span>
        )}
      </div>
    </div>
  )
}

function RankTable({ rows, by, m }: { rows: Ranked[]; by: 'qty' | 'revenue'; m: (n: number) => string }) {
  const max = Math.max(...rows.map((r) => (by === 'qty' ? r.qty : r.revenue)), 1)
  return (
    <table className="rtable">
      <thead><tr><th>#</th><th>Item</th><th className="barcol" style={{ width: '30%' }} /><th className="r">Sold</th><th className="r">Sales</th></tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r.id}>
            <td className="muted num">{i + 1}</td>
            <td>{r.name}</td>
            <td className="barcol"><div className="hbar" style={{ width: `${((by === 'qty' ? r.qty : r.revenue) / max) * 100}%` }} /></td>
            <td className="r num">{r.qty}</td>
            <td className="r num">{m(r.revenue)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
