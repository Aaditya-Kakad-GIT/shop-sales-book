import { ChevronDown } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { fmtDay, fmtHour, fmtHourRange, money, plural, WEEKDAYS, weekdayOf } from '../../lib/format'
import type { Report } from '../../lib/reports'
import { channelName, isAppChannel, type Item } from '../../lib/types'

/* The full pages behind each Reports card. Same report, more of it: every figure here is
   computed from the orders already on the device, so nothing new has to be typed in. */

export type DetailId = 'sales' | 'orders' | 'avg' | 'keep' | 'items' | 'hours' | 'payments' | 'channels'
export const DETAILS: Record<DetailId, string> = {
  sales: 'Sales',
  orders: 'Orders',
  avg: 'Average order',
  keep: 'What you keep',
  items: 'Menu items',
  hours: 'Busy hours',
  payments: 'Day end: cash, UPI and apps',
  channels: 'Where orders came from',
}
export const isDetail = (v: string | undefined): v is DetailId => !!v && v in DETAILS

const share = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)
const change = (cur: number, prev?: number) => (prev && prev > 0 ? Math.round(((cur - prev) / prev) * 100) : null)

const DAYPARTS = [
  { name: 'Morning', note: 'before 12', from: 0, to: 12 },
  { name: 'Afternoon', note: '12 to 4', from: 12, to: 16 },
  { name: 'Evening', note: '4 to 8', from: 16, to: 20 },
  { name: 'Night', note: 'after 8', from: 20, to: 24 },
]

export interface DetailProps {
  view: DetailId
  cur: Report
  prev: Report | null
  vsLabel: string // "the previous 7 days"
  today: string
  currency: string
  menu: Item[]
  fees: { zomato: number; swiggy: number }
  onSetFees: () => void
}

export function ReportDetail(p: DetailProps) {
  switch (p.view) {
    case 'sales': return <Sales {...p} />
    case 'orders': return <Orders {...p} />
    case 'avg': return <Average {...p} />
    case 'keep': return <Keep {...p} />
    case 'items': return <Items {...p} />
    case 'hours': return <Hours {...p} />
    case 'payments': return <Payments {...p} />
    case 'channels': return <Channels {...p} />
  }
}

/* ---------- building blocks ---------- */

function Hero({ value, ch, vs, children }: { value: string; ch?: number | null; vs?: string; children?: ReactNode }) {
  return (
    <section className="xhero">
      <b className="num">{value}</b>
      <div className="row" style={{ gap: 8 }}>
        {ch != null && <span className={`pill num ${ch >= 0 ? 'good' : 'down'}`}>{ch >= 0 ? '▲' : '▼'} {Math.abs(ch)}%</span>}
        {ch != null && vs && <span className="note">vs {vs}</span>}
      </div>
      {children && <p className="xlead num">{children}</p>}
    </section>
  )
}

function Stats({ items }: { items: { label: string; value: string; note?: string }[] }) {
  return (
    <div className="xstats">
      {items.map((s) => (
        <div key={s.label} className="mini">
          <span className="eyebrow">{s.label}</span>
          <b className="num">{s.value}</b>
          {s.note && <span className="num">{s.note}</span>}
        </div>
      ))}
    </div>
  )
}

function Block({ title, hint, children }: { title: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel">
      <div className="panel-title">
        <div style={{ minWidth: 0 }}>
          <h2>{title}</h2>
          {hint && <p className="num">{hint}</p>}
        </div>
      </div>
      {children}
    </section>
  )
}

function BarRows({ rows, max }: { rows: { label: string; value: number; text: string; strong?: boolean; sub?: string }[]; max?: number }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value))
  return (
    <div className="xbars">
      {rows.map((r) => (
        <div key={r.label} className={`hrow ${r.strong ? 'strong' : ''}`}>
          <span title={r.label}>{r.label}{r.sub && <small> {r.sub}</small>}</span>
          <span className="t"><i style={{ width: `${Math.max(2, (r.value / top) * 100)}%` }} /></span>
          <span className="num">{r.text}</span>
        </div>
      ))}
    </div>
  )
}

