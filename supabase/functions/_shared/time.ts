// Time-zone helpers built on Intl, so no date library is needed.

export interface ZonedParts {
  year: number
  month: number // 1-12
  day: number
  hour: number
  minute: number
  weekday: number // 0 = Sunday
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function zonedParts(date: Date, tz: string): ZonedParts {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  })
  const p = Object.fromEntries(dtf.formatToParts(date).map((x) => [x.type, x.value]))
  return {
    year: +p.year,
    month: +p.month,
    day: +p.day,
    hour: +p.hour,
    minute: +p.minute,
    weekday: WEEKDAYS.indexOf(p.weekday),
  }
}

// Minutes the zone is ahead of UTC at that instant (New York in winter = -300).
export function tzOffsetMinutes(date: Date, tz: string): number {
  const p = zonedParts(date, tz)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
  return Math.round((asUtc - Math.floor(date.getTime() / 60000) * 60000) / 60000)
}

// Wall-clock time in a zone → the real instant.
export function zonedToUtc(year: number, month: number, day: number, hour: number, minute: number, tz: string): Date {
  const guess = Date.UTC(year, month - 1, day, hour, minute)
  const off1 = tzOffsetMinutes(new Date(guess), tz)
  let t = guess - off1 * 60000
  const off2 = tzOffsetMinutes(new Date(t), tz)
  if (off2 !== off1) t = guess - off2 * 60000
  return new Date(t)
}

export function formatTime(hour: number, minute: number, timeFormat: '12h' | '24h' = '12h') {
  if (timeFormat === '24h') return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  const h = hour % 12 === 0 ? 12 : hour % 12
  return `${h}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`
}

// "Tue, Oct 14 at 9:00 AM"
export function formatWhen(date: Date, tz: string, timeFormat: '12h' | '24h' = '12h') {
  const day = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).format(date)
  const p = zonedParts(date, tz)
  return `${day} at ${formatTime(p.hour, p.minute, timeFormat)}`
}

export const isValidTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz })
    return true
  } catch {
    return false
  }
}
