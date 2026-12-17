// Calendar view (ui-spec §2.11): a week or month grid of notes (at sent_at) and reminders (at remind_at).
// Every date is read in the profile time zone; grid days are plain calendar dates (UTC day numbers).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Bell, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { allMedia } from '../lib/data'
import { timeText, zonedFields, type TimePrefs } from '../lib/format'
import { useProfile } from '../lib/profile'
import { tagColor } from '../lib/tagColors'
import type { Message, Reminder } from '../lib/types'
import { useDash } from './context'

type Mode = 'week' | 'month'

const DAY_MS = 86_400_000
const HOUR = 48
const SLOT = 30
const MODE_KEY = 'app:calendarMode'
const NARROW = '(max-width: 639px)'
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Calendar date ↔ day number (days since 1970-01-01). */
const dayNo = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
const civil = (n: number) => {
  const t = new Date(n * DAY_MS)
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), wd: t.getUTCDay() }
}
const fmtDay = (n: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...o }).format(new Date(n * DAY_MS))

function zonedNow(tz: string) {
  const f = zonedFields(new Date().toISOString(), tz)
  return { day: dayNo(f.year, f.month, f.day), min: f.hour * 60 + f.minute }
}

function hourLabel(h: number, format: TimePrefs['time_format']) {
  if (format === '24h') return `${String(h).padStart(2, '0')}:00`
  return `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`
}

