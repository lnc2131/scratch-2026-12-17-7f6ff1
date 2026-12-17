// Edit reminder sheet (ui-spec §5.10): message, segmented date/time, tags, repeat rule.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { nextOccurrence, parseReminder, ruleToRow, summarizeRule, type Rule } from '@shared/parse.ts'
import { setReminderTags, withParents } from '../lib/data'
import { cardWhen, dueText, fromZonedFields, zonedFields } from '../lib/format'
import { useProfile } from '../lib/profile'
import { supabase } from '../lib/supabase'
import { tagClasses } from '../lib/tagColors'
import type { Reminder } from '../lib/types'
import { Sheet } from '../components/Sheet'
import { useDash } from './context'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAY_WORDS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']

interface Fields {
  year: number
  month: number // 1..12
  day: number
  hour: number // 0..23
  minute: number
}

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
// "every 2 weeks" or "on the 15th" name no time of day, so those keep the Remind at time.
const hasTimeWords = (s: string) =>
  /\bat\s+\d{1,2}(?::\d{2})?\b|\b\d{1,2}(?::\d{2})?\s*[ap]\.?m\b|\b\d{1,2}:\d{2}\b|\b(?:noon|midnight|morning|afternoon|evening|night|tonight)\b/i.test(s)

/** Rebuild a stored rule into the words the parser reads back ("every 2 weeks on monday"). */
function ruleWords(r: Reminder['rule']): string {
  if (!r) return ''
  const n = r.interval > 1 ? `${r.interval} ` : ''
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[r.freq]
  if (r.freq === 'weekly' && r.by_weekday?.length) {
    const days = r.by_weekday.map((d) => DAY_WORDS[d])
    return r.interval > 1 ? `every ${n}weeks on ${days.join(' and ')}` : `every ${days.join(' and ')}`
  }
  if (r.freq === 'monthly' && r.nth && r.by_weekday?.length) {
    const nth = r.nth === -1 ? 'last' : ['first', 'second', 'third', 'fourth', 'fifth'][r.nth - 1]
    return `every ${nth} ${DAY_WORDS[r.by_weekday[0]]} of the month`
  }
  if (r.freq === 'monthly' && r.by_month_day) return `every month on the ${r.by_month_day}${['th', 'st', 'nd', 'rd'][r.by_month_day % 10 > 3 || [11, 12, 13].includes(r.by_month_day) ? 0 : r.by_month_day % 10]}`
  if (r.freq === 'yearly' && r.by_month !== null && r.by_month_day) return `every year on ${MONTHS[r.by_month]} ${r.by_month_day}`
  return r.interval > 1 ? `every ${n}${unit}s` : `every ${unit}`
}

function Segment({
  value,
  width,
  label,
  onStep,
  onType,
  inputRef,
}: {
  value: string
  width: string
  label: string
  onStep: (d: number) => void
  onType: (ch: string) => void
  inputRef?: (el: HTMLInputElement | null) => void
}) {
  return (
    <input
      ref={inputRef}
      aria-label={label}
      value={value}
      readOnly
      inputMode="numeric"
      className="bg-transparent text-center outline-none rounded focus:bg-neutral-700 caret-transparent"
      style={{ width }}
      onKeyDown={(e) => {
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault()
          onStep(e.key === 'ArrowUp' ? 1 : -1)
        } else if (/^[0-9a-z]$/i.test(e.key) && !e.metaKey && !e.ctrlKey) {
          e.preventDefault()
          onType(e.key)
        }
      }}
      onWheel={(e) => onStep(e.deltaY < 0 ? 1 : -1)}
    />
  )
}

