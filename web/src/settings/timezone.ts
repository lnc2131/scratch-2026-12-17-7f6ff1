// Work out the user's IANA time zone from the time they say it is right now.

/** Zones to prefer when several share the same clock time (after the browser's and the saved one). */
const COMMON = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'Pacific/Honolulu',
  'America/Halifax',
  'America/St_Johns',
  'America/Sao_Paulo',
  'America/Mexico_City',
  'America/Bogota',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Athens',
  'Europe/Moscow',
  'Africa/Lagos',
  'Africa/Johannesburg',
  'Africa/Nairobi',
  'Asia/Dubai',
  'Asia/Karachi',
  'Asia/Kolkata',
  'Asia/Kathmandu',
  'Asia/Dhaka',
  'Asia/Bangkok',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Adelaide',
  'Australia/Brisbane',
  'Australia/Sydney',
  'Pacific/Auckland',
]

let cached: string[] | null = null

/**
 * Every zone to test. Browsers' lists can hold legacy IDs ("Asia/Calcutta"), so the
 * current names we prefer are added too; Intl formats both.
 */
export function allZones(): string[] {
  if (cached) return cached
  let list: string[] = []
  try {
    list = Intl.supportedValuesOf('timeZone')
  } catch {
    /* older engine: fall back to the common list */
  }
  cached = [...new Set([...COMMON, ...list])].filter((z) => z.includes('/') && !z.startsWith('Etc/'))
  return cached
}

const usable = (z: string | null | undefined): z is string => {
  if (!z) return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: z })
    return true
  } catch {
    return false
  }
}

export const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {
    return ''
  }
}

/**
 * "3:45 PM", "3:45p", "15:45", "3pm", "noon" → candidate minutes after midnight.
 * Without AM/PM a 1–12 hour is ambiguous, so both readings are returned.
 */
export function parseClock(input: string): number[] | null {
  const t = input.trim().toLowerCase().replace(/\s+/g, ' ')
  if (!t) return null
  if (t === 'noon') return [720]
  if (t === 'midnight') return [0]
  const m = t.match(/^(\d{1,2})(?:\s*[:.h]\s*(\d{2})|(\d{2}))?\s*(a\.?m?\.?|p\.?m?\.?)?$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2] ?? m[3] ?? 0)
  if (min > 59) return null
  const ap = m[4]?.[0]
  if (ap) {
    if (h < 1 || h > 12) return null
    return [(h % 12) * 60 + (ap === 'p' ? 720 : 0) + min]
  }
  if (h > 23) return null
  if (h >= 1 && h <= 12) return [...new Set([(h % 12) * 60 + min, ((h % 12) + 12) * 60 + min])]
  return [h * 60 + min]
}

/** Minutes after midnight right now in a zone. */
export function minutesIn(tz: string, now: Date): number {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
  let h = 0
  let m = 0
  for (const p of f.formatToParts(now)) {
    if (p.type === 'hour') h = Number(p.value)
    if (p.type === 'minute') m = Number(p.value)
  }
  return h * 60 + m
}

export interface ZoneGuess {
  /** The best pick: the browser zone or saved zone when they match, else a common city. */
  zone: string
  /** Every zone showing the same clock time, best first. */
  matches: string[]
  /** How far the typed time is from the zone's clock, in minutes. */
  off: number
}

/** Typed time within this many minutes of a zone's clock still counts as a match. */
const SLACK = 7

export function guessZone(input: string, saved: string | null, now = new Date()): ZoneGuess | null {
  const cands = parseClock(input)
  if (!cands) return null
  let best = Infinity
  let hits: string[] = []
  const pool = new Set(allZones())
  for (const z of [browserZone(), saved]) if (usable(z)) pool.add(z)
  for (const z of pool) {
    let zm: number
    try {
      zm = minutesIn(z, now)
    } catch {
      continue
    }
    let d = Infinity
    for (const c of cands) {
      const raw = Math.abs(zm - c)
      d = Math.min(d, raw, 1440 - raw)
    }
    if (d < best) {
      best = d
      hits = [z]
    } else if (d === best) hits.push(z)
  }
  if (!hits.length || best > SLACK) return null
  const order = [browserZone(), saved ?? '', ...COMMON]
  const rank = (z: string) => {
    const i = order.indexOf(z)
    return i === -1 ? order.length : i
  }
  const matches = [...hits].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  return { zone: matches[0], matches, off: best }
}

/** "America/New_York" → "New York". */
export const cityOf = (tz: string | null | undefined) => (tz ? (tz.split('/').pop() ?? tz).replace(/_/g, ' ') : '')

/** "GMT-05:00" style offset plus the short name, e.g. "EST · GMT−05:00". */
export function zoneLabel(tz: string, now = new Date()): string {
  const part = (style: 'short' | 'longOffset') => {
    try {
      return (
        new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: style }).formatToParts(now).find((p) => p.type === 'timeZoneName')
          ?.value ?? ''
      )
    } catch {
      return ''
    }
  }
  const short = part('short')
  const offset = part('longOffset').replace('-', '−')
  return short && short !== offset && !short.startsWith('GMT') ? `${short} · ${offset}` : offset
}

export function clockIn(tz: string, format: '12h' | '24h', now = new Date()): string {
  return format === '24h'
    ? new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }).format(now)
    : new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(now)
}
