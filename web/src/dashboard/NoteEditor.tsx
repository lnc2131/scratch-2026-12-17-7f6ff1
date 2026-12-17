// "Edit note" sheet (ui-spec §3.16). Changes save when the sheet closes.
import { useEffect, useRef, useState } from 'react'
import { Archive, Bell, Copy, ImagePlus, List, MoreHorizontal, Pin, Printer, Tag as TagIcon, Trash2, Type, X } from 'lucide-react'
import { APP_NAME } from '../lib/brand'
import { archivePatch, fetchNoteReminder, newItemId, pinPatch, uploadMedia, type MessagePatch } from '../lib/data'
import { cardWhen, dueText } from '../lib/format'
import { useProfile } from '../lib/profile'
import { supabase } from '../lib/supabase'
import { tagColor } from '../lib/tagColors'
import { linesToItems } from '../lib/text'
import type { Message, Reminder, TodoItem } from '../lib/types'
import { Sheet } from '../components/Sheet'
import { useDash } from './context'
import { KeywordChips, ListItemsEditor } from './ListItemsEditor'
import { ReminderEditor } from './ReminderEditor'
import { TagMenu } from './TagMenu'

function AutoGrow(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [props.value])
  return <textarea ref={ref} rows={1} {...props} />
}

export function NoteEditor({ note, onClose, onReminderSet }: { note: Message | null; onClose: () => void; onReminderSet: () => void }) {
  const dash = useDash()
  const { timePrefs } = useProfile()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [items, setItems] = useState<TodoItem[]>([])
  const [keywords, setKeywords] = useState<string[]>([])
  const [kind, setKind] = useState<'note' | 'todo'>('note')
  const [current, setCurrent] = useState<Message | null>(null)
  const [menu, setMenu] = useState<'tags' | 'more' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [copied, setCopied] = useState(false)
  const [remindFor, setRemindFor] = useState<Partial<Reminder> | null>(null)
  const [linked, setLinked] = useState<Reminder | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (!note) return
    setCurrent(note)
    setTitle(note.title ?? '')
    setBody(note.content_type === 'todo' ? '' : note.body)
    setItems(note.todo_items?.length ? note.todo_items : [{ id: newItemId(), text: '', checked: false }])
    setKeywords(note.sms_keywords ?? [])
    setKind(note.content_type)
    setMenu(null)
    setConfirmDelete(false)
    setLinked(null)
    fetchNoteReminder(note.id).then(setLinked)
    if (window.matchMedia('(pointer: fine)').matches && note.content_type === 'note')
      setTimeout(() => {
        const el = bodyRef.current
        if (el) {
          el.focus()
          el.setSelectionRange(el.value.length, el.value.length)
        }
      }, 420)
  }, [note])

  // Escape closes an open menu before it closes the sheet.
  useEffect(() => {
    if (!menu) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setMenu(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [menu])

  const live = current ?? note
  const open = !!note

  function changes(): MessagePatch | null {
    if (!live) return null
    const patch: MessagePatch = {}
    const t = title.trim() || null
    if (kind !== live.content_type) patch.content_type = kind
    if (kind === 'todo') {
      const clean = items.filter((i) => i.text.trim())
      if (JSON.stringify(clean) !== JSON.stringify(live.todo_items ?? [])) patch.todo_items = clean
      if ((t ?? '') !== (live.content_type === 'todo' ? live.body : '')) patch.body = t ?? ''
      if (JSON.stringify(keywords) !== JSON.stringify(live.sms_keywords ?? [])) patch.sms_keywords = keywords
    } else if (body !== live.body) patch.body = body
    if (t !== (live.title ?? null)) patch.title = t
    return Object.keys(patch).length ? patch : null
  }

  /**
   * List items texted in while the editor was open are not in its baseline (live updates to the
   * open note are paused), so a plain write would drop them. Read the server copy and keep them.
   */
  async function withServerItems(patch: MessagePatch): Promise<MessagePatch> {
    if (!live || !patch.todo_items) return patch
    const { data } = await supabase.from('messages').select('todo_items').eq('id', live.id).maybeSingle()
    const server = (data?.todo_items ?? []) as TodoItem[]
    const known = new Set([...(live.todo_items ?? []), ...patch.todo_items].map((i) => i.id))
    const extras = server.filter((i) => !known.has(i.id))
    return extras.length ? { ...patch, todo_items: [...patch.todo_items, ...extras] } : patch
  }

  function close() {
    const patch = changes()
    const id = live?.id
    onClose()
    if (!id) return
    void (async () => {
      if (patch) await dash.patchNote(id, await withServerItems(patch))
      // Pick up anything that changed on the server while the sheet was open.
      await dash.refreshNote(id)
    })()
  }

  async function patchNow(patch: MessagePatch) {
    if (!live) return
    const p = await withServerItems({ ...(changes() ?? {}), ...patch })
    const extra = (p.todo_items ?? []).filter((i) => !items.some((x) => x.id === i.id))
    if (extra.length) setItems((prev) => [...prev, ...extra])
    dash.patchNote(live.id, p)
    setCurrent({ ...live, ...p })
  }

  async function addImages(files: FileList | null) {
    if (!live || !files?.length) return
    const existing = [live.media_url, ...(live.media_urls ?? [])].filter(Boolean) as string[]
    const room = 10 - existing.length
    if (room <= 0) return dash.toast('10 attachments is the most.')
    try {
      const { paths, firstType } = await uploadMedia(dash.userId, [...files].slice(0, room))
      const all = [...existing, ...paths]
      patchNow({ media_url: all[0], media_urls: all.slice(1), media_content_type: live.media_content_type ?? firstType })
    } catch {
      dash.toast("Couldn't upload that file.")
    }
  }

  function toggleKind() {
    if (kind === 'note') {
      const parsed = linesToItems(body, newItemId)
      setItems(parsed.length ? parsed : [{ id: newItemId(), text: '', checked: false }])
      setKind('todo')
    } else {
      setBody(
        items
          .filter((i) => i.text.trim())
          .map((i) => `${i.checked ? '[x]' : '[ ]'} ${i.text}`)
          .join('\n'),
      )
      setKind('note')
    }
    setMenu(null)
  }

  function plainText() {
    const head = title.trim() ? `${title.trim()}\n` : ''
    if (kind === 'todo') return head + items.map((i) => `${i.checked ? '☑' : '☐'} ${i.text}`).join('\n')
    return head + body
  }

  function print() {
    const w = window.open('', '_blank', 'width=720,height=900')
    if (!w) return
    const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)
    w.document.write(
      `<!doctype html><title>${esc(APP_NAME)}</title><body style="font-family:Courier New,monospace;font-weight:700;padding:40px;max-width:640px;margin:auto"><div style="font-size:12px;letter-spacing:.2em;opacity:.6">${esc(APP_NAME)}</div><pre style="white-space:pre-wrap;font:inherit;font-size:15px;line-height:1.6">${esc(plainText())}</pre></body>`,
    )
    w.document.close()
    w.focus()
    w.print()
  }

  if (!live) return null
  const when = cardWhen(live.sent_at, timePrefs)
  const tagIds = live.tag_ids

  const lead = (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="note-when">
          {when.day} · {when.time}
        </span>
        {linked && (
          <button className="note-pill is-amber" onClick={() => setRemindFor(linked)}>
            <Bell size={12} /> {dueText(linked.remind_at, timePrefs)}
          </button>
        )}
        {live.pinned && (
          <button className="note-pill is-amber" onClick={() => patchNow(pinPatch(false))} title="Unpin">
            <Pin size={12} className="rotate-[35deg]" /> Pinned
          </button>
        )}
        {live.archived && <span className="note-pill is-muted">Archived</span>}
      </div>
      {tagIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {tagIds.map((id) => {
            const t = dash.tagById.get(id)
            if (!t) return null
            const c = tagColor(t.color)
            return (
              <span key={id} className={`tag-choice inline-flex items-center gap-1 rounded-full border font-bold ${c.border} ${c.text} ${c.fill} tag-${c.key}`}>
                #{t.name}
                <button
                  aria-label={`Remove #${t.name}`}
                  className="opacity-70 hover:opacity-100"
                  onClick={() => {
                    const next = tagIds.filter((x) => x !== id)
                    dash.setNoteTags(live, next)
                    setCurrent({ ...live, tag_ids: next })
                  }}
                >
                  <X size={13} />
                </button>
              </span>
            )
          })}
        </div>
      )}
    </div>
  )

  const actions = (
    <div className="relative flex gap-2">
      <button className={`top-btn ${menu === 'tags' ? 'is-open' : ''}`} onClick={() => setMenu(menu === 'tags' ? null : 'tags')}>
        <TagIcon size={15} /> {tagIds.length ? `${tagIds.length} tag${tagIds.length > 1 ? 's' : ''}` : 'Tags'}
      </button>
      <button className={`top-btn is-round ${menu === 'more' ? 'is-open' : ''}`} onClick={() => setMenu(menu === 'more' ? null : 'more')} aria-label="More">
        <MoreHorizontal size={18} />
      </button>
      {menu && <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />}
      {menu === 'tags' && (
        <div className="absolute right-0 top-full mt-2 z-20">
          <TagMenu
            selected={tagIds}
            onToggle={(id, on) => {
              const next = on ? [...tagIds, id] : tagIds.filter((x) => x !== id)
              dash.setNoteTags(live, next)
              setCurrent({ ...live, tag_ids: next })
            }}
          />
        </div>
      )}
      {menu === 'more' && (
        <div className="absolute right-0 top-full mt-2 z-20 pop-menu" onClick={(e) => e.stopPropagation()}>
          <button className="pop-item" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={17} /> Add image
          </button>
          <button className="pop-item" onClick={toggleKind}>
            {kind === 'note' ? <List size={17} /> : <Type size={17} />} {kind === 'note' ? 'Turn into list' : 'Turn into note'}
          </button>
          <button
            className="pop-item"
            onClick={() => {
              setMenu(null)
              setRemindFor({ body: kind === 'todo' ? title.trim() || 'Your list' : body.slice(0, 300), message_id: kind === 'todo' ? live.id : null, send_list: kind === 'todo' })
            }}
          >
            <Bell size={17} /> Remind me
          </button>
          <button
            className="pop-item"
            onClick={async () => {
              await navigator.clipboard.writeText(plainText())
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          >
            <Copy size={17} /> {copied ? 'Copied' : 'Copy'}
          </button>
          <button className="pop-item" onClick={print}>
            <Printer size={17} /> Print
          </button>
          <button className={`pop-item ${live.pinned ? 'is-on' : ''}`} onClick={() => patchNow(pinPatch(!live.pinned))}>
            <Pin size={17} /> {live.pinned ? 'Unpin' : 'Pin'}
          </button>
          <button
            className="pop-item"
            onClick={() => {
              patchNow(archivePatch(!live.archived))
              setMenu(null)
              onClose()
            }}
          >
            <Archive size={17} /> {live.archived ? 'Unarchive' : 'Archive'}
          </button>
          <button
            className="pop-item is-danger"
            onClick={() => {
              setMenu(null)
              setConfirmDelete(true)
            }}
          >
            <Trash2 size={17} /> Delete
          </button>
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => addImages(e.target.files)} />
    </div>
  )

  return (
    <>
      <Sheet open={open} onClose={close} label="Edit note" height={0.9} headerLead={lead} headerActions={actions}>
        {confirmDelete ? (
          <div className="py-16 flex flex-col items-center gap-3 text-center">
            <div className="text-base font-semibold text-white">{kind === 'todo' ? 'Delete this list?' : 'Delete this note?'}</div>
            <div className="text-sm text-neutral-500">This cannot be undone.</div>
            <div className="flex gap-2 mt-2">
              <button autoFocus className="text-sm px-4 py-2 rounded-lg border border-neutral-700 text-neutral-300" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
              <button
                className="text-sm px-4 py-2 rounded-lg bg-red-500/10 border border-red-500/40 text-red-400 flex items-center gap-1.5"
                onClick={() => {
                  dash.removeNote(live.id)
                  onClose()
                }}
              >
                <Trash2 size={14} /> Delete
              </button>
            </div>
          </div>
        ) : kind === 'todo' ? (
          <div className="space-y-4 pb-4">
            <AutoGrow
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="List title (optional)"
              className="w-full bg-neutral-900 border border-neutral-700 rounded-xl px-4 py-3.5 text-base font-bold text-white outline-none focus:border-neutral-500 resize-none placeholder-neutral-600"
            />
            <ListItemsEditor items={items} onChange={setItems} />
            <KeywordChips value={keywords} onChange={setKeywords} />
          </div>
        ) : (
          <div className="pb-4">
            <AutoGrow value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" className="ed-title w-full bg-transparent outline-none resize-none text-white" />
            <textarea
              ref={bodyRef}
              value={body}
              onChange={(e) => {
                setBody(e.target.value)
                e.target.style.height = 'auto'
                e.target.style.height = `${e.target.scrollHeight}px`
              }}
              placeholder="Write something…"
              className="note-field w-full bg-transparent outline-none resize-none text-white min-h-[30vh]"
            />
          </div>
        )}
      </Sheet>
      <ReminderEditor
        reminder={remindFor && 'id' in remindFor ? (remindFor as Reminder) : null}
        draft={remindFor && !('id' in remindFor) ? remindFor : null}
        onClose={() => setRemindFor(null)}
        onChanged={() => {
          onReminderSet()
          if (live) fetchNoteReminder(live.id).then(setLinked)
        }}
      />
    </>
  )
}
