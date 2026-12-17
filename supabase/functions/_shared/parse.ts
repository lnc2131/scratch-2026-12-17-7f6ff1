// Reminder parsing (behavior-spec §4.5): one-off times via chrono-node, plus the recurrence
// grammar and the next-occurrence walk used by the sender. Pure functions, no database access.
// Tag, list and URL rules live in textrules.ts (dependency-free, shared with the web app).
import * as chrono from 'npm:chrono-node@2'
import { formatTime, tzOffsetMinutes, zonedParts, zonedToUtc } from './time.ts'
import { removeTagTokens } from './textrules.ts'

export * from './textrules.ts'

// ------------------------------------------------------------------ rules
export type Freq = 'daily' | 'weekly' | 'monthly' | 'yearly'

/** A repeating schedule. Mirrors the reminder_rules columns (see ruleToRow / ruleFromRow). */
export interface Rule {
  freq: Freq
  interval: number // 1..52
  byWeekday: number[] | null // 0 = Sunday
  byMonthDay: number | null // 1..31
  nth: number | null // 1..5, or -1 for "last"
  byMonth: number | null // 0 = January
  byYearDay: number | null // 1..366
  hour: number
  minute: number
  startsAt: Date | null // anchors "every 2 weeks"; no occurrence before it
  endsAt: Date | null // no occurrence after it
  maxCount: number | null // the sender stops after this many
}

export interface ReminderRuleRow {
  freq: Freq
  interval: number
  by_weekday: number[] | null
  by_month_day: number | null
  nth: number | null
  by_month: number | null
  by_year_day: number | null
  hour: number
  minute: number
  starts_at: string | null
  ends_at: string | null
  max_count: number | null
}

export function ruleToRow(r: Rule): ReminderRuleRow {
  return {
    freq: r.freq,
    interval: r.interval,
    by_weekday: r.byWeekday,
    by_month_day: r.byMonthDay,
    nth: r.nth,
    by_month: r.byMonth,
    by_year_day: r.byYearDay,
    hour: r.hour,
    minute: r.minute,
    starts_at: r.startsAt?.toISOString() ?? null,
    ends_at: r.endsAt?.toISOString() ?? null,
    max_count: r.maxCount,
  }
}

export function ruleFromRow(row: ReminderRuleRow): Rule {
  return {
    freq: row.freq,
    interval: Math.max(1, row.interval ?? 1),
    byWeekday: row.by_weekday?.length ? row.by_weekday : null,
    byMonthDay: row.by_month_day ?? null,
    nth: row.nth ?? null,
    byMonth: row.by_month ?? null,
    byYearDay: row.by_year_day ?? null,
    hour: row.hour ?? 9,
    minute: row.minute ?? 0,
    startsAt: row.starts_at ? new Date(row.starts_at) : null,
    endsAt: row.ends_at ? new Date(row.ends_at) : null,
    maxCount: row.max_count ?? null,
  }
}

export interface ParsedReminder {
  body: string
  at: Date
  rule?: Rule
  summary: string
}

export const isReminder = (text: string) => /^\s*(#[\p{L}\p{M}\p{N}_-]+\s+)*remind\s+me\b/iu.test(text)

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const DAY_RE = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?s?'
const RECUR_RE = new RegExp(
  '\\b(?:every\\s+(?:other\\s+)?(?:(\\d+)\\s+)?' +
    `(day|days|week|weeks|month|months|year|years|weekday|weekdays|weekend|weekends|morning|evening|night|${DAY_RE}(?:\\s*(?:,|and|&)\\s*${DAY_RE})*)` +
    '(?:\\s+on\\s+the\\s+(\\d{1,2})(?:st|nd|rd|th)?)?' +
    '|(daily|weekly|monthly|yearly|annually))\\b',
  'i',
)
const TIME_RE = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?=\W|$)|\bat\s+(\d{1,2})(?::(\d{2}))?\b|\b(?:at\s+)?(noon|midnight)\b/i

function dayIndex(word: string): number {
  const w = word.toLowerCase().slice(0, 3)
  return DAY_NAMES.findIndex((d) => d.startsWith(w))
}

function parseTime(text: string): { hour: number; minute: number; match: string } | null {
  const m = text.match(TIME_RE)
  if (!m) return null
  if (m[6]) return { hour: m[6].toLowerCase() === 'noon' ? 12 : 0, minute: 0, match: m[0] }
  let hour = Number(m[1] ?? m[4])
  const minute = Number(m[2] ?? m[5] ?? 0)
  const ampm = (m[3] ?? '').toLowerCase().replace(/\./g, '')
  if (ampm === 'pm' && hour < 12) hour += 12
  if (ampm === 'am' && hour === 12) hour = 0
  // "at 3" with no am/pm: assume the next sensible daytime hour.
  if (!ampm && hour >= 1 && hour <= 7) hour += 12
  if (hour > 23 || minute > 59) return null
  return { hour, minute, match: m[0] }
}

