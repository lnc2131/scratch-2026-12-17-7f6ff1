// Date and time display rules (ui-spec §2.9, §3.2, §3.13).

export interface TimePrefs {
  timezone: string
  time_format: '12h' | '24h'
  show_weekday: boolean
}

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export const zoneOf = (tz: string | null | undefined) => tz || browserZone()

function parts(d: Date, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    hourCycle: 'h23',
    weekday: 'short',
  })
  const o: Record<string, string> = {}
  for (const p of f.formatToParts(d)) o[p.type] = p.value
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, min: +o.minute, wd: o.weekday }
}

/** Days between the calendar dates of a and b in the zone (b - a). */
export function dayDiff(a: Date, b: Date, tz: string): number {
  const pa = parts(a, tz)
  const pb = parts(b, tz)
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000)
}

export function timeText(d: Date, p: TimePrefs): string {
  return p.time_format === '24h'
    ? new Intl.DateTimeFormat('en-GB', { timeZone: p.timezone, hour: '2-digit', minute: '2-digit' }).format(d)
    : new Intl.DateTimeFormat('en-US', { timeZone: p.timezone, hour: 'numeric', minute: '2-digit' }).format(d)
}

/** "Oct 12", "Oct 12, 2024", or with weekday "Fri Oct 12". */
export function dayText(d: Date, p: TimePrefs, now = new Date()): string {
  const sameYear = parts(d, p.timezone).y === parts(now, p.timezone).y
  const base = new Intl.DateTimeFormat('en-US', {
    timeZone: p.timezone,
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(d)
  return p.show_weekday ? `${parts(d, p.timezone).wd} ${base}` : base
}

/** Card date line: { day: "Oct 12", time: "9:07 PM", full: "...title attribute..." }. */
export function cardWhen(iso: string, p: TimePrefs) {
  const d = new Date(iso)
  return {
    day: dayText(d, p),
    time: timeText(d, p),
    full: new Intl.DateTimeFormat('en-US', { timeZone: p.timezone, dateStyle: 'full', timeStyle: 'short' }).format(d),
  }
}

/** Reminder due line: "Nov 21, 2026 · 3:00 PM". */
export function dueText(iso: string, p: TimePrefs): string {
  const d = new Date(iso)
  const day = new Intl.DateTimeFormat('en-US', { timeZone: p.timezone, month: 'short', day: 'numeric', year: 'numeric' }).format(d)
  return `${day} · ${timeText(d, p)}`
}

/** Relative time for reminder chips: "in 5m", "3h ago", "tomorrow", "in 11d". */
export function relativeTime(iso: string, tz: string, now = new Date()): string {
  const d = new Date(iso)
  const ms = d.getTime() - now.getTime()
  const future = ms >= 0
  const abs = Math.abs(ms)
  const min = Math.floor(abs / 60000)
  if (min < 1) return future ? 'in a moment' : 'just now'
  if (min < 60) return future ? `in ${min}m` : `${min}m ago`
  const days = dayDiff(now, d, tz)
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  if (days === 0) {
    const h = Math.floor(min / 60)
    return future ? `in ${h}h` : `${h}h ago`
  }
  return future ? `in ${Math.abs(days)}d` : `${Math.abs(days)}d ago`
}

/** Feed section label for a date (ui-spec §2.9). Future dates count as Today. */
export function bucketOf(iso: string, tz: string, now = new Date()): string {
  const d = new Date(iso)
  const ago = dayDiff(d, now, tz)
  if (ago <= 0) return 'Today'
  if (ago === 1) return 'Yesterday'
  if (ago < 7) return 'Last 7 Days'
  if (ago < 30) return 'Last Month'
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'long', year: 'numeric' }).format(d)
}

/** Local wall-clock parts of a date in a zone, for the reminder editor. */
export function zonedFields(iso: string, tz: string) {
  const p = parts(new Date(iso), tz)
  return { year: p.y, month: p.m, day: p.d, hour: p.h, minute: p.min }
}

/** Turn wall-clock fields in a zone into a UTC Date. */
export function fromZonedFields(f: { year: number; month: number; day: number; hour: number; minute: number }, tz: string): Date {
  const guess = Date.UTC(f.year, f.month - 1, f.day, f.hour, f.minute)
  // Two passes handle DST edges.
  let t = guess
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(t), tz)
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min)
    t += guess - asUtc
  }
  return new Date(t)
}