function weekTitle(start: number) {
  const end = start + 6
  const a = civil(start)
  const b = civil(end)
  if (a.y !== b.y) return `${fmtDay(start, { month: 'short', day: 'numeric', year: 'numeric' })} – ${fmtDay(end, { month: 'short', day: 'numeric', year: 'numeric' })}`
  if (a.m !== b.m) return `${fmtDay(start, { month: 'short', day: 'numeric' })} – ${fmtDay(end, { month: 'short', day: 'numeric' })}, ${b.y}`
  return `${fmtDay(start, { month: 'short', day: 'numeric' })} – ${b.d}, ${b.y}`
}

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches)
  useEffect(() => {
    const mq = window.matchMedia(NARROW)
    const on = () => setNarrow(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return narrow
}

interface CalEvent {
  key: string
  day: number
  min: number
  at: Date
  label: string
  reminder: boolean
  /** Border + fill classes for blocks and chips. */
  tone: string
  /** Border color alone, for dots and list markers. */
  edge: string
  /** Text color. */
  ink: string
  open: () => void
}

function noteLabel(n: Message) {
  const line = (n.title || n.email_subject || n.body || '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  if (line) return line
  if (n.content_type === 'todo') return 'List'
  return allMedia(n).length ? 'Attachment' : 'Note'
}

export function CalendarView({ notes, reminders }: { notes: Message[]; reminders: Reminder[] }) {
  const { tagById, openNote, openReminder } = useDash()
  const { timePrefs } = useProfile()
  const tz = timePrefs.timezone
  const narrow = useNarrow()

  const [now, setNow] = useState(() => zonedNow(tz))
  useEffect(() => {
    setNow(zonedNow(tz))
    const t = setInterval(() => setNow(zonedNow(tz)), 60_000)
    return () => clearInterval(t)
  }, [tz])

  const [mode, setModeState] = useState<Mode>(() => (localStorage.getItem(MODE_KEY) === 'month' ? 'month' : 'week'))
  const [anchor, setAnchor] = useState(now.day)
  const [selected, setSelected] = useState<number | null>(null)

  const setMode = (m: Mode) => {
    setModeState(m)
    if (selected !== null) setAnchor(selected)
    try {
      localStorage.setItem(MODE_KEY, m)
    } catch {
      /* the choice just won't be remembered */
    }
  }

  // ---------------------------------------------------------------- events by day
  const byDay = useMemo(() => {
    const list: CalEvent[] = []
    const seen = new Set<string>()
    for (const n of notes) {
      if (seen.has(n.id)) continue
      seen.add(n.id)
      const f = zonedFields(n.sent_at, tz)
      const tag = n.tag_ids.map((id) => tagById.get(id)).find(Boolean)
      const c = tag ? tagColor(tag.color) : null
      list.push({
        key: `n-${n.id}`,
        day: dayNo(f.year, f.month, f.day),
        min: f.hour * 60 + f.minute,
        at: new Date(n.sent_at),
        label: noteLabel(n),
        reminder: false,
        tone: c ? `${c.border} ${c.fill} tag-edge tag-${c.key}` : 'border-neutral-700 bg-neutral-800',
        edge: c ? `${c.border} tag-${c.key}` : 'border-neutral-500',
        ink: c ? c.text : 'text-neutral-300',
        open: () => openNote(n),
      })
    }
    for (const r of reminders) {
      const f = zonedFields(r.remind_at, tz)
      list.push({
        key: `r-${r.id}`,
        day: dayNo(f.year, f.month, f.day),
        min: f.hour * 60 + f.minute,
        at: new Date(r.remind_at),
        label: r.body.split('\n').find((l) => l.trim())?.trim() || 'Reminder',
        reminder: true,
        tone: 'border-amber-500 bg-amber-500/10',
        edge: 'border-amber-500',
        ink: 'text-amber-400',
        open: () => openReminder(r),
      })
    }
    list.sort((a, b) => a.day - b.day || a.min - b.min || Number(b.reminder) - Number(a.reminder))
    const map = new Map<number, CalEvent[]>()
    for (const ev of list) {
      const arr = map.get(ev.day)
      if (arr) arr.push(ev)
      else map.set(ev.day, [ev])
    }
    return map
  }, [notes, reminders, tz, tagById, openNote, openReminder])

  // ---------------------------------------------------------------- range
  const a = civil(anchor)
  const weekStart = anchor - a.wd
  const monthFirst = dayNo(a.y, a.m, 1)
  const title = mode === 'week' ? weekTitle(weekStart) : fmtDay(monthFirst, { month: 'long', year: 'numeric' })

  const shift = (dir: -1 | 1) => {
    if (mode === 'week') setAnchor((n) => n + 7 * dir)
    else
      setAnchor((n) => {
        const c = civil(n)
        const idx = c.y * 12 + (c.m - 1) + dir
        return dayNo(Math.floor(idx / 12), (idx % 12) + 1, 1)
      })
  }

  const goToday = () => {
    setAnchor(now.day)
    if (narrow) setSelected(now.day)
  }

  const select = (n: number) => setSelected((s) => (s === n && !narrow ? null : n))

  const seg = (m: Mode, label: string) => (
    <button
      className={`px-3 py-1.5 text-xs font-bold transition-colors ${mode === m ? 'bg-white text-black' : 'text-neutral-500 hover:text-white'}`}
      aria-pressed={mode === m}
      onClick={() => setMode(m)}
    >
      {label}
    </button>
  )

  return (
    <div className="feed-view calendar-view flex flex-col">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex items-center rounded-full border border-neutral-800 overflow-hidden" role="group" aria-label="Calendar range">
          {seg('week', 'This Week')}
          {seg('month', 'This Month')}
        </div>
        <button className="text-xs font-bold text-neutral-400 hover:text-white border border-neutral-700 hover:border-neutral-500 rounded-full px-3 py-1.5" onClick={goToday}>
          Today
        </button>
        <div className="flex items-center gap-1">
          <button
            className="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800"
            aria-label={mode === 'week' ? 'Previous week' : 'Previous month'}
            onClick={() => shift(-1)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="w-11 h-11 sm:w-8 sm:h-8 flex items-center justify-center rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800"
            aria-label={mode === 'week' ? 'Next week' : 'Next month'}
            onClick={() => shift(1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <h2 className="text-sm font-semibold text-white" aria-live="polite">
          {title}
        </h2>
      </div>

      {mode === 'week' ? (
        <WeekGrid start={weekStart} now={now} byDay={byDay} selected={selected} onSelect={select} narrow={narrow} prefs={timePrefs} />
      ) : (
        <MonthGrid first={monthFirst} month={a.m} today={now.day} byDay={byDay} selected={selected} onSelect={select} narrow={narrow} prefs={timePrefs} />
      )}

      {(narrow || selected !== null) && (
        <DayList day={selected} today={now.day} events={selected === null ? [] : (byDay.get(selected) ?? [])} prefs={timePrefs} onClose={narrow ? null : () => setSelected(null)} />
      )}
    </div>
  )
}

// ------------------------------------------------------------------ week

interface Placed {
  ev: CalEvent
  col: number
  cols: number
}

/** Side-by-side columns for events that overlap (each lasts at least SLOT minutes). */
function layoutDay(events: CalEvent[], maxCols: number) {
  const shown: Placed[] = []
  const more: { min: number; count: number; cols: number }[] = []
  let cluster: { ev: CalEvent; col: number }[] = []
  let ends: number[] = []
  let clusterEnd = -1
  const flush = () => {
    const n = ends.length
    if (n <= maxCols) for (const p of cluster) shown.push({ ...p, cols: n })
    else {
      const hidden = cluster.filter((p) => p.col >= maxCols - 1)
      for (const p of cluster) if (p.col < maxCols - 1) shown.push({ ...p, cols: maxCols })
      more.push({ min: Math.min(...hidden.map((p) => p.ev.min)), count: hidden.length, cols: maxCols })
    }
    cluster = []
    ends = []
    clusterEnd = -1
  }
  for (const ev of events) {
    const end = ev.min + SLOT
    if (cluster.length && ev.min >= clusterEnd) flush()
    let col = ends.findIndex((e) => e <= ev.min)
    if (col === -1) {
      col = ends.length
      ends.push(end)
    } else ends[col] = end
    cluster.push({ ev, col })
    clusterEnd = Math.max(clusterEnd, end)
  }
  if (cluster.length) flush()
  return { shown, more }
}

function WeekGrid({
  start,
  now,
  byDay,
  selected,
  onSelect,
  narrow,
  prefs,
}: {
  start: number
  now: { day: number; min: number }
  byDay: Map<number, CalEvent[]>
  selected: number | null
  onSelect: (n: number) => void
  narrow: boolean
  prefs: TimePrefs
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const days = Array.from({ length: 7 }, (_, i) => start + i)
  const latest = useRef({ now, byDay })
  latest.current = { now, byDay }

  // Open each week near something worth seeing: now (this week), else the first entry, else 7 AM.
  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const { now: n, byDay: map } = latest.current
    let hour = 7
    if (n.day >= start && n.day < start + 7) hour = Math.max(0, Math.floor(n.min / 60) - 2)
    else {
      const first = Math.min(...Array.from({ length: 7 }, (_, i) => map.get(start + i)?.[0]?.min ?? Infinity))
      if (Number.isFinite(first)) hour = Math.max(0, Math.floor(first / 60) - 1)
    }
    el.scrollTop = hour * HOUR
  }, [start])

  const maxCols = narrow ? 2 : 3
  const height = 24 * HOUR

  return (
    <div className="flex-1 min-h-0 rounded-2xl border border-neutral-800 bg-neutral-950 overflow-hidden">
      <div ref={scroller} className="overflow-y-auto overscroll-contain h-[58vh] sm:h-[calc(100vh-15rem)] min-h-[22rem]">
        <div className="grid gap-x-px bg-neutral-800" style={{ gridTemplateColumns: `${narrow ? 34 : 44}px repeat(7, minmax(0, 1fr))` }}>
          <div className="sticky top-0 z-20 bg-neutral-950 border-b border-neutral-800" />
          {days.map((n) => {
            const c = civil(n)
            const today = n === now.day
            return (
              <button
                key={n}
                className="sticky top-0 z-20 bg-neutral-950 border-b border-neutral-800 text-center py-2 flex flex-col items-center gap-1 min-w-0"
                aria-label={fmtDay(n, { weekday: 'long', month: 'long', day: 'numeric' })}
                aria-pressed={selected === n}
                onClick={() => onSelect(n)}
              >
                <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">{narrow ? WEEKDAYS[c.wd][0] : WEEKDAYS[c.wd]}</span>
                <span
                  className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center tabular-nums ${
                    today ? 'bg-white text-black' : selected === n ? 'ring-1 ring-neutral-600 text-white' : 'text-white'
                  }`}
                >
                  {c.d}
                </span>
              </button>
            )
          })}

          <div className="relative bg-neutral-950" style={{ height }} aria-hidden>
            {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
              <span key={h} className="absolute right-1.5 -translate-y-1/2 text-[9px] text-neutral-600 tabular-nums whitespace-nowrap" style={{ top: h * HOUR }}>
                {narrow ? hourLabel(h, prefs.time_format).replace(':00', '').replace(' ', '') : hourLabel(h, prefs.time_format)}
              </span>
            ))}
          </div>

          {days.map((n) => {
            const { shown, more } = layoutDay(byDay.get(n) ?? [], maxCols)
            const today = n === now.day
            return (
              <div
                key={n}
                className={`cal-hours relative min-w-0 ${today ? 'cal-today' : 'bg-neutral-950'}`}
                style={{ height, ['--cal-hour' as string]: `${HOUR}px` }}
                onClick={() => onSelect(n)}
              >
                {shown.map(({ ev, col, cols }) => (
                  <button
                    key={ev.key}
                    className="absolute z-[5] rounded-md bg-neutral-950"
                    style={{
                      top: (ev.min / 60) * HOUR + 1,
                      height: (SLOT / 60) * HOUR - 2,
                      left: `calc(${(col / cols) * 100}% + 2px)`,
                      width: `calc(${100 / cols}% - 4px)`,
                    }}
                    title={`${timeText(ev.at, prefs)} · ${ev.label}`}
                    aria-label={`${ev.reminder ? 'Reminder' : 'Note'} at ${timeText(ev.at, prefs)}: ${ev.label}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      ev.open()
                    }}
                  >
                    <span className={`cal-event absolute inset-0 rounded-md border overflow-hidden px-1.5 flex items-center gap-1 ${ev.tone} hover:brightness-125`}>
                      {ev.reminder && !narrow && <Bell size={9} className={`shrink-0 ${ev.ink}`} />}
                      <span className={`text-[10px] font-bold leading-tight truncate ${ev.ink}`}>{ev.label}</span>
                    </span>
                  </button>
                ))}
                {more.map((m) => (
                  <button
                    key={`more-${m.min}`}
                    className="absolute z-[5] rounded-md bg-neutral-950"
                    style={{
                      top: (m.min / 60) * HOUR + 1,
                      height: (SLOT / 60) * HOUR - 2,
                      left: `calc(${((m.cols - 1) / m.cols) * 100}% + 2px)`,
                      width: `calc(${100 / m.cols}% - 4px)`,
                    }}
                    aria-label={`${m.count} more on this day`}
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelect(n)
                    }}
                  >
                    <span className="absolute inset-0 rounded-md border border-neutral-700 bg-neutral-800 flex items-center justify-center text-[10px] font-bold text-neutral-300 tabular-nums hover:brightness-125">
                      +{m.count}
                    </span>
                  </button>
                ))}
                {today && (
                  <div className="absolute left-0 right-0 z-10 pointer-events-none flex items-center" style={{ top: (now.min / 60) * HOUR }} aria-hidden>
                    <span className="w-1.5 h-1.5 rounded-full bg-red-500 -ml-[3px] shrink-0" />
                    <span className="flex-1 h-px bg-red-500" />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ month

function MonthGrid({
  first,
  month,
  today,
  byDay,
  selected,
  onSelect,
  narrow,
  prefs,
}: {
  first: number
  month: number
  today: number
  byDay: Map<number, CalEvent[]>
  selected: number | null
  onSelect: (n: number) => void
  narrow: boolean
  prefs: TimePrefs
}) {
  const start = first - civil(first).wd
  const cells = Array.from({ length: 42 }, (_, i) => start + i)
  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-950 overflow-hidden">
      <div className="grid grid-cols-7 border-b border-neutral-800">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-2 text-center text-[10px] font-bold uppercase tracking-wider text-neutral-500">
            {narrow ? w[0] : w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px bg-neutral-800">
        {cells.map((n) => {
          const c = civil(n)
          const inMonth = c.m === month
          const events = byDay.get(n) ?? []
          const isToday = n === today
          const isSel = selected === n
          const limit = 3
          return (
            <div
              key={n}
              role="button"
              tabIndex={0}
              aria-label={`${fmtDay(n, { weekday: 'long', month: 'long', day: 'numeric' })}, ${events.length} ${events.length === 1 ? 'entry' : 'entries'}`}
              aria-pressed={isSel}
              className={`relative flex flex-col gap-1 p-1 sm:p-1.5 h-16 sm:h-auto sm:min-h-[6.75rem] min-w-0 cursor-pointer outline-offset-[-2px] ${inMonth ? 'bg-neutral-950' : 'bg-black'} ${
                isSel ? 'ring-1 ring-inset ring-neutral-600' : ''
              }`}
              onClick={() => onSelect(n)}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(n)
                }
              }}
            >
              <span
                className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                  isToday ? 'bg-white text-black' : inMonth ? 'text-white' : 'text-neutral-600'
                }`}
              >
                {c.d}
              </span>
              {narrow ? (
                events.length > 0 && (
                  <div className="mt-auto flex flex-wrap items-center gap-[3px] px-0.5" aria-hidden>
                    {events.slice(0, 4).map((ev) => (
                      <span key={ev.key} className={`w-1.5 h-1.5 rounded-full border-[3px] ${ev.edge}`} />
                    ))}
                    {events.length > 4 && <span className="text-[9px] leading-none text-neutral-500 tabular-nums">+{events.length - 4}</span>}
                  </div>
                )
              ) : (
                <>
                  {events.slice(0, limit).map((ev) => (
                    <button
                      key={ev.key}
                      className={`w-full min-w-0 flex items-center gap-1 rounded border px-1 py-0.5 text-left ${ev.tone} hover:brightness-125`}
                      title={`${timeText(ev.at, prefs)} · ${ev.label}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        ev.open()
                      }}
                    >
                      {ev.reminder && <Bell size={9} className={`shrink-0 ${ev.ink}`} />}
                      <span className={`text-[10px] font-bold leading-tight truncate ${ev.ink}`}>{ev.label}</span>
                    </button>
                  ))}
                  {events.length > limit && (
                    <button
                      className="text-left px-1 text-[10px] font-bold text-neutral-500 hover:text-white"
                      onClick={(e) => {
                        e.stopPropagation()
                        onSelect(n)
                      }}
                    >
                      +{events.length - limit} more
                    </button>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ------------------------------------------------------------------ the selected day's list

function DayList({
  day,
  today,
  events,
  prefs,
  onClose,
}: {
  day: number | null
  today: number
  events: CalEvent[]
  prefs: TimePrefs
  onClose: (() => void) | null
}) {
  if (day === null)
    return (
      <section className="mt-4 rounded-2xl border border-neutral-800 bg-neutral-950 px-4 py-6">
        <p className="text-sm text-neutral-500 text-center">Select a day to see what's scheduled.</p>
      </section>
    )
  const sameYear = civil(day).y === civil(today).y
  return (
    <section className="cal-daylist mt-4 rounded-2xl border border-neutral-800 bg-neutral-950" aria-live="polite">
      <header className="flex items-center gap-3 px-4 pt-3.5 pb-2">
        <h3 className="text-sm font-semibold text-white">
          {day === today ? 'Today · ' : ''}
          {fmtDay(day, { weekday: 'long', month: 'long', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })}
        </h3>
        {events.length > 0 && <span className="text-xs text-neutral-500 tabular-nums">{events.length}</span>}
        {onClose && (
          <button className="ml-auto w-8 h-8 flex items-center justify-center rounded-lg text-neutral-500 hover:text-white hover:bg-neutral-800" aria-label="Close day" onClick={onClose}>
            <X size={14} />
          </button>
        )}
      </header>
      {events.length === 0 ? (
        <p className="px-4 pb-5 pt-1 text-sm text-neutral-500">No entries on this day.</p>
      ) : (
        <ul className="px-2 pb-2">
          {events.map((ev) => (
            <li key={ev.key}>
              <button className="w-full flex items-center gap-3 px-2 py-2.5 rounded-lg hover:bg-neutral-900 text-left min-w-0" onClick={ev.open}>
                <span className="w-16 shrink-0 text-xs text-neutral-500 tabular-nums">{timeText(ev.at, prefs)}</span>
                <span className={`self-stretch w-0 border-l-[3px] rounded-full ${ev.edge}`} aria-hidden />
                {ev.reminder && <Bell size={12} className="shrink-0 text-amber-400" aria-label="Reminder" />}
                <span className="flex-1 min-w-0 truncate text-sm text-white">{ev.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
