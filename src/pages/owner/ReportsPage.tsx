import { ChevronRight, Download, TrendingDown, TrendingUp } from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type React from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ExpandPage } from '../../components/Expand'
import { StandOut } from '../../components/StandOut'
import { DETAILS, isDetail, ReportDetail, type DetailId } from './ReportDetail'
import { DeliveryAppsSheet } from '../../components/ShopSettings'
import { api } from '../../lib/api'
import { addDays, fmtDay, fmtHour, fmtHourRange, istDay, money, plural } from '../../lib/format'
import { buildReport, ordersToCsv, RANGES, rangeBounds, type RangeId } from '../../lib/reports'
import { channelName, isAppChannel, type Order } from '../../lib/types'
import { LOOKBACK, useShop } from '../../state/shop'

export function ReportsPage() {
  const { shop, items: menu, orders: live, log, toast } = useShop()
  const { view } = useParams()
  const nav = useNavigate()
  const loc = useLocation()
  const active: DetailId | null = isDetail(view) ? view : null
  const [shown, setShown] = useState<DetailId | null>(active)
  if (active && active !== shown) setShown(active)
  const openView = (id: DetailId) => {
    log('report_opened', { view: id, range })
    nav(`/app/reports/${id}`, { state: { fromReports: true } })
  }
  const closeView = () => {
    if ((loc.state as { fromReports?: boolean } | null)?.fromReports) nav(-1)
    else nav('/app/reports', { replace: true })
  }
  /** The whole card opens its page; buttons inside the card keep doing their own thing. */
  const card = (id: DetailId) => ({
    'data-expand': id,
    onClick: (e: React.MouseEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('button, a, input, select, label') && !t.closest('.panel-open')) return
      openView(id)
    },
  })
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
    return { cur, prev }
  }, [source, b.from, b.to, b.prev?.from, b.prev?.to, today])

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

  const glance = (cur: NonNullable<typeof data>['cur']): { label: string; value: string; note: string; view: DetailId }[] => {
    const peak = cur.hours.reduce((a, h, i) => (h.orders > cur.hours[a].orders ? i : a), 0)
    const t = cur.daily.find((d) => d.day === today)
    const pct = (a: number, b2: number) => (b2 ? Math.round((a / b2) * 100) : 0)
    return [
      { label: 'Items per order', value: (cur.orders ? cur.itemsSold / cur.orders : 0).toFixed(1), note: `${pct(cur.basket[0], cur.orders)}% are one item`, view: 'orders' },
      { label: 'With an extra', value: `${pct(cur.withExtras.orders, cur.orders)}%`, note: `of orders · ${m(cur.addonRevenue)}`, view: 'avg' },
      { label: 'Busiest hour', value: fmtHour(peak), note: `${pct(cur.hours[peak].orders, cur.orders)}% of orders`, view: 'hours' },
      ...(t ? [{ label: 'Cash today', value: m(t.cash), note: `UPI ${m(t.upi)}`, view: 'payments' as DetailId }] : []),
      { label: 'Voided', value: String(cur.voids.orders), note: cur.voids.orders ? m(cur.voids.value) : 'none', view: 'orders' },
    ]
  }
  const span = range === 'today' ? 'today' : range === 'month' ? 'this month' : range === 'all' ? 'all time' : `the last ${range} days`
  const periodWord = range === 'today' ? 'day' : range === '7' ? 'week' : range === 'all' ? 'stretch' : 'month'
  const fees = shop.channels
  const feeHint = [fees.zomato.fee ? `Zomato keeps ${fees.zomato.fee}%` : '', fees.swiggy.fee ? `Swiggy ${fees.swiggy.fee}%` : ''].filter(Boolean).join(' and ')

  return (
    <div className="stack">
      <div className="between">
        <div className="chips" role="group" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.id} type="button" className="chip" aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>
          ))}
        </div>
        <button type="button" className="btn" onClick={downloadCsv} disabled={!data?.cur.orders}><Download /> Download CSV</button>
      </div>

      {!data && <p className="empty">Loading…</p>}
      {data && !data.cur.orders && <div className="card empty">No orders in this period yet.</div>}
      {data && data.cur.orders > 0 && (() => {
        const { cur, prev } = data
        const ranked = [...cur.items].sort((x, y) => (sortBy === 'qty' ? y.qty - x.qty || y.revenue - x.revenue : y.revenue - x.revenue))
        const shown = showAll ? ranked : ranked.slice(0, 10)
        const topVal = Math.max(1, ...ranked.map((r) => (sortBy === 'qty' ? r.qty : r.revenue)))
        const maxDaily = Math.max(...cur.daily.map((d) => d.revenue), 1)
        const best = cur.daily.reduce((mx, d) => (d.revenue > mx.revenue ? d : mx), { day: '', revenue: -1, orders: 0 })
        const hourMax = Math.max(...cur.hours.map((h) => h.orders), 1)
        const peak = cur.hours.findIndex((h) => h.orders === hourMax)
        const hourFirst = cur.hours.findIndex((h) => h.orders > 0)
        const hourLast = 23 - [...cur.hours].reverse().findIndex((h) => h.orders > 0)
        const appSales = cur.channels.filter((c) => isAppChannel(c.channel)).reduce((s, c) => s + c.revenue, 0)
        const vs = prev ? `vs ${b.label}` : ''
        return (
          <>
            <div className="kpis">
              <Kpi label="Sales" value={m(cur.revenue)} prev={prev?.revenue} cur={cur.revenue} vs={vs} card={card('sales')} />
              <Kpi label="Orders" value={cur.orders.toLocaleString('en-IN')} prev={prev?.orders} cur={cur.orders} vs={vs} card={card('orders')} />
              <Kpi label="Average order" value={m(cur.avg)} prev={prev?.avg} cur={cur.avg} vs={vs} card={card('avg')} />
              <div className="kpi keep expandable" {...card('keep')}>
                <button type="button" className="panel-open eyebrow">You keep <ChevronRight /></button>
                <b className="num">{m(cur.net)}</b>
                <p className="kpi-foot num">
                  {cur.commission > 0 ? `after ${m(cur.commission)} delivery app commission`
                    : appSales > 0 ? <>App commission not set · <button type="button" onClick={() => setAppsOpen(true)}>Set it</button></>
                    : 'No delivery app orders in this period'}
                </p>
              </div>
            </div>

            <p className="note" style={{ marginTop: -8 }}>Tap any card to open it in full.</p>
            <div className="glance">
              {glance(cur).map((g) => (
                <button key={g.label} type="button" className="glance-item" onClick={() => openView(g.view)}>
                  <span className="eyebrow">{g.label}</span>
                  <b className="num">{g.value}</b>
                  <span className="num">{g.note}</span>
                </button>
              ))}
            </div>

            <StandOut cur={cur} prev={prev} span={span} spanBefore={b.label} periodWord={periodWord} today={today} currency={shop.currency} />

            {cur.dayCount > 1 && cur.daily.length > 1 && cur.daily.length <= 62 && (
              <section className="panel expandable" {...card('sales')}>
                <PanelTitle open title="Sales by day" hint={best.revenue > 0 ? `Best day: ${fmtDay(best.day, { weekday: 'long', day: 'numeric', month: 'short' })} · ${m(best.revenue)}` : 'No sales in this period yet'} />
                <div className="cols" role="img" aria-label="Sales by day">
                  {cur.daily.map((d, i) => {
                    const isToday = d.day === today
                    const top = d.day === best.day && d.revenue > 0
                    const n = cur.daily.length
                    return (
                      <div className="col" key={d.day} title={`${fmtDay(d.day)}: ${m(d.revenue)} · ${plural(d.orders, 'order')}`}>
                        {n <= 7 && <span className={`v num ${top ? 'top' : ''}`}>{m(d.revenue)}</span>}
                        <div className={`bar ${top ? 'top' : ''} ${isToday ? 'today' : ''}`} style={{ height: `${Math.max(2, (d.revenue / maxDaily) * 78)}%` }} />
                        <small className="num">
                          {n <= 7 ? (isToday ? 'Today' : fmtDay(d.day, { weekday: 'short' }))
                            : n <= 14 ? fmtDay(d.day, { day: 'numeric' })
                            : i % 5 === 0 || isToday ? fmtDay(d.day, { day: 'numeric' }) : ' '}
                        </small>
                      </div>
                    )
                  })}
                </div>
                {cur.to === today && <p className="chart-foot">The dashed bar is today, still in progress.</p>}
              </section>
            )}

            <div className="two">
              <section className="panel expandable" {...card('items')}>
                <PanelTitle
                  open
                  title="Best sellers"
                  hint="Extras are counted separately"
                  action={
                    <div className="chips" style={{ flexWrap: 'nowrap', gap: 6 }}>
                      <button type="button" className="chip sm" aria-pressed={sortBy === 'qty'} onClick={() => setSortBy('qty')}>By number</button>
                      <button type="button" className="chip sm" aria-pressed={sortBy === 'revenue'} onClick={() => setSortBy('revenue')}>By sales</button>
                    </div>
                  }
                />
                <ol className="rank">
                  {shown.map((r, i) => (
                    <li key={r.id}>
                      <span className="pos num">{i + 1}</span>
                      <div style={{ minWidth: 0 }}>
                        <div className="lbl"><span>{r.name}</span><span className="num">{sortBy === 'qty' ? m(r.revenue) : `${r.qty} sold`}</span></div>
                        <div className="track"><i style={{ width: `${((sortBy === 'qty' ? r.qty : r.revenue) / topVal) * 100}%` }} /></div>
                      </div>
                      <span className="val num">{sortBy === 'qty' ? r.qty : m(r.revenue)}</span>
                    </li>
                  ))}
                </ol>
                {ranked.length > 10 && (
                  <button type="button" className="btn ghost small" style={{ marginTop: 12 }} onClick={() => setShowAll(!showAll)}>{showAll ? 'Show top 10' : `Show all ${ranked.length}`}</button>
                )}
              </section>

              <div className="stack">
                <section className="panel expandable" {...card('hours')}>
                  <PanelTitle open title="Busy hours" hint={`Busiest: ${fmtHourRange(peak)} · ${Math.round((hourMax / cur.orders) * 100)}% of orders`} />
                  <div className="cols short" role="img" aria-label="Orders by hour">
                    {cur.hours.slice(hourFirst, hourLast + 1).map((h, i) => {
                      const hr = hourFirst + i
                      return (
                        <div className="col" key={hr} title={`${fmtHour(hr)}: ${plural(h.orders, 'order')}`}>
                          <div className={`bar ${hr === peak ? 'top' : ''}`} style={{ height: `${Math.max(3, (h.orders / hourMax) * 85)}%` }} />
                          <small className="num">{i % (hourLast - hourFirst > 9 ? 3 : 2) === 0 ? fmtHour(hr) : ' '}</small>
                        </div>
                      )
                    })}
                  </div>
                </section>

                <section className="panel expandable" {...card('payments')}>
                  <PanelTitle open title="Paid at the shop" hint="Counter, table and phone orders" />
                  <div className="tiles2">
                    <div className="mini"><span className="eyebrow">Cash</span><b className="num">{m(cur.payments.cash)}</b><span className="num">{plural(cur.payments.cashOrders, 'order')}</span></div>
                    <div className="mini"><span className="eyebrow">UPI</span><b className="num">{m(cur.payments.upi)}</b><span className="num">{plural(cur.payments.upiOrders, 'order')}</span></div>
                  </div>
                  {cur.payments.pendingOrders > 0 && <p className="note num" style={{ marginTop: 10 }}>Not paid yet: {plural(cur.payments.pendingOrders, 'order')} · {m(cur.payments.pending)}</p>}
                  {cur.addons.length > 0 && (
                    <>
                      <h3 style={{ marginTop: 24, marginBottom: 4, fontSize: '1.125rem' }}>Extras</h3>
                      <ul className="simple-list num">
                        {cur.addons.map((e) => (
                          <li key={e.id}><span style={{ fontWeight: 500 }}>{e.name}</span><span className="muted">{e.qty} sold · <b style={{ color: 'var(--ink)' }}>{m(e.revenue)}</b></span></li>
                        ))}
                      </ul>
                    </>
                  )}
                </section>
              </div>
            </div>

            <section className="panel expandable" {...card('channels')}>
              <PanelTitle
                open
                title="Where orders came from"
                hint={feeHint ? `${feeHint} of each order` : 'Set the delivery app commission to see what you keep'}
                action={<button type="button" className="btn small" onClick={() => setAppsOpen(true)}>App commission</button>}
              />
              <div className="tscroll">
                <table className="rtable num">
                  <thead><tr><th>Channel</th><th className="r">Orders</th><th className="r">Sales</th><th className="r hide-sm">App keeps</th><th className="r">You keep</th></tr></thead>
                  <tbody>
                    {cur.channels.map((c) => (
                      <tr key={c.channel}>
                        <td style={{ fontWeight: 500 }}>{channelName(c.channel)}{c.commission > 0 && <div className="note show-sm neg">− {m(c.commission)} to the app</div>}</td>
                        <td className="r">{c.orders}</td>
                        <td className="r">{m(c.revenue)}</td>
                        <td className={`r hide-sm ${c.commission ? 'neg' : 'muted'}`}>{c.commission ? `− ${m(c.commission)}` : '—'}</td>
                        <td className="r keep">{m(c.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )
      })()}
      {shown && data && data.cur.orders > 0 && (
        <ExpandPage
          key={shown}
          id={shown}
          title={DETAILS[shown]}
          eyebrow={`${RANGES.find((r) => r.id === range)?.label ?? ''} · ${fmtDay(b.from, { day: 'numeric', month: 'short' })}${b.from !== b.to ? ` to ${fmtDay(b.to, { day: 'numeric', month: 'short' })}` : ''}`}
          closing={active !== shown}
          onClose={closeView}
          onClosed={() => setShown(null)}
          toolbar={
            <div className="chips scroll" role="group" aria-label="Period">
              {RANGES.map((r) => <button key={r.id} type="button" className="chip sm" aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>)}
            </div>
          }
        >
          <ReportDetail view={shown} cur={data.cur} prev={data.prev} vsLabel={b.label} today={today} currency={shop.currency}
            menu={menu} fees={{ zomato: shop.channels.zomato.fee, swiggy: shop.channels.swiggy.fee }} onSetFees={() => setAppsOpen(true)} />
        </ExpandPage>
      )}
      {appsOpen && <DeliveryAppsSheet onClose={() => setAppsOpen(false)} />}
    </div>
  )
}

function PanelTitle({ title, hint, action, open }: { title: string; hint?: string; action?: ReactNode; open?: boolean }) {
  return (
    <div className="panel-title">
      <div style={{ minWidth: 0 }}>
        {open ? <h2><button type="button" className="panel-open">{title} <ChevronRight /></button></h2> : <h2>{title}</h2>}
        {hint && <p className="num">{hint}</p>}
      </div>
      {action}
    </div>
  )
}

function Kpi({ label, value, prev, cur, vs, card }: { label: string; value: string; prev?: number; cur?: number; vs?: string; card: { 'data-expand': string; onClick: (e: React.MouseEvent) => void } }) {
  const ch = prev && cur != null && prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null
  const Icon = ch != null && ch < 0 ? TrendingDown : TrendingUp
  return (
    <div className="kpi expandable" {...card}>
      <button type="button" className="panel-open eyebrow">{label} <ChevronRight /></button>
      <b className="num">{value}</b>
      <div className="kpi-foot">
        {ch != null && (
          <span className={`pill num ${ch >= 0 ? 'good' : 'down'}`}><Icon size={14} /> {Math.abs(ch)}%</span>
        )}
        {ch != null && <span className="hide-sm">{vs}</span>}
      </div>
    </div>
  )
}