function cleanBody(text: string): string {
  return text
    .replace(/^\s*remind\s+me\s*/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^(?:(?:to|that|about|at|on|in)\s+)+/i, '')
    .replace(/\s+(?:to|that|about|at|on|in)$/i, '')
    .replace(/^[,.:;\s-]+|[,.:;\s-]+$/g, '')
    .trim()
}

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (p: { year: number; month: number; day: number }) => `${p.year}-${pad(p.month)}-${pad(p.day)}`
const daysInMonth = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate() // month 1-12

export function ordinal(n: number) {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

// Rules a text creates stop after a year (ten for yearly ones), as the dashboard's do.
export function defaultEndsAt(freq: Freq, from: Date): Date {
  const d = new Date(from)
  d.setUTCMonth(d.getUTCMonth() + (freq === 'yearly' ? 120 : 12))
  return d
}

// "Every Monday at 8:00 AM", plus ", 3 times" or ", until March 5" when they apply.
export function summarizeRule(r: Rule, timeFormat: '12h' | '24h' = '12h', now: Date = new Date(), tz = 'UTC'): string {
  const at = `at ${formatTime(r.hour, r.minute, timeFormat)}`
  const every = r.interval > 1 ? `Every ${r.interval} ` : 'Every '
  const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  const nthWord = (n: number) => (n === -1 ? 'last' : ordinal(n))
  const days = r.byWeekday ?? []
  let s: string
  if (r.freq === 'daily') s = `${every}${r.interval > 1 ? 'days' : 'day'} ${at}`
  else if (r.freq === 'weekly') {
    const label =
      days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d)) ? 'weekday'
      : days.length === 2 && days.includes(0) && days.includes(6) ? 'weekend day'
      : days.map((d) => (days.length > 2 ? names[d].slice(0, 3) : names[d])).join(days.length > 2 ? ', ' : ' and ')
    s = r.interval > 1 ? `Every ${r.interval} weeks on ${label} ${at}` : `Every ${label} ${at}`
  } else if (r.freq === 'monthly') {
    const on = r.nth != null && days.length ? `the ${nthWord(r.nth)} ${names[days[0]]}` : `the ${ordinal(r.byMonthDay ?? 1)}`
    s = `${every}${r.interval > 1 ? 'months' : 'month'} on ${on} ${at}`
  } else {
    const month = MONTH_NAMES[r.byMonth ?? 0]
    const on = r.nth != null && days.length
      ? `the ${nthWord(r.nth)} ${names[days[0]]} of ${month}`
      : `${month} ${r.byMonthDay ?? 1}`
    s = `${r.interval > 1 ? `Every ${r.interval} years` : 'Every year'} on ${on} ${at}`
  }
  if (r.maxCount) s += `, ${r.maxCount} time${r.maxCount === 1 ? '' : 's'}`
  else if (r.endsAt && r.endsAt.getTime() - now.getTime() <= 300 * 86400000) {
    const p = zonedParts(r.endsAt, tz)
    s += `, until ${MONTH_NAMES[p.month - 1]} ${p.day}`
  }
  return s
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)

interface Day {
  year: number
  month: number // 1-12
  day: number
  weekday: number
}

// The day-of-month part shared by monthly and yearly rules: the nth weekday, or a day number
// (clamped to the month's last day, so "the 31st" fires on Feb 28).
function dayInMonthMatches(r: Rule, d: Day, startDay: number): boolean {
  const last = daysInMonth(d.year, d.month)
  if (r.nth != null && r.byWeekday?.length) {
    if (!r.byWeekday.includes(d.weekday)) return false
    return r.nth === -1 ? d.day + 7 > last : Math.ceil(d.day / 7) === r.nth
  }
  return d.day === Math.min(r.byMonthDay ?? startDay, last)
}

function ruleMatches(r: Rule, start: Day, d: Day): boolean {
  const diff = daysBetween(ymd(start), ymd(d))
  if (diff < 0) return false
  switch (r.freq) {
    case 'daily':
      return diff % r.interval === 0
    case 'weekly': {
      const days = r.byWeekday?.length ? r.byWeekday : [start.weekday]
      if (!days.includes(d.weekday)) return false
      // Weeks counted from the Sunday on or before the start date.
      return Math.floor((diff + start.weekday) / 7) % r.interval === 0
    }
    case 'monthly': {
      const months = (d.year - start.year) * 12 + (d.month - start.month)
      return months % r.interval === 0 && dayInMonthMatches(r, d, start.day)
    }
    case 'yearly': {
      if ((d.year - start.year) % r.interval !== 0) return false
      if (r.byYearDay) return daysBetween(`${d.year}-01-01`, ymd(d)) + 1 === r.byYearDay
      if (d.month - 1 !== (r.byMonth ?? start.month - 1)) return false
      return dayInMonthMatches(r, d, start.day)
    }
  }
}

/**
 * Next time the rule fires strictly after `after`, walking day by day (up to 800 days) in the
 * rule's time zone. Honors startsAt (the anchor), endsAt and interval; maxCount is the
 * caller's job because it depends on how many were already sent.
 */
