// "New note" sheet (ui-spec §3.17): Note, To-Do List or Reminder. Saves when closed.
import { useEffect, useRef, useState } from 'react'
import { Bell, List, Paperclip, Pin, StickyNote, X } from 'lucide-react'
import { hasPinToken } from '@shared/textrules.ts'
import { fetchMessage, newItemId, setMessageTags, uploadMedia, withParents } from '../lib/data'
import { callFunction, supabase } from '../lib/supabase'
import { tagClasses } from '../lib/tagColors'
import { hashtagNames, keywordTagIds, matchKey, withoutPinToken } from '../lib/text'
import type { Message, TodoItem } from '../lib/types'
import { Sheet } from '../components/Sheet'
import { useDash } from './context'
import { ListItemsEditor } from './ListItemsEditor'

type Mode = 'note' | 'todo' | 'reminder'

interface Draft {
  mode: Mode
  text: string
  title: string
  items: TodoItem[]
  pinned: boolean
  tagIds: string[]
  /** Fixed per draft, so a retried save finds the row it already made instead of adding a copy. */
  noteId: string
}

const blank = (tagIds: string[] = []): Draft => ({
  mode: 'note',
  text: '',
  title: '',
  items: [{ id: newItemId(), text: '', checked: false }],
  pinned: false,
  tagIds,
  noteId: crypto.randomUUID(),
})

