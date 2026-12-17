// Run: cd supabase/functions && deno test tests/
import { assert, assertEquals } from 'jsr:@std/assert@1'
import {
  extractTagTokens, isReminder, nextOccurrence, parseReminder, type Rule, ruleFromRow, ruleToRow, summarizeRule,
} from '../_shared/parse.ts'
import { formatWhen, zonedParts, zonedToUtc } from '../_shared/time.ts'

const TZ = 'America/New_York'
// Wednesday, Oct 14 2026, 10:00 AM New York
const NOW = zonedToUtc(2026, 10, 14, 10, 0, TZ)
const local = (d: Date) => {
  const p = zonedParts(d, TZ)
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`
}
const rule = (r: Partial<Rule>): Rule => ({
  freq: 'daily', interval: 1, byWeekday: null, byMonthDay: null, nth: null, byMonth: null, byYearDay: null,
  hour: 9, minute: 0, startsAt: NOW, endsAt: null, maxCount: null, ...r,
})

Deno.test('parse.ts re-exports the text rules', () => {
  assertEquals(extractTagTokens('call the vet #home'), ['HOME'])
})

Deno.test('one-off reminders', () => {
  assert(isReminder('remind me at 3pm to pick up Maya'))
  assert(isReminder('#home remind me tomorrow to call the vet'))
  assert(isReminder('#café remind me tomorrow to call the vet'))
  assert(!isReminder('I need to remind myself'))

  const a = parseReminder('remind me at 3pm to pick up Maya', NOW, TZ)!
  assertEquals(a.body, 'pick up Maya')
  assertEquals(local(a.at), '2026-10-14 15:00')

  const b = parseReminder('remind me tomorrow to call the vet #home', NOW, TZ)!
  assertEquals(b.body, 'call the vet')
  assertEquals(local(b.at), '2026-10-15 09:00') // no time given → 9:00 AM

  const c = parseReminder('remind me to call john in 30 minutes', NOW, TZ)!
  assertEquals(c.body, 'call john')
  assertEquals(local(c.at), '2026-10-14 10:30')

  const d = parseReminder('remind me on Oct 24 to book the ryokan', NOW, TZ)!
  assertEquals(d.body, 'book the ryokan')
  assertEquals(local(d.at), '2026-10-24 09:00')

  const e = parseReminder('remind me at 9am to stretch', NOW, TZ)! // 9am already passed today
  assertEquals(local(e.at), '2026-10-15 09:00')

  assertEquals(parseReminder('remind me to buy milk', NOW, TZ), null)
})

Deno.test('repeating reminders produce flat rule columns', () => {
  const a = parseReminder('remind me every Monday at 8am to take out the trash', NOW, TZ)!
  assertEquals(a.body, 'take out the trash')
  assertEquals(a.summary, 'Every Monday at 8:00 AM')
  assertEquals(local(a.at), '2026-10-19 08:00')
  const row = ruleToRow(a.rule!)
  assertEquals(
    { freq: row.freq, interval: row.interval, by_weekday: row.by_weekday, hour: row.hour, minute: row.minute },
    { freq: 'weekly', interval: 1, by_weekday: [1], hour: 8, minute: 0 },
  )
  // Default end: a year out (left out of the summary because it is more than 300 days away).
  assertEquals(local(new Date(row.ends_at!)).slice(0, 10), '2027-10-14')

  const b = parseReminder('remind me every day at 9pm to journal', NOW, TZ)!
  assertEquals(b.summary, 'Every day at 9:00 PM')
  assertEquals(local(b.at), '2026-10-14 21:00')

  const c = parseReminder('remind me every weekday at 7:30am to stand up', NOW, TZ)!
  assertEquals(c.summary, 'Every weekday at 7:30 AM')
  assertEquals(local(c.at), '2026-10-15 07:30')

  const d = parseReminder('remind me every month on the 1st to move $200 to savings', NOW, TZ)!
  assertEquals(d.summary, 'Every month on the 1st at 9:00 AM')
  assertEquals(d.body, 'move $200 to savings')
  assertEquals(d.rule!.byMonthDay, 1)
  assertEquals(local(d.at), '2026-11-01 09:00')

  const e = parseReminder('remind me every tuesday and thursday at 6pm to run', NOW, TZ)!
  assertEquals(e.summary, 'Every Tuesday and Thursday at 6:00 PM')
  assertEquals(local(e.at), '2026-10-15 18:00')

  const y = parseReminder('remind me every year to renew the passport', NOW, TZ)!
  assertEquals(y.rule!.byMonth, 9) // October, 0-based like the column
  assertEquals(y.summary, 'Every year on October 14 at 9:00 AM')
  assertEquals(local(y.at), '2027-10-14 09:00')

  // After it fires, the next one is a week later; a row round-trips to the same schedule.
  const next = nextOccurrence(ruleFromRow(row), a.at, TZ)!
  assertEquals(local(next), '2026-10-26 08:00')
})

Deno.test('every 2 weeks skips the off week', () => {
  const r = parseReminder('remind me every 2 weeks on friday at 5pm to pay the cleaner', NOW, TZ)!
  assert(r.rule)
  assertEquals(r.rule!.interval, 2)
  const first = r.at
  const second = nextOccurrence(r.rule!, first, TZ)!
  assertEquals((second.getTime() - first.getTime()) / 86400000, 14)
  assertEquals(summarizeRule(r.rule!, '12h', NOW, TZ), r.summary)
})

Deno.test('daylight saving: 8am stays 8am across the November change', () => {
  const r = parseReminder('remind me every sunday at 8am to plan the week', NOW, TZ)!
  let t = r.at
  for (let i = 0; i < 4; i++) {
    assertEquals(zonedParts(t, TZ).hour, 8)
    t = nextOccurrence(r.rule!, t, TZ)!
  }
})

Deno.test('rules written by the dashboard: nth weekday, last weekday, yearly, ends_at', () => {
  // 2nd Tuesday of each month at 9:00
  const second = rule({ freq: 'monthly', nth: 2, byWeekday: [2] })
  assertEquals(local(nextOccurrence(second, NOW, TZ)!), '2026-11-10 09:00')
  // Last Friday of each month
  const last = rule({ freq: 'monthly', nth: -1, byWeekday: [5], hour: 17 })
  assertEquals(local(nextOccurrence(last, NOW, TZ)!), '2026-10-30 17:00')
  assertEquals(summarizeRule(last, '12h', NOW, TZ), 'Every month on the last Friday at 5:00 PM')
  // The 31st clamps to the end of a short month
  const eom = rule({ freq: 'monthly', byMonthDay: 31 })
  assertEquals(local(nextOccurrence(eom, zonedToUtc(2026, 11, 1, 0, 0, TZ), TZ)!), '2026-11-30 09:00')
  // Yearly on March 5 (by_month is 0-based)
  const yearly = rule({ freq: 'yearly', byMonth: 2, byMonthDay: 5 })
  assertEquals(local(nextOccurrence(yearly, NOW, TZ)!), '2027-03-05 09:00')
  // Nothing after ends_at; a short end date shows in the summary
  const ends = zonedToUtc(2026, 10, 16, 23, 0, TZ)
  const daily = rule({ freq: 'daily', endsAt: ends })
  assertEquals(local(nextOccurrence(daily, NOW, TZ)!), '2026-10-15 09:00')
  assertEquals(nextOccurrence(daily, zonedToUtc(2026, 10, 16, 9, 0, TZ), TZ), null)
  assertEquals(summarizeRule(daily, '12h', NOW, TZ), 'Every day at 9:00 AM, until October 16')
  assertEquals(summarizeRule(rule({ maxCount: 3 }), '24h', NOW, TZ), 'Every day at 09:00, 3 times')
  // A later starts_at anchors the first occurrence
  const later = rule({ freq: 'daily', interval: 2, startsAt: zonedToUtc(2026, 10, 20, 0, 0, TZ) })
  const first = nextOccurrence(later, NOW, TZ)!
  assertEquals(local(first), '2026-10-20 09:00')
  assertEquals(local(nextOccurrence(later, first, TZ)!), '2026-10-22 09:00')
})

Deno.test('formatWhen reads naturally', () => {
  assertEquals(formatWhen(zonedToUtc(2026, 10, 15, 9, 0, TZ), TZ), 'Thu, Oct 15 at 9:00 AM')
})