export function nextOccurrence(r: Rule, after: Date, tz: string): Date | null {
  const anchor = r.startsAt ?? after
  const sp = zonedParts(anchor, tz)
  const start: Day = { year: sp.year, month: sp.month, day: sp.day, weekday: sp.weekday }
  const from = r.startsAt && r.startsAt.getTime() > after.getTime() ? r.startsAt : after
  const today = zonedParts(from, tz)
  for (let i = 0; i < 800; i++) {
    const probe = new Date(Date.UTC(today.year, today.month - 1, today.day + i, 12))
    const d: Day = {
      year: probe.getUTCFullYear(),
      month: probe.getUTCMonth() + 1,
      day: probe.getUTCDate(),
      weekday: probe.getUTCDay(),
    }
    if (!ruleMatches(r, start, d)) continue
    const at = zonedToUtc(d.year, d.month, d.day, r.hour, r.minute, tz)
    if (at.getTime() <= after.getTime()) continue
    if (r.startsAt && at.getTime() < r.startsAt.getTime()) continue
    if (r.endsAt && at.getTime() > r.endsAt.getTime()) return null
    return at
  }
  return null
}

function parseRecurrence(text: string, now: Date, tz: string): { rule: Rule; rest: string } | null {
  const m = text.match(RECUR_RE)
  if (!m) return null
  let rest = text.replace(m[0], ' ')
  const time = parseTime(rest)
  if (time) rest = rest.replace(time.match, ' ')
  const word = (m[2] ?? m[4] ?? '').toLowerCase()
  const n = Math.min(52, m[1] ? Number(m[1]) : /every\s+other/i.test(m[0]) ? 2 : 1)
  if (n < 1) return null
  const today = zonedParts(now, tz)
  let hour = time?.hour ?? 9
  const minute = time?.minute ?? 0
  const base = {
    interval: n, byWeekday: null, byMonthDay: null, nth: null, byMonth: null, byYearDay: null,
    startsAt: now, endsAt: null, maxCount: null,
  }
  let rule: Rule
  if (/^(day|days|daily)$/.test(word)) rule = { ...base, freq: 'daily', hour, minute }
  else if (/^(morning|evening|night)$/.test(word)) {
    if (!time) hour = word === 'morning' ? 8 : word === 'evening' ? 18 : 21
    rule = { ...base, freq: 'daily', interval: 1, hour, minute }
  } else if (/^weekdays?$/.test(word)) rule = { ...base, freq: 'weekly', interval: 1, byWeekday: [1, 2, 3, 4, 5], hour, minute }
  else if (/^weekends?$/.test(word)) rule = { ...base, freq: 'weekly', interval: 1, byWeekday: [0, 6], hour, minute }
  else if (/^(week|weeks|weekly)$/.test(word)) rule = { ...base, freq: 'weekly', byWeekday: [today.weekday], hour, minute }
  else if (/^(month|months|monthly)$/.test(word)) {
    rule = { ...base, freq: 'monthly', byMonthDay: m[3] ? Number(m[3]) : today.day, hour, minute }
  } else if (/^(year|years|yearly|annually)$/.test(word)) {
    rule = { ...base, freq: 'yearly', interval: 1, byMonth: today.month - 1, byMonthDay: today.day, hour, minute }
  } else {
    const days = [...new Set(word.split(/\s*(?:,|and|&)\s*/).map(dayIndex).filter((d) => d >= 0))].sort()
    if (!days.length) return null
    rule = { ...base, freq: 'weekly', byWeekday: days, hour, minute }
  }
  if (rule.byMonthDay != null && (rule.byMonthDay < 1 || rule.byMonthDay > 31)) return null
  rule.endsAt = defaultEndsAt(rule.freq, now)
  return { rule, rest }
}

// "remind me every Monday at 8am to take out the trash"
// "remind me tomorrow at 9 to call the vet" · "remind me to stretch in 30 minutes"
// #tags are left out of the body (the caller files the reminder under them).
export function parseReminder(
  text: string,
  now: Date,
  tz: string,
  timeFormat: '12h' | '24h' = '12h',
): ParsedReminder | null {
  const withoutTags = removeTagTokens(text).replace(/\n+/g, ' ')
  const recur = parseRecurrence(withoutTags, now, tz)
  if (recur) {
    const at = nextOccurrence(recur.rule, now, tz)
    if (!at) return null
    return {
      body: cleanBody(recur.rest) || 'Reminder',
      at,
      rule: recur.rule,
      summary: summarizeRule(recur.rule, timeFormat, now, tz),
    }
  }

  const ref = { instant: now, timezone: tzOffsetMinutes(now, tz) }
  const results = chrono.parse(withoutTags, ref, { forwardDate: true })
  const hit = results[0]
  if (!hit) return null
  let at = hit.start.date()
  if (!hit.start.isCertain('hour')) {
    // A date with no time: 9:00 AM that day in the user's zone.
    const p = zonedParts(at, tz)
    at = zonedToUtc(p.year, p.month, p.day, 9, 0, tz)
  }
  if (at.getTime() <= now.getTime()) at = new Date(at.getTime() + 86400000)
  const body = cleanBody(withoutTags.slice(0, hit.index) + ' ' + withoutTags.slice(hit.index + hit.text.length))
  return { body: body || 'Reminder', at, summary: '' }
}