function DateTimeField({ value, onChange, twelve }: { value: Fields; onChange: (f: Fields) => void; twelve: boolean }) {
  const refs = useRef<(HTMLInputElement | null)[]>([])
  const typed = useRef<{ seg: number; buf: string }>({ seg: -1, buf: '' })
  const focus = (i: number) => refs.current[i]?.focus()
  const clampDay = (f: Fields) => ({ ...f, day: Math.min(f.day, daysIn(f.year, f.month)) })
  const set = (patch: Partial<Fields>) => onChange(clampDay({ ...value, ...patch }))
  const wrap = (v: number, lo: number, hi: number) => (v < lo ? hi : v > hi ? lo : v)

  // Digits typed into a segment build up to its width, then focus moves on.
  function type(seg: number, ch: string, max: number, apply: (n: number) => void, width: number) {
    if (!/\d/.test(ch)) return
    const buf = typed.current.seg === seg ? typed.current.buf + ch : ch
    const n = Number(buf)
    if (n > max) {
      typed.current = { seg, buf: ch }
      apply(Number(ch))
      return
    }
    typed.current = { seg, buf }
    apply(n)
    if (buf.length >= width || n * 10 > max) {
      typed.current = { seg: -1, buf: '' }
      focus(seg + 1)
    }
  }

  const h12 = value.hour % 12 === 0 ? 12 : value.hour % 12
  const pm = value.hour >= 12
  return (
    <div className="flex items-center gap-1 bg-neutral-800 border border-neutral-700 rounded-md px-2.5 py-1.5 w-fit font-mono text-sm text-white">
      <Segment
        label="Month"
        width="3.2ch"
        value={MONTHS[value.month - 1]}
        inputRef={(el) => (refs.current[0] = el)}
        onStep={(d) => set({ month: wrap(value.month + d, 1, 12) })}
        onType={(ch) => {
          if (/\d/.test(ch)) return type(0, ch, 12, (n) => n >= 1 && set({ month: n }), 2)
          const buf = (typed.current.seg === 0 ? typed.current.buf : '') + ch.toLowerCase()
          const hit = MONTHS.findIndex((m) => m.toLowerCase().startsWith(buf))
          if (hit >= 0) {
            typed.current = { seg: 0, buf }
            set({ month: hit + 1 })
            if (MONTHS.filter((m) => m.toLowerCase().startsWith(buf)).length === 1) {
              typed.current = { seg: -1, buf: '' }
              focus(1)
            }
          }
        }}
      />
      <span className="text-neutral-500">/</span>
      <Segment
        label="Day"
        width="2.2ch"
        value={String(value.day)}
        inputRef={(el) => (refs.current[1] = el)}
        onStep={(d) => set({ day: wrap(value.day + d, 1, daysIn(value.year, value.month)) })}
        onType={(ch) => type(1, ch, daysIn(value.year, value.month), (n) => n >= 1 && set({ day: n }), 2)}
      />
      <span className="text-neutral-500">/</span>
      <Segment
        label="Year"
        width="4.4ch"
        value={String(value.year)}
        inputRef={(el) => (refs.current[2] = el)}
        onStep={(d) => set({ year: value.year + d })}
        onType={(ch) => type(2, ch, 9999, (n) => n >= 1000 && set({ year: n }), 4)}
      />
      <span className="text-neutral-600 mx-1">|</span>
      <Segment
        label="Hour"
        width="2.2ch"
        value={String(twelve ? h12 : value.hour).padStart(twelve ? 1 : 2, '0')}
        inputRef={(el) => (refs.current[3] = el)}
        onStep={(d) => set({ hour: (value.hour + d + 24) % 24 })}
        onType={(ch) =>
          twelve
            ? type(3, ch, 12, (n) => n >= 1 && set({ hour: (n % 12) + (pm ? 12 : 0) }), 2)
            : type(3, ch, 23, (n) => set({ hour: n }), 2)
        }
      />
      <span className="text-neutral-500">:</span>
      <Segment
        label="Minute"
        width="2.2ch"
        value={String(value.minute).padStart(2, '0')}
        inputRef={(el) => (refs.current[4] = el)}
        onStep={(d) => set({ minute: (value.minute + d + 60) % 60 })}
        onType={(ch) => type(4, ch, 59, (n) => set({ minute: n }), 2)}
      />
      {twelve && (
        <button
          ref={(el) => {
            refs.current[5] = el as unknown as HTMLInputElement
          }}
          className="ml-1 px-1.5 rounded text-xs font-bold bg-neutral-700 hover:bg-neutral-600"
          onClick={() => set({ hour: (value.hour + 12) % 24 })}
          onKeyDown={(e) => {
            if (/^[ap]$/i.test(e.key)) set({ hour: (value.hour % 12) + (e.key.toLowerCase() === 'p' ? 12 : 0) })
          }}
          aria-label="AM or PM"
        >
          {pm ? 'PM' : 'AM'}
        </button>
      )}
    </div>
  )
}

