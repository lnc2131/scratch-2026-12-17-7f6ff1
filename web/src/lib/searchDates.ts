// Date phrases typed into search become a sent_at range (behavior-spec §5.1).
import { fromZonedFields, zonedFields } from './format'

export interface DateFilter {
  from: Date
  to: Date
  weekday?: number
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

function startOfDay(tz: string, now: Date, offsetDays = 0) {
  const f = zonedFields(now.toISOString(), tz)
  const base = fromZonedFields({ ...f, hour: 0, minute: 0 }, tz)
  return new Date(base.getTime() + offsetDays * 86400000)
}

const monthIndex = (w: string) => MONTHS.indexOf(w.slice(0, 3).toLowerCase())

/** Returns a range when the whole query is a date phrase, else null. */
export function parseDatePhrase(raw: string, tz: string, now = new Date()): DateFilter | null {
  const q = raw.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!q) return null
  const today = startOfDay(tz, now)
  const tomorrow = startOfDay(tz, now, 1)
  if (q === 'today') return { from: today, to: tomorrow }
  if (q === 'yesterday') return { from: startOfDay(tz, now, -1), to: today }
  if (q === 'this week' || q === 'last 7 days') return { from: startOfDay(tz, now, -6), to: tomorrow }
  if (q === 'this month' || q === 'last month' || q === 'last 30 days') return { from: startOfDay(tz, now, -29), to: tomorrow }
  if (q === 'this year') {
    const y = zonedFields(now.toISOString(), tz).year
    return { from: fromZonedFields({ year: y, month: 1, day: 1, hour: 0, minute: 0 }, tz), to: tomorrow }
  }
  const wd = WEEKDAYS.indexOf(q)
  if (wd >= 0) return { from: startOfDay(tz, now, -365), to: tomorrow, weekday: wd }

  const thisYear = zonedFields(now.toISOString(), tz).year
  let m = /^(\d{4})$/.exec(q)
  if (m) {
    const y = +m[1]
    return { from: fromZonedFields({ year: y, month: 1, day: 1, hour: 0, minute: 0 }, tz), to: fromZonedFields({ year: y + 1, month: 1, day: 1, hour: 0, minute: 0 }, tz) }
  }
  m = /^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? ?(\d{4})?$/.exec(q)
  if (m && monthIndex(m[1]) >= 0) {
    const y = m[3] ? +m[3] : thisYear
    const from = fromZonedFields({ year: y, month: monthIndex(m[1]) + 1, day: +m[2], hour: 0, minute: 0 }, tz)
    return { from, to: new Date(from.getTime() + 86400000) }
  }
  m = /^([a-z]{3,9})\.?,? ?(\d{4})?$/.exec(q)
  if (m && monthIndex(m[1]) >= 0 && m[1].length >= 3 && (MONTHS.includes(m[1]) || /^(january|february|march|april|may|june|july|august|september|october|november|december)$/.test(m[1]))) {
    const y = m[2] ? +m[2] : thisYear
    const mi = monthIndex(m[1])
    return {
      from: fromZonedFields({ year: y, month: mi + 1, day: 1, hour: 0, minute: 0 }, tz),
      to: fromZonedFields({ year: mi === 11 ? y + 1 : y, month: mi === 11 ? 1 : mi + 2, day: 1, hour: 0, minute: 0 }, tz),
    }
  }
  if (/^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(q) || /^\d{4}-\d{2}-\d{2}$/.test(q)) {
    const d = new Date(q)
    if (!Number.isNaN(d.getTime())) {
      const from = fromZonedFields({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hour: 0, minute: 0 }, tz)
      return { from, to: new Date(from.getTime() + 86400000) }
    }
  }
  return null
}

export function weekdayIn(iso: string, tz: string): number {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(new Date(iso)).toLowerCase()
  return WEEKDAYS.indexOf(name)
}
