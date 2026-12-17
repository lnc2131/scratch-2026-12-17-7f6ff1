// Bulk select action bar (ui-spec §2.12).
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Archive, ArchiveRestore, CheckCheck, RotateCcw, Tag as TagIcon, Trash2, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { withParents } from '../lib/data'
import { tagColor } from '../lib/tagColors'
import type { Message } from '../lib/types'
import { Sheet } from '../components/Sheet'
import { useDash } from './context'

export function BulkBar({ ids, notes, inArchive, onDone, onCancel }: { ids: Set<string>; notes: Message[]; inArchive: boolean; onDone: () => void; onCancel: () => void }) {
  const { tags, toast } = useDash()
  const picked = notes.filter((m) => ids.has(m.id))
  const n = picked.length
  const allDone = n > 0 && picked.every((m) => m.done)
  const [confirm, setConfirm] = useState(false)
  const [tagging, setTagging] = useState(false)
  const [chosen, setChosen] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const idList = picked.map((m) => m.id)

  useEffect(() => {
    if (!confirm) return
    const on = (e: KeyboardEvent) => e.key === 'Escape' && setConfirm(false)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [confirm])

  async function run(job: () => PromiseLike<{ error: unknown }>, msg: string) {
    setBusy(true)
    const { error } = await job()
    setBusy(false)
    if (error) toast("Couldn't update those notes.")
    else {
      toast(msg)
      onDone()
    }
  }

  const now = () => new Date().toISOString()
  const acts = [
    { key: 'tag', label: 'Tag', icon: <TagIcon size={21} />, disabled: n === 0, on: () => setTagging(true) },
    inArchive
      ? { key: 'unarchive', label: 'Unarchive', icon: <ArchiveRestore size={21} />, disabled: n === 0, on: () => run(() => supabase.from('messages').update({ archived: false, archived_at: null }).in('id', idList), `Unarchived ${n}.`) }
      : { key: 'archive', label: 'Archive', icon: <Archive size={21} />, disabled: n === 0, on: () => run(() => supabase.from('messages').update({ archived: true, archived_at: now() }).in('id', idList), `Archived ${n}.`) },
    allDone
      ? { key: 'putback', label: 'Put back', icon: <RotateCcw size={21} />, disabled: n === 0, on: () => run(() => supabase.from('messages').update({ done: false }).in('id', idList), `Put back ${n}.`) }
      : { key: 'crossoff', label: 'Cross off', icon: <CheckCheck size={21} />, disabled: n === 0, on: () => run(() => supabase.from('messages').update({ done: true }).in('id', idList), `Crossed off ${n}.`) },
    { key: 'delete', label: 'Delete', icon: <Trash2 size={21} />, disabled: n === 0, danger: true, on: () => setConfirm(true) },
  ]

  return createPortal(
    <>
      <div className="bulk-bar fixed left-1/2 -translate-x-1/2 bottom-5 z-[65] w-[calc(100%-2rem)] max-w-xl rounded-2xl border border-neutral-700 bg-neutral-900 shadow-2xl px-3 py-2.5 flex items-center gap-2">
        <button className="w-9 h-9 rounded-full text-neutral-400 hover:text-white flex items-center justify-center" onClick={onCancel} aria-label="Stop selecting">
          <X size={18} />
        </button>
        <span key={n} className="bulk-count text-sm font-bold text-white tabular-nums w-20">
          {n} picked
        </span>
        <div className="flex-1 flex justify-end gap-1">
          {acts.map((a, i) => (
            <button
              key={a.key}
              disabled={a.disabled || busy}
              onClick={a.on}
              style={{ animationDelay: `${i * 40}ms` }}
              className={`bulk-act flex flex-col items-center gap-0.5 px-2.5 py-1 rounded-xl text-[11px] font-bold disabled:opacity-40 hover:bg-neutral-800 ${a.danger ? 'text-red-400' : 'text-neutral-200'}`}
            >
              {a.icon}
              {a.label}
            </button>
          ))}
        </div>
      </div>

      {confirm && (
        <div className="fixed inset-0 z-[75] bg-black/70 flex items-center justify-center p-4" onClick={() => setConfirm(false)}>
          <div className="w-full max-w-sm rounded-2xl border border-neutral-700 bg-neutral-900 p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-base font-bold text-white">
              Delete {n} note{n === 1 ? '' : 's'}?
            </h3>
            <p className="text-sm text-neutral-400">They're gone for good. Archive keeps them out of sight instead.</p>
            <div className="flex justify-end gap-2 pt-1">
              <button autoFocus className="px-4 py-2 rounded-lg border border-neutral-700 text-sm text-neutral-300" onClick={() => setConfirm(false)}>
                Cancel
              </button>
              <button
                className="px-4 py-2 rounded-lg bg-red-500 text-white text-sm font-bold flex items-center gap-1.5"
                onClick={() => {
                  setConfirm(false)
                  run(() => supabase.from('messages').delete().in('id', idList), `Deleted ${n}.`)
                }}
              >
                <Trash2 size={14} /> Delete
              </button>
            </div>
          </div>
        </div>
      )}

      <Sheet
        open={tagging}
        onClose={() => setTagging(false)}
        label="Add tags"
        headerLead={<div className="text-lg font-bold" style={{ color: 'var(--n-fg)' }}>Add tags to {n} note{n === 1 ? '' : 's'}</div>}
        footer={
          <div className="flex justify-end">
            <button
              className="px-4 py-2 rounded-lg bg-white text-black text-sm font-bold disabled:opacity-50"
              disabled={!chosen.length || busy}
              onClick={async () => {
                const tagIds = withParents(chosen, tags)
                const rows = idList.flatMap((message_id) => tagIds.map((tag_id) => ({ message_id, tag_id })))
                setTagging(false)
                setChosen([])
                await run(() => supabase.from('message_tags').upsert(rows, { onConflict: 'message_id,tag_id', ignoreDuplicates: true }), `Tagged ${n}.`)
              }}
            >
              Add tags
            </button>
          </div>
        }
      >
        <div className="space-y-1 pb-2">
          {tags.map((t) => {
            const on = chosen.includes(t.id)
            return (
              <label key={t.id} className="flex items-center gap-3 px-2 py-2.5 rounded-xl hover:bg-neutral-800 cursor-pointer">
                <input type="checkbox" checked={on} onChange={() => setChosen(on ? chosen.filter((x) => x !== t.id) : [...chosen, t.id])} className="w-4 h-4 accent-white" />
                <span className="w-2.5 h-2.5 rounded-full" style={{ background: tagColor(t.color).swatch }} />
                <span className="text-sm font-bold text-white">
                  {t.parent_tag_id ? '↳ ' : ''}#{t.name}
                </span>
              </label>
            )
          })}
          {tags.length === 0 && <p className="text-sm text-neutral-500 px-2">No tags yet. Use Add Tag first.</p>}
        </div>
      </Sheet>
    </>,
    document.body,
  )
}