export function ReminderEditor({
  reminder,
  draft,
  onClose,
  onChanged,
}: {
  reminder: Reminder | null
  draft?: Partial<Reminder> | null
  onClose: () => void
  onChanged: () => void
}) {
  const dash = useDash()
  const { timePrefs } = useProfile()
  const tz = timePrefs.timezone
  const twelve = timePrefs.time_format !== '24h'
  const open = !!reminder || !!draft
  const [body, setBody] = useState('')
  const [when, setWhen] = useState<Fields>(() => zonedFields(new Date().toISOString(), tz))
  const [tagIds, setTagIds] = useState<string[]>([])
  const [repeat, setRepeat] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const src = reminder ?? draft ?? {}
    setBody(src.body ?? '')
    const at = src.remind_at ?? new Date(Date.now() + 3600_000).toISOString()
    const f = zonedFields(at, tz)
    setWhen(reminder ? f : { ...f, minute: 0 })
    setTagIds(src.tag_ids ?? [])
    setRepeat(reminder?.rule?.active ? ruleWords(reminder.rule) : '')
    setConfirm(false)
    setError('')
  }, [reminder, draft, open, tz])

  const at = useMemo(() => fromZonedFields(when, tz), [when, tz])

  // Repeat text → rule. Its time comes from "Remind at" unless the words name one.
  const parsed = useMemo((): { rule: Rule; summary: string; next: Date } | 'bad' | null => {
    const words = repeat.trim()
    if (!words) return null
    const p = parseReminder(`remind me ${/^every\b/i.test(words) ? words : `every ${words}`}`, at, tz, timePrefs.time_format)
    if (!p?.rule) return 'bad'
    const rule: Rule = hasTimeWords(words) ? p.rule : { ...p.rule, hour: when.hour, minute: when.minute }
    rule.startsAt = new Date(Math.min(at.getTime(), Date.now()))
    const first = nextOccurrence(rule, new Date(Math.max(at.getTime() - 60_000, Date.now())), tz)
    if (!first) return 'bad'
    return { rule, summary: summarizeRule(rule, timePrefs.time_format, new Date(), tz), next: first }
  }, [repeat, at, tz, when.hour, when.minute, timePrefs.time_format])

  async function save() {
    if (saving) return
    setError('')
    const text = body.trim()
    if (!text) return setError('Write what to remind you about.')
    if (parsed === 'bad') return setError("That repeat isn't clear. Try \"every Monday\" or \"every 2 weeks\".")
    const remindAt = parsed ? parsed.next : at
    if (!parsed && remindAt.getTime() < Date.now() - 60_000 && !reminder?.sent) return setError('Pick a time in the future.')
    setSaving(true)
    try {
      let ruleId = reminder?.rule_id ?? null
      if (parsed) {
        const row = {
          ...ruleToRow(parsed.rule),
          body: text,
          summary: parsed.summary,
          timezone: tz,
          active: true,
          message_id: reminder?.message_id ?? draft?.message_id ?? null,
          send_list: reminder?.send_list ?? draft?.send_list ?? false,
        }
        if (ruleId) {
          const { error } = await supabase.from('reminder_rules').update(row).eq('id', ruleId)
          if (error) throw error
        } else {
          const { data, error } = await supabase
            .from('reminder_rules')
            .insert({ ...row, user_id: dash.userId })
            .select('id')
            .single()
          if (error) throw error
          ruleId = data.id
        }
      } else if (ruleId) {
        await supabase.from('reminder_rules').update({ active: false }).eq('id', ruleId)
        ruleId = null
      }

      // Edit semantics (behavior-spec §1.4):
      // - A sent row whose repeat stays on: the edit goes to the rule and its one pending row.
      //   The sent row is history and is left alone.
      // - Otherwise the row takes the new time, and goes back to unsent only if that time is ahead.
      let id = reminder?.id
      let tagsBefore: string[] = reminder?.tag_ids ?? []
      const keepSentRow = !!(reminder?.sent && reminder.rule_id && parsed && ruleId === reminder.rule_id)
      if (keepSentRow) {
        const { data: pending } = await supabase.from('reminders').select('id').eq('rule_id', ruleId!).eq('sent', false).order('remind_at')
        const pendingIds = (pending ?? []).map((r) => r.id as string)
        if (pendingIds.length) {
          id = pendingIds[0]
          const { error } = await supabase.from('reminders').update({ body: text, remind_at: remindAt.toISOString() }).eq('id', id)
          if (error) throw error
          if (pendingIds.length > 1) await supabase.from('reminders').delete().in('id', pendingIds.slice(1))
          const { data: tagRows } = await supabase.from('reminder_tags').select('tag_id').eq('reminder_id', id)
          tagsBefore = (tagRows ?? []).map((r) => r.tag_id as string)
        } else {
          const { data, error } = await supabase
            .from('reminders')
            .insert({
              body: text,
              remind_at: remindAt.toISOString(),
              rule_id: ruleId,
              user_id: dash.userId,
              message_id: reminder!.message_id,
              send_list: reminder!.send_list,
              channel: reminder!.channel,
            })
            .select('id')
            .single()
          if (error) throw error
          id = data.id as string
          tagsBefore = []
        }
      } else {
        const fields: Record<string, unknown> = { body: text, remind_at: remindAt.toISOString(), rule_id: ruleId }
        if (remindAt.getTime() > Date.now()) Object.assign(fields, { sent: false, sent_at: null })
        if (id) {
          const { error } = await supabase.from('reminders').update(fields).eq('id', id)
          if (error) throw error
        } else {
          const { data, error } = await supabase
            .from('reminders')
            .insert({ ...fields, user_id: dash.userId, message_id: draft?.message_id ?? null, send_list: draft?.send_list ?? false })
            .select('id')
            .single()
          if (error) throw error
          id = data.id as string
        }
        // A rule keeps exactly one unsent row.
        if (ruleId) await supabase.from('reminders').delete().eq('rule_id', ruleId).eq('sent', false).neq('id', id)
      }
      // Repeat removed: its other pending rows must not fire.
      if (!parsed && reminder?.rule_id)
        await supabase.from('reminders').delete().eq('rule_id', reminder.rule_id).eq('sent', false).neq('id', reminder.id)
      await setReminderTags(id!, tagsBefore, withParents(tagIds, dash.tags))
      dash.toast(`Reminder set for ${dueText(remindAt.toISOString(), timePrefs)}.`)
      onChanged()
      onClose()
    } catch {
      setError("Couldn't save the reminder. Try again.")
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!reminder) return onClose()
    // Deleting a past (sent) occurrence leaves the repeat running; deleting the pending one stops it.
    if (reminder.rule_id && !reminder.sent) await supabase.from('reminder_rules').update({ active: false }).eq('id', reminder.rule_id)
    const { error } = await supabase.from('reminders').delete().eq('id', reminder.id)
    if (error) return setError("Couldn't delete it. Try again.")
    onChanged()
    onClose()
  }

  const lead = (
    <div className="text-lg font-bold" style={{ color: 'var(--n-fg)' }}>
      {reminder ? 'Edit reminder' : 'New reminder'}
      {reminder && <span className="text-neutral-500 font-normal text-sm"> · set {cardWhen(reminder.created_at, timePrefs).day}</span>}
    </div>
  )

  const footer = (
    <div className="flex items-center gap-2">
      {reminder &&
        (confirm ? (
          <>
            <span className="text-xs text-neutral-400">{reminder.rule_id && !reminder.sent ? 'Delete it and stop repeating?' : 'Delete this reminder?'}</span>
            <button className="text-xs px-3 py-2 rounded-lg border border-neutral-700 text-neutral-300" onClick={() => setConfirm(false)}>
              Keep
            </button>
            <button className="text-xs px-3 py-2 rounded-lg bg-red-500/10 border border-red-500/40 text-red-400 font-bold" onClick={remove}>
              Delete
            </button>
          </>
        ) : (
          <button className="w-9 h-9 rounded-lg border border-neutral-700 text-neutral-400 hover:text-red-400 flex items-center justify-center" onClick={() => setConfirm(true)} aria-label="Delete reminder">
            <Trash2 size={15} />
          </button>
        ))}
      <span className="flex-1" />
      <button className="text-sm px-4 py-2 rounded-lg border border-neutral-700 text-neutral-300" onClick={onClose}>
        Cancel
      </button>
      <button className="text-sm px-4 py-2 rounded-lg bg-white text-black font-bold disabled:opacity-50" disabled={saving} onClick={save}>
        Save
      </button>
    </div>
  )

  return (
    <Sheet open={open} onClose={onClose} label="Edit reminder" headerLead={lead} footer={footer}>
      <div className="space-y-5 pb-2">
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, 1000))}
          placeholder="Reminder message…"
          className="w-full min-h-[72px] bg-neutral-800 border border-neutral-700 rounded-xl px-3 py-3 text-sm text-white resize-none outline-none focus:border-neutral-500 placeholder-neutral-500"
        />
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-2">Remind at</div>
          <DateTimeField value={when} onChange={setWhen} twelve={twelve} />
        </div>
        {dash.tags.length > 0 && (
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-2">Tags</div>
            <div className="flex flex-wrap gap-1.5">
              {dash.tags.map((t) => {
                const on = tagIds.includes(t.id)
                return (
                  <button
                    key={t.id}
                    onClick={() => setTagIds(on ? tagIds.filter((x) => x !== t.id) : [...tagIds, t.id])}
                    className={`text-xs px-2.5 py-1 rounded-full border font-bold ${on ? `${tagClasses(t.color)} chip-active` : 'border-neutral-700 text-neutral-500 hover:text-neutral-300'}`}
                  >
                    #{t.name}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div>
          <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-2">Repeat</div>
          <input
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
            placeholder="every Monday — leave blank to happen once"
            className="w-full bg-neutral-800 border border-neutral-700 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-neutral-500 placeholder-neutral-500"
          />
          <p className={`mt-2 text-xs ${parsed === 'bad' ? 'text-red-400' : 'text-neutral-400'}`}>
            {parsed === null
              ? 'Happens once.'
              : parsed === 'bad'
                ? 'Not sure what that means. Try "every weekday", "every 2 weeks" or "every month on the 1st".'
                : `${parsed.summary} · next ${new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', month: 'short', day: 'numeric' }).format(parsed.next)}`}
          </p>
        </div>
        {error && <p className="text-sm text-red-400">{error}</p>}
      </div>
    </Sheet>
  )
}
