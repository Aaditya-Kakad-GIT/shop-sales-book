import type { ReactNode } from 'react'
import { fmtHour, money, WEEKDAYS, weekdayOf } from '../lib/format'
import type { Report } from '../lib/reports'
import { channelName, isAppChannel } from '../lib/types'

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0)
const hr = (h: number) => fmtHour(((h % 24) + 24) % 24)
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0]

/** One finding: a label, the headline figure, a plain sentence, then a small picture of the data. */
function Note({ label, figure, children, visual }: { label: string; figure: ReactNode; children: ReactNode; visual: ReactNode }) {
  return (
    <article className="snote">
      <p className="eyebrow">{label}</p>
      <p className="fig">{figure}</p>
      <p className="txt num">{children}</p>
      <div className="vis">{visual}</div>
    </article>
  )
}

function Row({ label, value, width, strong }: { label: string; value: string; width: number; strong?: boolean }) {
  return (
    <div className={`hrow ${strong ? 'strong' : ''}`}>
      <span>{label}</span>
      <span className="t"><i style={{ width: `${Math.max(2, width)}%` }} /></span>
      <span className="num">{value}</span>
    </div>
  )
}

/**
 * "What stands out": a headline sentence and a handful of findings, each with its figure and a
 * small chart. Built from the same report as the rest of the page, so the numbers always agree.
 */