/** Columns that scroll sideways when there are too many to fit, with every label kept. */
function Columns({ cols, height = 220, todayKey }: { cols: { key: string; label: string; value: number; title: string; top?: boolean }[]; height?: number; todayKey?: string }) {
  const max = Math.max(1, ...cols.map((c) => c.value))
  const every = cols.length > 12 ? 2 : 1
  return (
    <div className="xscroll no-drag">
      <div className="cols" style={{ height, minWidth: cols.length > 12 ? cols.length * 28 : undefined }} role="img" aria-label="Chart">
        {cols.map((c, i) => (
          <div className="col" key={c.key} title={c.title}>
            <div className={`bar ${c.top ? 'top' : ''} ${c.key === todayKey ? 'today' : ''}`} style={{ height: `${Math.max(2, (c.value / max) * 88)}%` }} />
            <small className="num">{i % every === 0 ? c.label : '\u00a0'}</small>
          </div>
        ))}
      </div>
    </div>
  )
}

function Table({ head, rows, right = [] }: { head: string[]; rows: ReactNode[][]; right?: number[] }) {
  return (
    <div className="tscroll no-drag">
      <table className="rtable num">
        <thead><tr>{head.map((h, i) => <th key={h} className={right.includes(i) ? 'r' : ''}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={right.includes(j) ? 'r' : ''}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  )
}

function Tip({ children }: { children: ReactNode }) {
  return <p className="xtip num">{children}</p>
}

const dayparts = (r: Report) =>
  DAYPARTS.map((d) => {
    const hs = r.hours.slice(d.from, d.to)
    return { ...d, orders: hs.reduce((s, h) => s + h.orders, 0), revenue: hs.reduce((s, h) => s + h.revenue, 0) }
  }).filter((d) => d.orders > 0)

/** Days that are over: today is left out of averages while it is still going. */
const fullDays = (r: Report, today: string) => r.daily.filter((d) => d.day !== today)

/* ---------- Sales ---------- */

function Sales({ cur, prev, vsLabel, today, currency }: DetailProps) {
  const m = (n: number) => money(Math.round(n), currency)
  const done = fullDays(cur, today)
  const base = done.length ? done : cur.daily
  const best = base.reduce((a, d) => (d.revenue > a.revenue ? d : a), base[0])
  const worst = base.filter((d) => d.orders > 0).reduce((a, d) => (d.revenue < a.revenue ? d : a), best)
  const perDay = base.length ? base.reduce((s, d) => s + d.revenue, 0) / base.length : cur.revenue
  const parts = dayparts(cur)
  const weekdays = [1, 2, 3, 4, 5, 6, 0].map((w) => {
    const ds = done.filter((d) => weekdayOf(d.day) === w)
    return { w, n: ds.length, avg: ds.length ? ds.reduce((s, d) => s + d.revenue, 0) / ds.length : 0, orders: ds.length ? ds.reduce((s, d) => s + d.orders, 0) / ds.length : 0 }
  }).filter((w) => w.n > 0)
  const bestWd = weekdays.reduce((a, w) => (w.avg > a.avg ? w : a), weekdays[0] ?? { w: 0, avg: 0, n: 0, orders: 0 })
  const hoursOpen = cur.hours.filter((h) => h.orders > 0).length

  return (
    <>
      <Hero value={m(cur.revenue)} ch={change(cur.revenue, prev?.revenue)} vs={vsLabel}>
        {plural(cur.orders, 'order')} · {m(cur.avg)} average order · {m(cur.addonRevenue)} from extras
      </Hero>
      <Stats items={[
        { label: 'A typical day', value: m(perDay), note: done.length !== cur.daily.length ? 'Today not counted yet' : `${base.length} days` },
        { label: 'Best day', value: best ? m(best.revenue) : '—', note: best ? fmtDay(best.day) : '' },
        { label: 'Slowest day', value: worst ? m(worst.revenue) : '—', note: worst ? fmtDay(worst.day) : '' },
        { label: 'Per open hour', value: m(hoursOpen ? cur.revenue / Math.max(1, cur.daily.length) / hoursOpen : 0), note: `about ${hoursOpen} hours a day with orders` },
      ]} />
      {cur.daily.length > 1 && (
        <Block title="Sales by day" hint={cur.to === today ? 'The dashed bar is today, still in progress' : undefined}>
          <Columns todayKey={today} cols={cur.daily.map((d) => ({
            key: d.day,
            label: cur.daily.length <= 7 ? fmtDay(d.day, { weekday: 'short' }) : fmtDay(d.day, { day: 'numeric' }),
            value: d.revenue,
            title: `${fmtDay(d.day)}: ${m(d.revenue)}`,
            top: d.day === best?.day,
          }))} />
        </Block>
      )}
      {parts.length > 1 && (
        <Block title="Morning, afternoon, evening" hint="Where the day's money comes from">
          <BarRows rows={parts.map((d) => ({ label: d.name, sub: d.note, value: d.revenue, text: `${m(d.revenue)} · ${share(d.revenue, cur.revenue)}%` }))} />
        </Block>
      )}
      {weekdays.length >= 3 && cur.dayCount >= 14 && (
        <Block title="A typical day of the week" hint={`${WEEKDAYS[bestWd.w]} is the strongest, at about ${m(bestWd.avg)}`}>
          <BarRows rows={weekdays.map((w) => ({ label: WEEKDAYS[w.w], value: w.avg, text: m(w.avg), strong: w.w === bestWd.w, sub: plural(w.n, 'day') }))} />
        </Block>
      )}
      <Block title="Day by day">
        <Table head={['Day', 'Orders', 'Average', 'Sales']} right={[1, 2, 3]}
          rows={[...cur.daily].reverse().map((d) => [
            d.day === today ? 'Today' : fmtDay(d.day, { weekday: 'short', day: 'numeric' }),
            d.orders,
            d.orders ? m(d.revenue / d.orders) : '—',
            <b key="s">{m(d.revenue)}</b>,
          ])} />
      </Block>
    </>
  )
}

/* ---------- Orders ---------- */

function Orders({ cur, prev, vsLabel, today, currency }: DetailProps) {
  const m = (n: number) => money(Math.round(n), currency)
  const done = fullDays(cur, today)
  const perDay = done.length ? done.reduce((s, d) => s + d.orders, 0) / done.length : cur.orders
  const ipo = cur.orders ? cur.itemsSold / cur.orders : 0
  const single = share(cur.basket[0], cur.orders)
  const top = cur.items[0]
  return (
    <>
      <Hero value={cur.orders.toLocaleString('en-IN')} ch={change(cur.orders, prev?.orders)} vs={vsLabel}>
        About {Math.round(perDay)} a day · {cur.itemsSold.toLocaleString('en-IN')} items sold
      </Hero>
      <Stats items={[
        { label: 'Items per order', value: ipo.toFixed(1), note: prev && prev.orders ? `was ${(prev.itemsSold / prev.orders).toFixed(1)}` : undefined },
        { label: 'With an extra', value: `${share(cur.withExtras.orders, cur.orders)}%`, note: plural(cur.withExtras.orders, 'order') },
        { label: 'Voided', value: String(cur.voids.orders), note: cur.voids.orders ? `worth ${m(cur.voids.value)}` : 'none' },
        { label: 'Orders a day', value: String(Math.round(perDay)), note: done.length !== cur.daily.length ? 'Today not counted yet' : undefined },
      ]} />
      <Block title="How big are orders?" hint="Items in each order, extras not counted">
        <BarRows rows={['1 item', '2 items', '3 items', '4 or more'].map((label, i) => ({ label, value: cur.basket[i], text: `${share(cur.basket[i], cur.orders)}%`, strong: i === 0 && single >= 40 }))} />
        {single >= 40 && top && <Tip>{single}% of orders are a single item. A small combo, like {top.name} with a snack, is the usual way to grow this.</Tip>}
      </Block>
      <Block title="Orders by channel">
        <BarRows rows={cur.channels.map((c, i) => ({ label: channelName(c.channel), value: c.orders, text: `${c.orders} · ${share(c.orders, cur.orders)}%`, strong: i === 0 }))} />
      </Block>
      {cur.tables.length > 0 && (
        <Block title="Tables" hint="Orders placed by scanning the table QR code">
          <Table head={['Table', 'Orders', 'Average', 'Sales']} right={[1, 2, 3]}
            rows={[...cur.tables].sort((a, b) => b.revenue - a.revenue).map((t) => [`Table ${t.table}`, t.orders, m(t.revenue / t.orders), <b key="s">{m(t.revenue)}</b>])} />
        </Block>
      )}
      {cur.voids.orders > 0 && (
        <Tip>{plural(cur.voids.orders, 'order')} worth {m(cur.voids.value)} {cur.voids.orders === 1 ? 'was' : 'were'} voided in this period. That is {share(cur.voids.orders, cur.orders + cur.voids.orders)}% of all orders. Billing apps show voids to owners because an order voided after the money is taken is an easy way for cash to go missing.</Tip>
      )}
    </>
  )
}

/* ---------- Average order ---------- */

function Average({ cur, prev, vsLabel, currency }: DetailProps) {
  const m = (n: number) => money(Math.round(n), currency)
  const withX = cur.withExtras.orders ? cur.withExtras.revenue / cur.withExtras.orders : 0
  const without = cur.orders - cur.withExtras.orders ? (cur.revenue - cur.withExtras.revenue) / (cur.orders - cur.withExtras.orders) : 0
  const parts = dayparts(cur)
  const chans = cur.channels.filter((c) => c.orders > 0).map((c) => ({ c, avg: c.revenue / c.orders })).sort((a, b) => b.avg - a.avg)
  return (
    <>
      <Hero value={m(cur.avg)} ch={change(cur.avg, prev?.avg)} vs={vsLabel}>
        Each order brings in {m(cur.avg)} on average, with {(cur.orders ? cur.itemsSold / cur.orders : 0).toFixed(1)} items in it.
      </Hero>
      {withX > 0 && without > 0 && (
        <Block title="Extras raise the bill" hint={`Orders with an extra average ${m(withX - without)} more`}>
          <BarRows rows={[
            { label: 'With an extra', value: withX, text: m(withX), strong: true },
            { label: 'Without', value: without, text: m(without) },
          ]} />
          <Tip>{share(cur.withExtras.orders, cur.orders)}% of orders have an extra. Offering one at the counter ("extra cheese?") is the cheapest way to lift the average.</Tip>
        </Block>
      )}
      <Block title="By channel">
        <BarRows rows={chans.map((x, i) => ({ label: channelName(x.c.channel), value: x.avg, text: m(x.avg), strong: i === 0 }))} />
      </Block>
      {parts.length > 1 && (
        <Block title="By time of day">
          <BarRows rows={parts.map((d) => ({ label: d.name, sub: d.note, value: d.revenue / d.orders, text: m(d.revenue / d.orders) }))} />
        </Block>
      )}
      {cur.daily.length > 1 && (
        <Block title="Day by day">
          <Columns cols={cur.daily.map((d) => ({
            key: d.day,
            label: cur.daily.length <= 7 ? fmtDay(d.day, { weekday: 'short' }) : fmtDay(d.day, { day: 'numeric' }),
            value: d.orders ? d.revenue / d.orders : 0,
            title: `${fmtDay(d.day)}: ${d.orders ? m(d.revenue / d.orders) : 'no orders'}`,
          }))} height={160} />
        </Block>
      )}
    </>
  )
}

/* ---------- What you keep ---------- */

function Keep({ cur, prev, vsLabel, currency, fees, onSetFees }: DetailProps) {
  const m = (n: number) => money(Math.round(n), currency)
  const apps = cur.channels.filter((c) => isAppChannel(c.channel))
  const perDay = cur.commission / Math.max(1, cur.dayCount)
  return (
    <>
      <Hero value={m(cur.net)} ch={change(cur.net, prev?.net)} vs={vsLabel}>
        Out of {m(cur.revenue)} in sales, after {m(cur.commission)} delivery app commission.
      </Hero>
      {!fees.zomato && !fees.swiggy && apps.length > 0 && (
        <div className="banner">Commission isn't set, so apps look as good as the counter. <button type="button" className="btn small" onClick={onSetFees}>Set it</button></div>
      )}
      <Block title="Out of every ₹100" hint="What reaches you from each channel">
        <BarRows max={100} rows={cur.channels.map((c) => {
          const k = c.revenue ? Math.round((c.net / c.revenue) * 100) : 100
          return { label: channelName(c.channel), value: k, text: `${currency}${k}`, strong: !isAppChannel(c.channel) }
        })} />
      </Block>
      <Block title="By channel">
        <Table head={['Channel', 'Sales', 'Commission', 'You keep']} right={[1, 2, 3]}
          rows={cur.channels.map((c) => [channelName(c.channel), m(c.revenue), c.commission ? <span key="c" className="neg">− {m(c.commission)}</span> : '—', <b key="k">{m(c.net)}</b>])} />
        <div className="row" style={{ marginTop: 12 }}><button type="button" className="btn small" onClick={onSetFees}>Change app commission</button></div>
      </Block>
      {cur.commission > 0 && (
        <Tip>Commission comes to about {m(perDay)} a day. Regulars who order on the apps could get a small discount for calling or WhatsApping you instead: you keep the full price on those.</Tip>
      )}
    </>
  )
}

/* ---------- Menu items ---------- */

function Items({ cur, prev, vsLabel, currency, menu }: DetailProps) {
  const m = (n: number) => money(Math.round(n), currency)
  const [sort, setSort] = useState<'qty' | 'revenue' | 'up' | 'down'>('qty')
  const [open, setOpen] = useState<string | null>(null)
  const before = new Map(prev?.items.map((i) => [i.id, i.qty]) ?? [])
  const diff = (id: string, qty: number) => (prev ? qty - (before.get(id) ?? 0) : 0)
  const rows = [...cur.items].sort((a, b) =>
    sort === 'qty' ? b.qty - a.qty : sort === 'revenue' ? b.revenue - a.revenue : sort === 'up' ? diff(b.id, b.qty) - diff(a.id, a.qty) : diff(a.id, a.qty) - diff(b.id, b.qty))
  const sold = new Set(cur.items.map((i) => i.id))
  const idle = menu.filter((i) => !i.is_addon && i.visible && !sold.has(i.id))
  const units = cur.itemsSold
  const days = cur.daily.map((d) => d.day)

  return (
    <>
      <Hero value={`${units.toLocaleString('en-IN')} sold`}>
        {cur.items.length} different items · {m(cur.revenue - cur.addonRevenue)} from items, {m(cur.addonRevenue)} from extras
      </Hero>
      <div className="chips scroll no-drag" role="group" aria-label="Sort">
        {([['qty', 'Most sold'], ['revenue', 'Most sales'], ...(prev ? [['up', 'Rising'], ['down', 'Falling']] : [])] as [typeof sort, string][]).map(([k, l]) => (
          <button key={k} type="button" className="chip sm" aria-pressed={sort === k} onClick={() => setSort(k)}>{l}</button>
        ))}
      </div>
      <section className="list xitems">
        {rows.map((r, i) => {
          const st = cur.itemStats[r.id]
          const d = diff(r.id, r.qty)
          const peak = st ? st.hours.indexOf(Math.max(...st.hours)) : 0
          const isOpen = open === r.id
          return (
            <div key={r.id} className={`xitem ${isOpen ? 'open' : ''}`}>
              <button type="button" className="xitem-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)}>
                <span className="pos num">{i + 1}</span>
                <span className="nm">{r.name}<small className="num">{share(r.qty, units)}% of items · {m(r.revenue)}</small></span>
                {prev && d !== 0 && <span className={`pill num ${d > 0 ? 'good' : 'down'}`}>{d > 0 ? '▲' : '▼'} {Math.abs(d)}</span>}
                <b className="num">{r.qty}</b>
                <ChevronDown className="chev" />
              </button>
              {isOpen && st && (
                <div className="xitem-more">
                  {days.length > 1 && (
                    <Columns height={110} cols={days.map((day) => ({ key: day, label: days.length <= 7 ? fmtDay(day, { weekday: 'short' }) : fmtDay(day, { day: 'numeric' }), value: st.days[day] ?? 0, title: `${fmtDay(day)}: ${st.days[day] ?? 0} sold` }))} />
                  )}
                  <dl className="xfacts num">
                    <div><dt>Busiest hour</dt><dd>{fmtHourRange(peak)}</dd></div>
                    <div><dt>A day, on average</dt><dd>{(r.qty / Math.max(1, cur.dayCount)).toFixed(1)}</dd></div>
                    <div><dt>With an extra</dt><dd>{share(st.withExtras, r.qty)}%</dd></div>
                    {prev && <div><dt>{vsLabel ? `In ${vsLabel}` : 'Before'}</dt><dd>{before.get(r.id) ?? 0} sold</dd></div>}
                  </dl>
                  {st.variants.length > 0 && (
                    <BarRows rows={st.variants.map((v, j) => ({ label: v.name, value: v.qty, text: `${v.qty} · ${share(v.qty, r.qty)}%`, strong: j === 0 }))} />
                  )}
                </div>
              )}
            </div>
          )
        })}
      </section>
      {cur.pairs.length > 0 && (
        <Block title="Often ordered together" hint="Good candidates for a combo price">
          <BarRows rows={cur.pairs.map((p, i) => ({ label: `${p.a} + ${p.b}`, value: p.orders, text: plural(p.orders, 'order'), strong: i === 0 }))} />
        </Block>
      )}
      {cur.addons.length > 0 && (
        <Block title="Extras">
          <Table head={['Extra', 'Added', 'Sales']} right={[1, 2]} rows={cur.addons.map((a) => [a.name, `${a.qty}×`, <b key="s">{m(a.revenue)}</b>])} />
        </Block>
      )}
      {idle.length > 0 && (
        <Block title="Not sold in this period" hint="On the menu, but nobody ordered them">
          <p className="chips">{idle.map((i) => <span key={i.id} className="pill">{i.name}</span>)}</p>
          <Tip>Items that never sell still take space on the menu and stock in the kitchen. Try a combo, a better spot on the menu, or take them off for a while.</Tip>
        </Block>
      )}
    </>
  )
}

/* ---------- Busy hours ---------- */

function Hours({ cur, currency }: DetailProps) {
  const m = (n: number) => money(Math.round(n), currency)
  const [by, setBy] = useState<'orders' | 'revenue'>('orders')
  const first = cur.hours.findIndex((h) => h.orders > 0)
  const last = 23 - [...cur.hours].reverse().findIndex((h) => h.orders > 0)
  if (first < 0) return <p className="empty">No orders in this period.</p>
  const span = cur.hours.slice(first, last + 1).map((h, i) => ({ ...h, h: first + i }))
  const peak = span.reduce((a, h) => (h[by] > a[by] ? h : a), span[0])
  const gridMax = Math.max(1, ...cur.grid.flat())
  const parts = dayparts(cur)
  return (
    <>
      <Hero value={fmtHourRange(peak.h)}>
        The busiest hour, with {share(peak.orders, cur.orders)}% of orders. Orders come in from {fmtHour(first)} to {fmtHour((last + 1) % 24)}.
      </Hero>
      <div className="chips no-drag" role="group" aria-label="Show">
        <button type="button" className="chip sm" aria-pressed={by === 'orders'} onClick={() => setBy('orders')}>Orders</button>
        <button type="button" className="chip sm" aria-pressed={by === 'revenue'} onClick={() => setBy('revenue')}>Sales</button>
      </div>
      <Block title={by === 'orders' ? 'Orders by hour' : 'Sales by hour'}>
        <Columns cols={span.map((h) => ({ key: String(h.h), label: fmtHour(h.h), value: h[by], title: `${fmtHourRange(h.h)}: ${by === 'orders' ? plural(h.orders, 'order') : m(h.revenue)}`, top: h.h === peak.h }))} />
      </Block>
      {cur.dayCount >= 7 && (
        <Block title="Day and hour" hint="Darker means more orders. Plan staff and prep around the dark patches.">
          <div className="xscroll no-drag">
            <table className="heatgrid num" style={{ minWidth: span.length * 30 + 48 }}>
              <thead><tr><th />{span.map((h) => <th key={h.h}>{h.h % 2 === first % 2 ? fmtHour(h.h) : ''}</th>)}</tr></thead>
              <tbody>
                {[1, 2, 3, 4, 5, 6, 0].map((w) => (
                  <tr key={w}>
                    <th>{WEEKDAYS[w].slice(0, 3)}</th>
                    {span.map((h) => {
                      const n = cur.grid[w][h.h]
                      return <td key={h.h} title={`${WEEKDAYS[w]} ${fmtHourRange(h.h)}: ${plural(n, 'order')}`}><i style={{ opacity: n ? 0.1 + 0.9 * (n / gridMax) : 0 }} /></td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Block>
      )}
      {parts.length > 1 && (
        <Block title="Morning, afternoon, evening">
          <Table head={['Part of day', 'Orders', 'Average', 'Sales']} right={[1, 2, 3]}
            rows={parts.map((d) => [<span key="n">{d.name} <small className="muted">{d.note}</small></span>, `${d.orders} · ${share(d.orders, cur.orders)}%`, m(d.revenue / d.orders), <b key="s">{m(d.revenue)}</b>])} />
        </Block>
      )}
      <Block title="Hour by hour">
        <Table head={['Hour', 'Orders', 'Share', 'Average', 'Sales']} right={[1, 2, 3, 4]}
          rows={span.filter((h) => h.orders).map((h) => [fmtHourRange(h.h), h.orders, `${share(h.orders, cur.orders)}%`, m(h.revenue / h.orders), <b key="s">{m(h.revenue)}</b>])} />
      </Block>
    </>
  )
}

/* ---------- Day end: cash, UPI and apps ---------- */

function Payments({ cur, today, currency }: DetailProps) {
  const m = (n: number) => money(Math.round(n), currency)
  const t = cur.daily.find((d) => d.day === today)
  const sum = (k: 'cash' | 'upi' | 'app' | 'pending') => cur.daily.reduce((s, d) => s + d[k], 0)
  const parts = [
    { k: 'cash', label: 'Cash', v: sum('cash'), tone: 'tone-1' },
    { k: 'upi', label: 'UPI', v: sum('upi'), tone: 'tone-2' },
    { k: 'app', label: 'Delivery apps', v: sum('app'), tone: 'tone-3' },
    { k: 'pending', label: 'Not paid yet', v: sum('pending'), tone: 'tone-4' },
  ].filter((x) => x.v > 0)
  const total = parts.reduce((s, x) => s + x.v, 0)
  return (
    <>
      {t ? (
        <section className="xhero">
          <p className="eyebrow">Cash drawer today</p>
          <b className="num">{m(t.cash)}</b>
          <p className="xlead num">should be in the drawer from today's cash orders, on top of the change you started with. UPI today: {m(t.upi)}. Apps: {m(t.app)}, paid out by the apps later.{t.pending ? ` Still to collect: ${m(t.pending)}.` : ''}</p>
        </section>
      ) : (
        <Hero value={m(sum('cash'))}>in cash over this period</Hero>
      )}
      <Block title="How money came in">
        <div className="split" role="img" aria-label="Payment split">
          {parts.map((x) => <span key={x.k} className={x.tone} style={{ width: `${(x.v / total) * 100}%` }} />)}
        </div>
        <ul className="legend">
          {parts.map((x) => <li key={x.k}><i className={x.tone} /><span>{x.label}</span><b className="num">{m(x.v)} · {share(x.v, total)}%</b></li>)}
        </ul>
      </Block>
      <Block title="Day by day" hint="Match the cash column with the drawer each night">
        <Table head={['Day', 'Cash', 'UPI', 'Apps', ...(sum('pending') ? ['Unpaid'] : []), 'Total']} right={[1, 2, 3, 4, 5]}
          rows={[...cur.daily].reverse().filter((d) => d.orders).map((d) => [
            d.day === today ? 'Today' : fmtDay(d.day, { weekday: 'short', day: 'numeric' }),
            m(d.cash), m(d.upi), m(d.app),
            ...(sum('pending') ? [d.pending ? <span key="p" className="neg">{m(d.pending)}</span> : '—'] : []),
            <b key="t">{m(d.revenue)}</b>,
          ])} />
      </Block>
      {cur.voids.orders > 0 && <Tip>{plural(cur.voids.orders, 'voided order')} ({m(cur.voids.value)}) are left out of these totals. If the drawer is short, check those first.</Tip>}
    </>
  )
}

/* ---------- Channels ---------- */

function Channels({ cur, prev, vsLabel, currency, onSetFees }: DetailProps) {
  const m = (n: number) => money(Math.round(n), currency)
  const before = new Map(prev?.channels.map((c) => [c.channel, c]) ?? [])
  return (
    <>
      <Hero value={`${cur.channels.length} channels`}>
        {cur.channels[0] ? `${channelName(cur.channels[0].channel)} brings the most: ${share(cur.channels[0].revenue, cur.revenue)}% of sales.` : ''}
      </Hero>
      <div className="xcards">
        {cur.channels.map((c) => {
          const ch = change(c.revenue, before.get(c.channel)?.revenue)
          return (
            <section key={c.channel} className="panel xchan">
              <div className="between">
                <h2>{channelName(c.channel)}</h2>
                {ch != null && <span className={`pill num ${ch >= 0 ? 'good' : 'down'}`}>{ch >= 0 ? '▲' : '▼'} {Math.abs(ch)}%</span>}
              </div>
              <b className="num xbig">{m(c.revenue)}</b>
              <dl className="xfacts num">
                <div><dt>Share of sales</dt><dd>{share(c.revenue, cur.revenue)}%</dd></div>
                <div><dt>Orders</dt><dd>{c.orders}</dd></div>
                <div><dt>Average order</dt><dd>{m(c.revenue / c.orders)}</dd></div>
                <div><dt>You keep</dt><dd>{m(c.net)}{c.commission ? <small className="neg"> (− {m(c.commission)})</small> : null}</dd></div>
              </dl>
            </section>
          )
        })}
      </div>
      {prev && <p className="note">Changes are against {vsLabel}.</p>}
      <div className="row"><button type="button" className="btn small" onClick={onSetFees}>App commission</button></div>
    </>
  )
}
