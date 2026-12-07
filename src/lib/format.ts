// Formatting and India-time date helpers. All "days" in the app are calendar days in India time.

const TZ = 'Asia/Kolkata'

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' })
const timeFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })

/** YYYY-MM-DD for a moment, in India time. */
export const istDay = (d: Date | string = new Date()) => dayFmt.format(typeof d === 'string' ? new Date(d) : d)
/** Hour of day 0–23 in India time. */
export const istHour = (d: Date | string) => Number(hourFmt.format(typeof d === 'string' ? new Date(d) : d)) % 24
export const fmtTime = (d: string) => timeFmt.format(new Date(d))

const parseDay = (k: string) => {
  const [y, m, d] = k.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
/** 0 = Sunday … 6 = Saturday for a YYYY-MM-DD day. */
export const weekdayOf = (k: string) => parseDay(k).getUTCDay()
export const addDays = (k: string, n: number) => {
  const d = parseDay(k)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
export const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 864e5)
export const fmtDay = (k: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  parseDay(k).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' })

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

export const fmtHour = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`
export const fmtHourRange = (h: number) => `${fmtHour(h)}–${fmtHour((h + 1) % 24)}`

export const round2 = (n: number) => Math.round(n * 100) / 100

export function money(n: number, currency = '₹') {
  return currency + Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })
}

export const plural = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`

export const pct = (n: number) => `${Math.round(n)}%`

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

export const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })
