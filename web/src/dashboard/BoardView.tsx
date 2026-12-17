// Board view (ui-spec §2.11): one column per main tag, then No Tag, then Archive.
// Dragging a card to another column re-tags it; phones get arrow buttons instead of drag.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, ArrowLeft, ArrowRight, Link as LinkIcon, Paperclip, Pin, Undo2 } from 'lucide-react'
import { allMedia, archivePatch, todoProgress } from '../lib/data'
import { useProfile } from '../lib/profile'
import { tagColor } from '../lib/tagColors'
import { domainOf, matchKey, RichText, stripTagText } from '../lib/text'
import type { Message, Tag } from '../lib/types'
import { useDash } from './context'
import { beginDrag, useClickGuard } from './FlexGrid'
import { CardWhen, TagPills } from './NoteCard'
import { sortTags } from './TagBar'

type ColumnKind = 'tag' | 'none' | 'archive'

interface Column {
  id: string
  kind: ColumnKind
  tag: Tag | null
  label: string
  notes: Message[]
}

interface Drag {
  note: Message
  from: string
  left: number
  top: number
  width: number
  px: number
  py: number
}

const NARROW = '(max-width: 639px)'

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

const columnName = (c: Column) => (c.kind === 'tag' ? `#${c.label}` : c.label)

export function BoardView({ notes, onTagged }: { notes: Message[]; onTagged: () => void }) {
  const { tags, tagById, setNoteTags, patchNote, openNote, toast } = useDash()
  const { profile } = useProfile()
  const narrow = useNarrow()

  const columns = useMemo(() => {
    const main = sortTags(
      tags.filter((t) => !t.parent_tag_id),
      profile?.tag_order ?? 'created',
    )
    const list: Column[] = [
      ...main.map((t) => ({ id: t.id, kind: 'tag' as const, tag: t, label: t.name, notes: [] as Message[] })),
      { id: 'none', kind: 'none', tag: null, label: 'No Tag', notes: [] },
      { id: 'archive', kind: 'archive', tag: null, label: 'Archive', notes: [] },
    ]
    const byId = new Map(list.map((c) => [c.id, c]))
    const seen = new Set<string>()
    for (const n of notes) {
      if (seen.has(n.id)) continue
      seen.add(n.id)
      if (n.archived) {
        byId.get('archive')!.notes.push(n)
        continue
      }
      let placed = false
      const mains = new Set<string>()
      for (const id of n.tag_ids) {
        const t = tagById.get(id)
        if (t) mains.add(t.parent_tag_id ?? t.id)
      }
      for (const id of mains) {
        const c = byId.get(id)
        if (c) {
          c.notes.push(n)
          placed = true
        }
      }
      if (!placed) byId.get('none')!.notes.push(n)
    }
    return list
  }, [tags, tagById, notes, profile?.tag_order])

  const columnsRef = useRef(columns)
  columnsRef.current = columns

  // ---------------------------------------------------------------- moving a card
  const [landed, setLanded] = useState<{ id: string; col: string } | null>(null)
  useEffect(() => {
    if (!landed) return
    const t = setTimeout(() => setLanded(null), 600)
    return () => clearTimeout(t)
  }, [landed])

  async function move(note: Message, fromId: string, toId: string) {
    if (fromId === toId) return
    const from = columnsRef.current.find((c) => c.id === fromId)
    const to = columnsRef.current.find((c) => c.id === toId)
    if (!from || !to) return
    setLanded({ id: note.id, col: to.id })
    if (to.kind === 'archive') {
      await patchNote(note.id, archivePatch(true))
      toast('Archived')
      return
    }
    let ids = note.tag_ids
    if (from.kind === 'tag' && from.tag) {
      const src = from.tag.id
      ids = ids.filter((id) => id !== src && tagById.get(id)?.parent_tag_id !== src)
    }
    if (to.kind === 'none') ids = []
    else if (to.tag) {
      const dst = to.tag.id
      if (!ids.some((id) => id === dst || tagById.get(id)?.parent_tag_id === dst)) ids = [...ids, dst]
    }
    const changed = ids.length !== note.tag_ids.length || ids.some((id) => !note.tag_ids.includes(id))
    if (changed) {
      await setNoteTags(note, ids)
      onTagged()
    }
    if (note.archived) await patchNote(note.id, archivePatch(false))
    toast(`Moved to ${columnName(to)}`)
  }

  async function setArchived(note: Message, archived: boolean) {
    await patchNote(note.id, archivePatch(archived))
    toast(archived ? 'Archived' : 'Restored')
  }

  // ---------------------------------------------------------------- desktop drag
  const [drag, setDrag] = useState<Drag | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const overRef = useRef<string | null>(null)
  const pointer = useRef({ x: 0, y: 0 })
  const strip = useRef<HTMLDivElement>(null)
  const colEls = useRef(new Map<string, HTMLElement>())
  const guard = useClickGuard()

  const place = (el: HTMLDivElement | null) => {
    const d = dragRef.current
    if (el && d) el.style.transform = `translate3d(${pointer.current.x - d.px}px, ${pointer.current.y - d.py}px, 0)`
  }
  const ghostRef = useRef<HTMLDivElement | null>(null)

  const hit = (x: number, y: number) => {
    for (const [id, el] of colEls.current) {
      const r = el.getBoundingClientRect()
      if (x >= r.left && x <= r.right && y >= r.top - 24 && y <= r.bottom + 48) return id
    }
    return null
  }

  const end = (commit: boolean) => {
    const d = dragRef.current
    const to = overRef.current
    dragRef.current = null
    overRef.current = null
    guard.arm()
    setDrag(null)
    setOver(null)
    if (commit && d && to && to !== d.from) move(d.note, d.from, to)
  }

  const onCardDown = (note: Message, from: string) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (narrow) return
    const el = e.currentTarget
    beginDrag(
      e,
      {
        start: (x, y) => {
          const r = el.getBoundingClientRect()
          const d: Drag = { note, from, left: r.left, top: r.top, width: r.width, px: x, py: y }
          dragRef.current = d
          overRef.current = from
          pointer.current = { x, y }
          setDrag(d)
          setOver(from)
        },
        move: (x, y) => {
          pointer.current = { x, y }
          place(ghostRef.current)
          const id = hit(x, y)
          if (id !== overRef.current) {
            overRef.current = id
            setOver(id)
          }
        },
        drop: () => end(true),
        cancel: () => end(false),
      },
      { scroller: strip.current },
    )
  }

  // ---------------------------------------------------------------- phone pager
  const [page, setPage] = useState(0)
  const onStripScroll = () => {
    const s = strip.current
    if (!s || !narrow) return
    const p = Math.round(s.scrollLeft / Math.max(1, s.clientWidth))
    if (p !== page) setPage(p)
  }
  const goTo = (i: number) => {
    const s = strip.current
    if (s) s.scrollTo({ left: i * s.clientWidth, behavior: 'smooth' })
  }

  return (
    <div className="feed-view board-view">
      <div
        ref={strip}
        onScroll={onStripScroll}
        className="board-strip flex gap-2 overflow-x-auto snap-x snap-mandatory max-sm:[scrollbar-width:none] max-sm:[&::-webkit-scrollbar]:hidden max-sm:-mx-5 max-sm:gap-0 sm:grid sm:overflow-x-auto pb-2"
        style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(210px, 1fr))` }}
      >
        {columns.map((c, i) => {
          const color = c.tag ? tagColor(c.tag.color) : null
          const isOver = !!drag && over === c.id
          const head = color ? `${color.border} ${color.fill} tag-edge tag-${color.key}` : 'border-neutral-800 bg-neutral-900'
          const prev = columns[i - 1]
          const next = columns[i + 1]
          return (
            <section
              key={c.id}
              ref={(el) => {
                if (el) colEls.current.set(c.id, el)
                else colEls.current.delete(c.id)
              }}
              aria-label={columnName(c)}
              className="board-col relative flex flex-col min-w-0 w-screen shrink-0 snap-start max-sm:px-5 sm:w-auto sm:shrink sm:flex-1"
            >
              <div className={`board-head flex items-center gap-2 px-3 py-2.5 rounded-xl border mb-3 ${head}`}>
                {c.kind === 'archive' && <Archive size={12} className="text-neutral-400 shrink-0" />}
                <span className={`text-xs font-bold uppercase tracking-wider truncate ${color ? color.text : 'text-neutral-400'}`}>{c.label}</span>
                {(c.kind !== 'archive' || c.notes.length > 0) && (
                  <span className="ml-auto text-xs text-neutral-600 font-medium tabular-nums">{c.notes.length}</span>
                )}
              </div>
              <div
                className={`board-list flex-1 rounded-xl border transition-all duration-150 p-1.5 flex flex-col gap-2 min-h-32 ${
                  isOver ? 'is-over border-neutral-600 bg-neutral-900/60' : 'border-neutral-900'
                }`}
              >
                {c.notes.map((note) => (
                  <BoardCard
                    key={note.id}
                    note={note}
                    dragging={drag?.note.id === note.id && drag.from === c.id}
                    landed={landed?.id === note.id && landed.col === c.id}
                    onPointerDown={onCardDown(note, c.id)}
                    onClickCapture={guard.onClickCapture}
                    onOpen={() => openNote(note)}
                    onArchive={() => setArchived(note, !note.archived)}
                    left={prev ? { label: columnName(prev), go: () => move(note, c.id, prev.id) } : null}
                    right={next ? { label: columnName(next), go: () => move(note, c.id, next.id) } : null}
                  />
                ))}
                {c.notes.length === 0 && (
                  <p className="m-auto px-3 py-6 text-center text-xs text-neutral-600">
                    {narrow ? 'No notes' : c.kind === 'archive' ? 'Drag here to archive' : 'Drag notes here'}
                  </p>
                )}
              </div>
            </section>
          )
        })}
      </div>

      {narrow && columns.length > 1 && (
        <div className="flex justify-center gap-1.5 pt-3" role="tablist" aria-label="Board columns">
          {columns.map((c, i) => (
            <button
              key={c.id}
              role="tab"
              aria-selected={i === page}
              aria-label={columnName(c)}
              className="p-1"
              onClick={() => goTo(i)}
            >
              <span className={`block w-1.5 h-1.5 rounded-full transition-colors ${i === page ? 'bg-white' : 'bg-neutral-700'}`} />
            </button>
          ))}
        </div>
      )}

      {drag && (
        <div
          ref={(el) => {
            ghostRef.current = el
            place(el)
          }}
          className="board-ghost fixed z-[60] pointer-events-none"
          style={{ left: drag.left, top: drag.top, width: drag.width }}
          aria-hidden
        >
          <div className="board-card relative rounded-xl border bg-neutral-900 p-3 border-neutral-600">
            <CardBody note={drag.note} />
          </div>
        </div>
      )}
    </div>
  )
}

interface Step {
  label: string
  go: () => void
}

function BoardCard({
  note,
  dragging,
  landed,
  onPointerDown,
  onClickCapture,
  onOpen,
  onArchive,
  left,
  right,
}: {
  note: Message
  dragging: boolean
  landed: boolean
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void
  onClickCapture: (e: React.MouseEvent) => void
  onOpen: () => void
  onArchive: () => void
  left: Step | null
  right: Step | null
}) {
  const state = dragging ? 'border-neutral-700 opacity-40 scale-75' : 'border-neutral-800 hover:border-neutral-700'
  const stop = (e: React.SyntheticEvent) => e.stopPropagation()
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={note.title || note.body.slice(0, 80) || 'Note'}
      className={`board-card group relative rounded-xl border bg-neutral-900 p-3 max-sm:px-3.5 max-sm:pt-3.5 max-sm:pb-4 cursor-pointer select-none transition-all duration-150 ease-out ${state} ${
        landed ? 'is-landed' : ''
      } ${note.done && !dragging ? 'opacity-60' : ''}`}
      onPointerDown={onPointerDown}
      onClickCapture={onClickCapture}
      onDragStart={(e) => e.preventDefault()}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen()
        }
      }}
    >
      <button
        className="board-archive max-sm:hidden absolute top-2 right-2 w-7 h-7 rounded-lg flex items-center justify-center text-neutral-500 hover:text-white hover:bg-neutral-800 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
        aria-label={note.archived ? 'Unarchive' : 'Archive'}
        title={note.archived ? 'Unarchive' : 'Archive'}
        onPointerDown={stop}
        onClick={(e) => {
          e.stopPropagation()
          onArchive()
        }}
      >
        {note.archived ? <Undo2 size={13} /> : <Archive size={13} />}
      </button>

      <CardBody note={note} />

      <div className="sm:hidden mt-3.5 flex items-center gap-2" onPointerDown={stop}>
        <MoveButton step={left} dir="left" />
        <MoveButton step={right} dir="right" />
        <button
          className="ml-auto h-9 px-3 rounded-lg border border-neutral-800 text-neutral-400 active:scale-95 flex items-center gap-1.5 text-xs font-bold"
          aria-label={note.archived ? 'Unarchive' : 'Archive'}
          onClick={(e) => {
            e.stopPropagation()
            onArchive()
          }}
        >
          {note.archived ? <Undo2 size={14} /> : <Archive size={14} />}
          {note.archived ? 'Restore' : 'Archive'}
        </button>
      </div>
    </div>
  )
}

function MoveButton({ step, dir }: { step: Step | null; dir: 'left' | 'right' }) {
  const Icon = dir === 'left' ? ArrowLeft : ArrowRight
  return (
    <button
      className="h-9 min-w-9 max-w-[8.5rem] px-2.5 rounded-lg border border-neutral-800 text-neutral-400 active:scale-95 disabled:opacity-30 flex items-center justify-center gap-1.5 text-xs font-bold"
      disabled={!step}
      aria-label={step ? `Move to ${step.label}` : dir === 'left' ? 'No column to the left' : 'No column to the right'}
      onClick={(e) => {
        e.stopPropagation()
        step?.go()
      }}
    >
      {dir === 'left' && <Icon size={14} className="shrink-0" />}
      {step && <span className="truncate">{step.label}</span>}
      {dir === 'right' && <Icon size={14} className="shrink-0" />}
    </button>
  )
}

/** Compact card content: date, clamped text, list preview, attachments, tags. */
function CardBody({ note }: { note: Message }) {
  const { tagById, terms, openLink } = useDash()
  const { profile } = useProfile()
  const isList = note.content_type === 'todo'
  const text = useMemo(() => {
    if (!profile?.strip_tag_text) return note.body
    const keys = new Set<string>()
    for (const id of note.tag_ids) {
      const t = tagById.get(id)
      if (!t) continue
      keys.add(matchKey(t.name))
      t.keywords.forEach((k) => keys.add(matchKey(k)))
    }
    return stripTagText(note.body, keys)
  }, [note.body, note.tag_ids, profile?.strip_tag_text, tagById])
  const progress = todoProgress(note.todo_items)
  const open = (note.todo_items ?? []).filter((i) => !i.checked)
  const media = allMedia(note).length
  const url = note.extracted_urls?.[0] ?? note.extracted_url

  return (
    <>
      <div className="flex items-center gap-1.5 pr-7 max-sm:pr-0 min-w-0">
        <CardWhen iso={note.sent_at} muted={note.done} />
        {note.pinned && <Pin size={11} className="text-amber-400 shrink-0" aria-label="Pinned" />}
      </div>
      {(note.title || note.email_subject) && <div className="note-title font-bold text-white mt-1.5 line-clamp-2">{note.title || note.email_subject}</div>}
      {isList ? (
        <div className="mt-1.5">
          {!note.title && note.body && <div className="note-title font-semibold text-white line-clamp-2 mb-1">{note.body}</div>}
          {open.slice(0, 4).map((i) => (
            <div key={i.id} className="flex items-start gap-2 text-neutral-300">
              <span className="mt-[0.45em] w-2.5 h-2.5 rounded-[3px] border border-neutral-600 shrink-0" />
              <span className="note-text line-clamp-1 break-all">{i.text}</span>
            </div>
          ))}
          {progress.total > 0 && (
            <div className="mt-1 text-xs text-neutral-600 tabular-nums">
              {open.length > 4 ? `+${open.length - 4} more · ` : ''}
              {progress.done}/{progress.total} done
            </div>
          )}
        </div>
      ) : text ? (
        <div className={`note-text mt-1.5 whitespace-pre-wrap break-words line-clamp-4 ${note.done ? 'line-through text-neutral-600' : 'text-white'}`}>
          <RichText text={text} terms={terms} onLink={(u) => openLink(u, note.link_previews?.[u])} />
        </div>
      ) : null}
      {(media > 0 || url) && (
        <div className="mt-2 flex items-center gap-3 text-xs text-neutral-500 min-w-0">
          {media > 0 && (
            <span className="inline-flex items-center gap-1 shrink-0">
              <Paperclip size={11} />
              {media}
            </span>
          )}
          {url && (
            <span className="inline-flex items-center gap-1 min-w-0">
              <LinkIcon size={11} className="shrink-0" />
              <span className="truncate">{domainOf(url)}</span>
            </span>
          )}
        </div>
      )}
      {note.tag_ids.length > 0 && (
        <div className="-mx-3 max-sm:-mx-3.5 mt-2 -mb-1 max-sm:[&>.card-tags]:px-3.5">
          <TagPills ids={note.tag_ids} tagById={tagById} />
        </div>
      )}
    </>
  )
}