export function Compose({ open, onClose, onCreated, defaultTagIds }: { open: boolean; onClose: () => void; onCreated: (m: Message | null) => void; defaultTagIds: string[] }) {
  const dash = useDash()
  const key = `app:composeDraft:${dash.userId}`
  const [d, setD] = useState<Draft>(blank())
  const [files, setFiles] = useState<File[]>([])
  const [thumbs, setThumbs] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const uploaded = useRef<{ files: File[]; media: { paths: string[]; firstType: string | null } } | null>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!open) return
    let restored: Draft | null = null
    try {
      restored = JSON.parse(localStorage.getItem(key) ?? 'null')
    } catch {
      restored = null
    }
    setD(restored ? { ...restored, noteId: restored.noteId ?? crypto.randomUUID() } : blank(defaultTagIds))
    setFiles([])
    setTimeout(() => textRef.current?.focus(), 380)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // Autosave the draft.
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => {
      const empty = !d.text.trim() && !d.title.trim() && !d.items.some((i) => i.text.trim())
      if (empty) localStorage.removeItem(key)
      else localStorage.setItem(key, JSON.stringify(d))
    }, 400)
    return () => clearTimeout(t)
  }, [d, open, key])

  useEffect(() => {
    const urls = files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : ''))
    setThumbs(urls)
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u))
  }, [files])

  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const isEmpty = d.mode === 'todo' ? !d.title.trim() && !d.items.some((i) => i.text.trim()) : !d.text.trim() && files.length === 0

  async function resolveTags(text: string): Promise<string[]> {
    const ids = new Set([...d.tagIds.filter((id) => dash.tagById.has(id)), ...keywordTagIds(text, dash.tags)])
    for (const name of hashtagNames(text)) {
      const existing = dash.tags.find((t) => matchKey(t.name) === matchKey(name))
      if (existing) ids.add(existing.id)
      else {
        const t = await dash.createTag(name)
        if (t) ids.add(t.id)
      }
    }
    return withParents([...ids], dash.tags)
  }

  async function save() {
    if (saving) return
    if (isEmpty) {
      localStorage.removeItem(key)
      onClose()
      return
    }
    setSaving(true)
    try {
      if (d.mode === 'reminder') {
        const tagText = d.tagIds.map((id) => dash.tagById.get(id)?.name).filter(Boolean).map((n) => ` #${n}`).join('')
        const text = /^\s*(#[\w-]+\s+)*remind\s+me\b/i.test(d.text) ? d.text : `remind me ${d.text}`
        const r = await callFunction<{ reply?: string; kind?: string }>('capture', { text: text + tagText, source: 'app' })
        if (!r.ok) throw new Error('capture failed')
        dash.toast(r.data.reply ?? 'Reminder set.')
        onCreated(null)
      } else {
        // A retry after a failed save reuses the files already uploaded for this set of attachments.
        let media = uploaded.current?.files === files ? uploaded.current.media : null
        if (!media && files.length) {
          media = await uploadMedia(dash.userId, files)
          uploaded.current = { files, media }
        }
        const id = d.noteId
        const now = new Date().toISOString()
        const isList = d.mode === 'todo'
        const hasPin = !isList && hasPinToken(d.text)
        const title = d.title.trim() || null
        const row = {
          id,
          user_id: dash.userId,
          source: 'app',
          content_type: isList ? 'todo' : 'note',
          body: isList ? (title ?? '') : withoutPinToken(d.text),
          title: isList ? title : null,
          todo_items: isList ? d.items.filter((i) => i.text.trim()) : null,
          pinned: d.pinned || hasPin,
          pinned_at: d.pinned || hasPin ? now : null,
          sent_at: now,
          media_url: media?.paths[0] ?? null,
          media_urls: media && media.paths.length > 1 ? media.paths.slice(1) : null,
          media_content_type: media?.firstType ?? null,
        }
        const { error } = await supabase.from('messages').insert(row)
        if (error?.code === '23505') {
          // An earlier try already made this note: bring it up to date with the draft instead.
          const { id: _id, user_id: _uid, sent_at: _sent, ...rest } = row
          const { error: again } = await supabase.from('messages').update(rest).eq('id', id)
          if (again) throw again
        } else if (error) throw error
        const tagIds = await resolveTags(isList ? `${title ?? ''} ${d.items.map((i) => i.text).join(' ')}` : d.text)
        if (tagIds.length) await setMessageTags(id, [], tagIds)
        onCreated(await fetchMessage(id))
        if (!isList && /https?:\/\//.test(d.text)) callFunction('fetch-link-preview', { message_id: id }).then(async () => onCreated(await fetchMessage(id)))
      }
      localStorage.removeItem(key)
      setD(blank())
      onClose()
    } catch {
      dash.toast("Couldn't save. Your draft is kept — try again.")
    } finally {
      setSaving(false)
    }
  }

  const modeBtn = (m: Mode, label: string, icon: React.ReactNode) => (
    <button
      key={m}
      onClick={() => set({ mode: m })}
      className={`text-sm py-2 rounded-lg border font-semibold flex items-center gap-1.5 ${d.mode === m ? 'px-3 bg-neutral-800 border-neutral-600 text-white' : 'px-2.5 border-neutral-800 text-neutral-500 hover:text-neutral-300'}`}
      aria-label={label}
    >
      {icon}
      {d.mode === m && label}
    </button>
  )

  const header = (
    <div className="flex items-center gap-2">
      {modeBtn('note', 'Note', <StickyNote size={15} />)}
      {modeBtn('todo', 'To-Do List', <List size={15} />)}
      {modeBtn('reminder', 'Reminder', <Bell size={15} />)}
      {d.mode !== 'reminder' && (
        <button
          onClick={() => set({ pinned: !d.pinned })}
          className={`ml-auto text-sm py-2 px-2.5 rounded-lg border font-semibold flex items-center gap-1.5 ${d.pinned ? 'border-amber-500/40 bg-amber-500/15 text-amber-400' : 'border-neutral-800 text-neutral-500'}`}
          aria-pressed={d.pinned}
          aria-label="Pin"
        >
          <Pin size={15} />
        </button>
      )}
    </div>
  )

  const footer = (
    <div className="flex items-center gap-3">
      <span className="text-[11px] text-neutral-600 flex-1">Saves when you close it · ⌘↵</span>
      <button
        className="text-sm px-4 py-2 rounded-lg border border-neutral-700 text-neutral-300"
        onClick={() => {
          localStorage.removeItem(key)
          setD(blank())
          onClose()
        }}
      >
        Discard
      </button>
      <button className="text-sm px-4 py-2 rounded-lg bg-white text-black font-bold disabled:opacity-50" disabled={saving} onClick={save}>
        {d.mode === 'reminder' ? 'Set Reminder' : 'Save'}
      </button>
    </div>
  )

  return (
    <Sheet open={open} onClose={save} label="New note" height={0.9} headerLead={header} footer={footer}>
      <div className="space-y-4 pb-2">
        {d.mode === 'todo' ? (
          <>
            <input
              value={d.title}
              onChange={(e) => set({ title: e.target.value })}
              placeholder="What is this list?"
              className="w-full bg-neutral-900 border border-neutral-700 rounded-xl px-4 py-3.5 text-base font-bold text-white outline-none focus:border-neutral-500 placeholder-neutral-600"
            />
            <ListItemsEditor items={d.items} onChange={(items) => set({ items })} />
          </>
        ) : (
          <textarea
            ref={textRef}
            value={d.text}
            onChange={(e) => set({ text: e.target.value })}
            placeholder={d.mode === 'reminder' ? 'e.g. remind me to call John in 30 minutes' : "What's on your mind?"}
            className="note-field w-full min-h-[28vh] bg-transparent outline-none resize-none text-white"
          />
        )}

        {d.mode !== 'reminder' && (
          <div className="flex flex-wrap items-center gap-2">
            <button className="w-7 h-7 rounded-lg border border-neutral-700 text-neutral-400 hover:text-white flex items-center justify-center" onClick={() => fileRef.current?.click()} aria-label="Attach images or PDF">
              <Paperclip size={14} />
            </button>
            {files.map((f, i) => (
              <div key={i} className="relative">
                {thumbs[i] ? (
                  <img src={thumbs[i]} alt="" className="w-16 h-16 rounded-lg object-cover" />
                ) : (
                  <div className="w-16 h-16 rounded-lg bg-neutral-800 border border-neutral-700 text-[10px] text-neutral-400 flex items-center justify-center p-1 text-center break-all">{f.name}</div>
                )}
                <button
                  className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-neutral-800 border border-neutral-600 text-white flex items-center justify-center"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                  aria-label="Remove attachment"
                >
                  <X size={10} />
                </button>
              </div>
            ))}
            <input
              ref={fileRef}
              type="file"
              accept="image/*,application/pdf"
              multiple
              hidden
              onChange={(e) => {
                setFiles((cur) => [...cur, ...[...(e.target.files ?? [])]].slice(0, 10))
                e.target.value = ''
              }}
            />
          </div>
        )}

        {dash.tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {dash.tags.map((t) => {
              const on = d.tagIds.includes(t.id)
              return (
                <button
                  key={t.id}
                  onClick={() => set({ tagIds: on ? d.tagIds.filter((x) => x !== t.id) : [...d.tagIds, t.id] })}
                  className={`text-xs px-2.5 py-1 rounded-full border font-bold ${on ? `${tagClasses(t.color)} chip-active` : 'border-neutral-800 text-neutral-500 hover:text-neutral-300'}`}
                >
                  #{t.name}
                </button>
              )
            })}
          </div>
        )}
      </div>
    </Sheet>
  )
}
