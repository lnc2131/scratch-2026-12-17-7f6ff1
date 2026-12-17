// Reminder card (ui-spec §3.13).
import { memo } from 'react'
import { Bell, Repeat } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { dueText, relativeTime } from '../lib/format'
import { useProfile } from '../lib/profile'
import { RichText } from '../lib/text'
import type { Reminder } from '../lib/types'
import { useDash } from './context'
import { CardWhen, TagPills } from './NoteCard'

function ReminderCardImpl({ reminder: r, onChanged }: { reminder: Reminder; onChanged: () => void }) {
  const { tagById, openReminder, compact, terms } = useDash()
  const { timePrefs } = useProfile()
  const past = !r.sent && new Date(r.remind_at).getTime() < Date.now() - 60_000
  const state = r.sent ? 'sent' : past ? 'past' : 'upcoming'
  const wrap = {
    upcoming: 'bg-neutral-900 border-neutral-600 hover:border-neutral-500',
    sent: 'bg-neutral-900 border-green-900/40',
    past: 'bg-neutral-900 border-neutral-700/60 opacity-60',
  }[state]
  const chip = {
    upcoming: 'bg-neutral-800 border border-neutral-700',
    sent: 'bg-green-500/[0.08] border border-green-500/20',
    past: 'bg-neutral-800/50 border border-neutral-800',
  }[state]

  async function stopRepeating(e: React.MouseEvent) {
    e.stopPropagation()
    if (!r.rule_id) return
    await supabase.from('reminder_rules').update({ active: false }).eq('id', r.rule_id)
    onChanged()
  }

  return (
    <div
      className={`note-card relative rounded-xl border overflow-hidden transition-all duration-200 cursor-pointer select-none ${wrap}`}
      onClick={() => openReminder(r)}
    >
      <div className="card-head flex items-center justify-between gap-2 px-3 pt-3 pb-1">
        <CardWhen iso={r.created_at} />
        <Bell size={12} className="text-neutral-500 shrink-0" />
      </div>
      <div className={`note-text whitespace-pre-wrap break-words px-3 pb-2 text-white ${r.sent || past ? 'line-through' : ''} ${compact ? 'line-clamp-4' : ''}`}>
        <RichText text={r.body} terms={terms} />
      </div>
      {(r.send_list || (r.rule && r.rule.active)) && (
        <div className="flex flex-wrap items-center gap-1.5 px-3 pb-2">
          {r.send_list && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-neutral-800 border border-neutral-700 text-neutral-300">Texts the list</span>
          )}
          {r.rule?.active && (
            <>
              <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-neutral-800 border border-neutral-700 text-neutral-300">
                <Repeat size={10} /> {r.rule.summary}
              </span>
              <button className="text-[10px] text-neutral-500 hover:text-red-400" onClick={stopRepeating}>
                Stop repeating
              </button>
            </>
          )}
        </div>
      )}
      <TagPills ids={r.tag_ids} tagById={tagById} />
      <div className={`mx-3 mb-3 mt-1 px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 ${chip}`}>
        <span className={`flex items-center gap-1.5 text-xs font-semibold truncate ${state === 'sent' ? 'text-green-400' : state === 'past' ? 'text-neutral-500' : 'text-white'}`}>
          <Bell size={11} className="shrink-0" />
          <span className="truncate">{dueText(r.remind_at, timePrefs)}</span>
        </span>
        <span className={`text-xs tabular-nums shrink-0 ${state === 'sent' ? 'text-green-400' : 'text-neutral-500'}`}>
          {state === 'sent' ? 'Sent' : relativeTime(r.remind_at, timePrefs.timezone)}
        </span>
      </div>
    </div>
  )
}

export const ReminderCard = memo(ReminderCardImpl)