export function StandOut({ cur, prev, span, spanBefore, periodWord, today, currency }: {
  cur: Report
  prev: Report | null
  span: string // "the last 7 days"
  spanBefore: string // "the previous 7 days"
  periodWord: string // "week"
  today: string
  currency: string
}) {
  if (!cur.orders) return null
  const m = (n: number) => money(Math.round(n), currency)
  const days = cur.dayCount

  const change = prev && prev.revenue > 0 ? Math.round(((cur.revenue - prev.revenue) / prev.revenue) * 100) : null

  const totalQty = cur.items.reduce((s, i) => s + i.qty, 0)
  const top = cur.items[0]
  const slow = cur.items.length > 3 ? cur.items[cur.items.length - 1] : undefined
  const segments = [
    ...cur.items.slice(0, 3).map((i, n) => ({ name: i.name, qty: i.qty, tone: `tone-${n + 1}` })),
    { name: 'The rest of the menu', qty: cur.items.slice(3).reduce((s, i) => s + i.qty, 0), tone: 'tone-4' },
  ].filter((s) => s.qty > 0)

  // The rush: the three hours in a row with the most orders.
  const hours = cur.hours.map((h) => h.orders)
  const firstHour = Math.max(0, hours.findIndex((n) => n > 0))
  const lastHour = hours.reduce((mx, n, h) => (n > 0 ? h : mx), firstHour)
  const maxHour = Math.max(1, ...hours)
  const peak = hours.indexOf(Math.max(...hours))
  let rushStart = firstHour
  let rushOrders = -1
  for (let h = 0; h <= 21; h++) {
    const n = hours[h] + hours[h + 1] + hours[h + 2]
    if (n > rushOrders) [rushStart, rushOrders] = [h, n]
  }

  // A typical Monday, Tuesday…: today's unfinished day is left out.
  const todayRev = cur.to === today ? cur.daily.find((d) => d.day === today)?.revenue ?? 0 : 0
  const todayWd = weekdayOf(today)
  const week = MON_FIRST.map((d) => {
    const w = cur.weekdays[d]
    const isToday = cur.to === today && d === todayWd
    const n = isToday ? w.days - 1 : w.days
    const total = isToday ? w.revenue - todayRev : w.revenue
    return { name: WEEKDAYS[d], avg: n > 0 ? total / n : 0, counted: n > 0 }
  })
  const bestDay = week.reduce((mx, w) => (w.avg > mx.avg ? w : mx), { name: '', avg: -1, counted: false })
  const quiet = week.filter((w) => w.avg > 0).reduce((mn, w) => (w.avg < mn.avg ? w : mn), { name: '', avg: Infinity, counted: false })
  const maxAvgDay = Math.max(1, ...week.map((w) => w.avg))
  const showWeek = days >= 7 && bestDay.avg > 0

  const appRows = cur.channels.filter((c) => isAppChannel(c.channel))
  const appSales = appRows.reduce((s, c) => s + c.revenue, 0)
  const appKept = appRows.reduce((s, c) => s + c.net, 0)
  const keptPer100 = appSales ? Math.round((appKept / appSales) * 100) : 0

  const spend = cur.channels.filter((c) => c.orders > 0).map((c) => ({ c: c.channel, avg: c.revenue / c.orders })).sort((a, b) => b.avg - a.avg)
  const maxAvgChannel = Math.max(1, ...spend.map((c) => c.avg))

  const paidAtShop = cur.payments.cashOrders + cur.payments.upiOrders
  const topExtra = cur.addons[0]

  const headline =
    (change === null ? 'Here is the shape of your sales' : change >= 0 ? `A stronger ${periodWord}` : `A slower ${periodWord}`) +
    (top ? `, ${change !== null && change < 0 ? 'still led' : 'led'} by ${top.name} and the ${hr(peak)} rush.` : '.')

  return (
    <section aria-labelledby="stand-out" className="standout">
      <p className="eyebrow">What stands out · {span}</p>
      <h2 id="stand-out">{headline}</h2>

      <div className="notes">
        <Note
          label="Compared with before"
          figure={change === null ? m(cur.revenue) : `${change >= 0 ? '+' : '−'}${Math.abs(change)}%`}
          visual={
            <div>
              <Row label={days === 1 ? 'Today' : `These ${days} days`} value={m(cur.revenue)} width={(cur.revenue / Math.max(cur.revenue, prev?.revenue ?? 0, 1)) * 100} strong />
              {prev && prev.revenue > 0 && <Row label="Before" value={m(prev.revenue)} width={(prev.revenue / Math.max(cur.revenue, prev.revenue, 1)) * 100} />}
            </div>
          }
        >
          {change === null
            ? 'Not enough earlier history to compare with yet.'
            : `${m(Math.abs(cur.revenue - prev!.revenue))} ${cur.revenue >= prev!.revenue ? 'more' : 'less'} than ${spanBefore}.`}
        </Note>

        {top && (
          <Note
            label="Star of the menu"
            figure={top.name}
            visual={
              <>
                <div className="split" role="img" aria-label="Share of items sold">
                  {segments.map((s) => <span key={s.name} className={s.tone} style={{ width: `${(s.qty / totalQty) * 100}%` }} />)}
                </div>
                <ul className="legend">
                  {segments.map((s) => (
                    <li key={s.name}>
                      <i className={s.tone} />
                      <span>{s.name}</span>
                      <b className="num">{pct(s.qty, totalQty)}%</b>
                    </li>
                  ))}
                </ul>
              </>
            }
          >
            {pct(top.qty, totalQty)}% of everything sold, about {Math.max(1, Math.round(top.qty / days))} a day.
          </Note>
        )}

        <Note
          label="The rush"
          figure={`${hr(rushStart)} to ${hr(rushStart + 3)}`}
          visual={
            <div role="img" aria-label="Orders through the day">
              <div className="heat">
                {hours.slice(firstHour, lastHour + 1).map((n, i) => {
                  const h = firstHour + i
                  const inRush = h >= rushStart && h < rushStart + 3
                  return (
                    <div key={h} title={`${hr(h)}: ${n} orders`}>
                      <div className="cell"><i style={{ opacity: 0.12 + 0.88 * (n / maxHour) }} /></div>
                      <div className={`rush ${inRush ? 'on' : ''}`} />
                    </div>
                  )
                })}
              </div>
              <div className="heat-foot num">
                <span>{hr(firstHour)}</span>
                <span>Darker means busier</span>
                <span>{hr(lastHour + 1)}</span>
              </div>
            </div>
          }
        >
          {pct(rushOrders, cur.orders)}% of orders arrive in these three hours. The single busiest hour starts at {hr(peak)}.
        </Note>

        {showWeek && (
          <Note
            label="Best day of the week"
            figure={bestDay.name}
            visual={
              <div className="wk" role="img" aria-label="Typical sales by weekday">
                {week.map((w) => (
                  <div key={w.name} title={`${w.name}: ${m(w.avg)}`}>
                    {w.counted
                      ? <div className={`bar ${w.name === bestDay.name ? 'top' : ''}`} style={{ height: `${Math.max(3, (w.avg / maxAvgDay) * 80)}%` }} />
                      : <div className="bar pending" style={{ height: '40%' }} title="Today, still in progress" />}
                    <small className={w.name === bestDay.name ? 'top' : ''}>{w.name.slice(0, 3)}</small>
                  </div>
                ))}
              </div>
            }
          >
            {m(bestDay.avg)} on a typical {bestDay.name}
            {quiet.name && quiet.name !== bestDay.name ? `, against ${m(quiet.avg)} on ${quiet.name}, the quietest.` : '.'}
            {week.some((w) => !w.counted) ? ' The dashed day is today, not counted yet.' : ''}
          </Note>
        )}

        {appSales > 0 && cur.commission > 0 && (
          <Note
            label="Delivery apps"
            figure={`${currency}${keptPer100} of every ${currency}100`}
            visual={
              <>
                <div className="split" role="img" aria-label="App sales split">
                  <span className="tone-1" style={{ width: `${keptPer100}%` }} />
                  <span className="tone-3" style={{ flex: 1 }} />
                </div>
                <div className="between num" style={{ marginTop: 8, fontSize: '0.875rem' }}>
                  <span><b>{m(appKept)}</b> reaches you</span>
                  <span className="muted">{m(appSales - appKept)} to the apps</span>
                </div>
              </>
            }
          >
            is what you keep from {appRows.map((c) => channelName(c.channel)).join(' and ')} orders. They bring {pct(appSales, cur.revenue)}% of your sales.
          </Note>
        )}

        {spend.length > 1 && (
          <Note
            label="Who spends the most"
            figure={`${channelName(spend[0].c)} orders`}
            visual={
              <div>
                {spend.map((c, i) => (
                  <Row key={c.c} label={channelName(c.c)} value={m(c.avg)} width={(c.avg / maxAvgChannel) * 100} strong={i === 0} />
                ))}
              </div>
            }
          >
            {m(spend[0].avg)} on average per order, {m(spend[0].avg - spend[spend.length - 1].avg)} more than {channelName(spend[spend.length - 1].c)}.
          </Note>
        )}
      </div>

      {(slow || topExtra || paidAtShop > 0) && (
        <div className="also">
          <p className="eyebrow">Also worth knowing</p>
          <dl className="num">
            {slow && (
              <div>
                <dt>Slowest seller</dt>
                <dd>{slow.name}: only {slow.qty} sold in {span}. A combo with {top?.name ?? 'a best seller'} could help it move.</dd>
              </div>
            )}
            {topExtra && (
              <div>
                <dt>Extras add up</dt>
                <dd>Extras brought in {m(cur.addonRevenue)}. {topExtra.name} is asked for most ({topExtra.qty} times).</dd>
              </div>
            )}
            {paidAtShop > 0 && (
              <div>
                <dt>Cash or UPI</dt>
                <dd>{pct(cur.payments.upiOrders, paidAtShop)}% of orders paid at the shop use UPI, {100 - pct(cur.payments.upiOrders, paidAtShop)}% pay cash.</dd>
              </div>
            )}
          </dl>
        </div>
      )}
    </section>
  )
}
