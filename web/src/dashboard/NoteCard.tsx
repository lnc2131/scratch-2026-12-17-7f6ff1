// Note card (ui-spec §3.0–§3.12).
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Check, ChevronRight, ExternalLink, FileText, Mail, Mic, Pin, Play } from 'lucide-react'
import { allMedia, isImagePath, isPdfPath, signMedia, todoProgress, videoKind } from '../lib/data'
import { cardWhen } from '../lib/format'
import { useProfile } from '../lib/profile'
import { tagClasses, tagColor } from '../lib/tagColors'
import { domainOf, matchKey, RichText, splitChecklist, stripTagText, toggleChecklistLine } from '../lib/text'
import type { LinkPreview, Message, Tag, TodoItem } from '../lib/types'
import { useDash } from './context'

export function useSigned(paths: string[]) {
  const key = paths.join('|')
  const [urls, setUrls] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!key) return
    let live = true
    signMedia(key.split('|')).then((u) => live && setUrls(u))
    return () => {
      live = false
    }
  }, [key])
  return urls
}

export function CardWhen({ iso, muted }: { iso: string; muted?: boolean }) {
  const { timePrefs } = useProfile()
  const w = cardWhen(iso, timePrefs)
  return (
    <span className={`card-when text-xs leading-tight ${muted ? 'text-neutral-600' : 'text-neutral-500'}`} title={w.full}>
      <span className="card-when-day">{w.day}</span>
      <span className="card-when-time">&nbsp;· {w.time}</span>
    </span>
  )
}

export function TagPills({ ids, tagById, extra }: { ids: string[]; tagById: Map<string, Tag>; extra?: React.ReactNode }) {
  const tags = ids.map((id) => tagById.get(id)).filter(Boolean) as Tag[]
  if (!tags.length && !extra) return null
  return (
    <div className="card-tags flex flex-wrap items-center gap-1 px-3 pb-1">
      {extra}
      {tags.map((t) => {
        const c = tagColor(t.color)
        return (
          <span key={t.id} className={`card-tag inline-flex items-center text-xs font-medium px-1.5 py-0.5 rounded ${c.fill} ${c.text} tag-${c.key}`}>
            #{t.name}
          </span>
        )
      })}
    </div>
  )
}

function ListBody({ note }: { note: Message }) {
  const { patchNote, compact } = useDash()
  const { profile } = useProfile()
  const items = note.todo_items ?? []
  const [showDone, setShowDone] = useState(false)
  const [leaving, setLeaving] = useState<string | null>(null)
  // Delete-mode ticks land after a short animation; read the latest items then, and keep every
  // item already ticked away, so two quick ticks don't bring the first one back.
  const itemsRef = useRef(items)
  itemsRef.current = items
  const deleted = useRef(new Set<string>())
  const open = items.filter((i) => !i.checked)
  const done = items.filter((i) => i.checked)
  const limit = compact ? 5 : 30

  function tick(item: TodoItem) {
    const deleteMode = profile?.list_item_behavior === 'delete' && !item.checked
    if (deleteMode) {
      setLeaving(item.id)
      deleted.current.add(item.id)
      setTimeout(() => {
        setLeaving(null)
        patchNote(note.id, { todo_items: itemsRef.current.filter((i) => !deleted.current.has(i.id)) })
      }, 260)
      return
    }
    patchNote(note.id, { todo_items: items.map((i) => (i.id === item.id ? { ...i, checked: !i.checked } : i)) })
  }

  const row = (item: TodoItem) => (
    <div key={item.id} className={`list-row ${leaving === item.id ? 'is-leaving' : ''}`}>
      <div className="overflow-hidden">
        <button
          className={`w-full flex items-start gap-2.5 text-left group pb-1.5 ${item.indent ? 'pl-6' : ''}`}
          onClick={(e) => {
            e.stopPropagation()
            tick(item)
          }}
        >
          <span className={`mt-0.5 w-4 h-4 rounded border shrink-0 flex items-center justify-center ${item.checked ? 'bg-white border-white' : 'border-neutral-600'}`}>
            {item.checked && <Check size={9} strokeWidth={4} className="text-black" />}
          </span>
          <span className={`note-text ${item.checked ? 'line-through text-neutral-600' : 'text-white'}`}>{item.text}</span>
        </button>
      </div>
    </div>
  )

  return (
    <div className="px-3 pb-3">
      {note.title || note.body ? <div className="note-title font-semibold text-white mb-2">{note.title || note.body}</div> : null}
      {open.slice(0, limit).map(row)}
      {open.length > limit && <div className="text-xs text-neutral-600 pl-6">+{open.length - limit} more</div>}
      {done.length > 0 &&
        (compact ? (
          <div className="text-xs font-semibold text-neutral-500 pt-1">{open.length === 0 ? `All done · ${done.length}` : `${done.length} done`}</div>
        ) : (
          <>
            <button
              className="list-done-fold text-xs font-semibold text-neutral-500 flex items-center gap-1 min-h-7"
              onClick={(e) => {
                e.stopPropagation()
                setShowDone(!showDone)
              }}
            >
              <ChevronRight size={12} className={`transition-transform duration-200 ${showDone ? 'rotate-90' : ''}`} />
              Done ({done.length})
            </button>
            {showDone && done.map(row)}
          </>
        ))}
    </div>
  )
}

function TextBody({ note }: { note: Message }) {
  const { terms, compact, tagById, patchNote, openLink } = useDash()
  const { profile } = useProfile()
  // Hides #tags in what is shown. Checklist line numbers still come from the stored body.
  const strip = useMemo(() => {
    if (!profile?.strip_tag_text) return (t: string) => t
    const keys = new Set<string>()
    for (const id of note.tag_ids) {
      const t = tagById.get(id)
      if (!t) continue
      keys.add(matchKey(t.name))
      t.keywords.forEach((k) => keys.add(matchKey(k)))
    }
    keys.add('PIN')
    return (t: string) => stripTagText(t, keys)
  }, [note.tag_ids, profile?.strip_tag_text, tagById])
  const text = useMemo(() => strip(note.body), [strip, note.body])
  const blocks = useMemo(() => splitChecklist(note.body).map((b) => ({ ...b, text: strip(b.text) })), [strip, note.body])
  const hasChecks = blocks.some((b) => b.kind === 'check')
  const long = text.length > 420 || text.split('\n').length > 10
  const clamp = compact || note.email_subject ? 'line-clamp-6' : long ? 'note-clamp' : ''
  if (!text && !note.title) return null

  const checks = blocks.filter((b) => b.kind === 'check')
  const checkedCount = checks.filter((b) => b.kind === 'check' && b.checked).length
  const shown = compact ? 5 : 12

  return (
    <div className="px-3 pb-3">
      {note.title && <div className="note-title font-bold text-white mb-1">{note.title}</div>}
      {hasChecks ? (
        <>
          {blocks.map((b, i) =>
            b.kind === 'text' ? (
              b.text.trim() ? (
                <div key={i} className={`note-text whitespace-pre-wrap break-words ${note.done ? 'line-through text-neutral-600' : 'text-white'}`}>
                  <RichText text={b.text} terms={terms} onLink={(u) => openLink(u, note.link_previews?.[u])} />
                </div>
              ) : null
            ) : null,
          )}
          <div className="card-list">
            {checks.slice(0, shown).map(
              (b) =>
                b.kind === 'check' && (
                  <button
                    key={b.line}
                    className={`card-list-row ${b.checked ? 'is-checked' : ''}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      patchNote(note.id, { body: toggleChecklistLine(note.body, b.line) })
                    }}
                  >
                    <span className="card-list-box">{b.checked && <Check size={11} strokeWidth={3.5} />}</span>
                    <span className="note-text text-left">{b.text}</span>
                  </button>
                ),
            )}
            {checks.length > shown && <div className="text-xs text-neutral-600 pl-6">+{checks.length - shown} more</div>}
            <div className="list-prog">
              <span className="list-prog-bar">
                <span style={{ width: `${(checkedCount / Math.max(1, checks.length)) * 100}%` }} />
              </span>
              <span className="list-prog-count">
                {checkedCount}/{checks.length}
              </span>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className={`note-text whitespace-pre-wrap break-words ${clamp} ${note.done ? 'line-through text-neutral-600' : 'text-white'}`}>
            <RichText text={text} terms={terms} onLink={(u) => openLink(u, note.link_previews?.[u])} />
          </div>
          {long && !compact && <div className="show-more">Show more</div>}
        </>
      )}
    </div>
  )
}

function hueOf(s: string) {
  let h = 0
  for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

function Favicon({ url, preview }: { url: string; preview?: LinkPreview }) {
  const src = preview?.favicon || `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domainOf(url))}&sz=64`
  return <img className="corner-icon" src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} />
}

function LinkCard({ url, preview }: { url: string; preview?: LinkPreview }) {
  const { openLink, compact } = useDash()
  const domain = domainOf(url)
  if (compact)
    return (
      <button
        className="mx-3 mb-2 flex items-center gap-1.5 text-xs text-neutral-500 truncate max-w-[calc(100%-1.5rem)]"
        onClick={(e) => {
          e.stopPropagation()
          openLink(url, preview)
        }}
      >
        <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=32`} alt="" className="w-3 h-3" onError={(e) => (e.currentTarget.style.display = 'none')} />
        <span className="truncate">{domain}</span>
        <ExternalLink size={10} />
      </button>
    )
  return (
    <button
      className="link-card mx-3 mb-3 block text-left rounded-lg border border-neutral-800 bg-neutral-950 overflow-hidden hover:border-neutral-600 relative w-[calc(100%-1.5rem)]"
      onClick={(e) => {
        e.stopPropagation()
        openLink(url, preview)
      }}
    >
      <Favicon url={url} preview={preview} />
      {preview?.image ? (
        <img className="link-pic" src={preview.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} />
      ) : (
        <div className="link-panel" style={{ background: `linear-gradient(135deg, hsl(${hueOf(domain)} 45% 22%), hsl(${(hueOf(domain) + 40) % 360} 40% 12%))` }}>
          <span className="link-panel-name">{domain}</span>
        </div>
      )}
      <div className="link-text">
        <div className="link-title text-white line-clamp-2">{preview?.title || domain}</div>
        <div className="link-desc text-neutral-500 line-clamp-2">{preview?.description || domain}</div>
      </div>
    </button>
  )
}

function VideoCard({ url, preview }: { url: string; preview?: LinkPreview }) {
  const { openVideo } = useDash()
  const kind = preview?.embed ?? videoKind(url)
  const tall = kind === 'tiktok' || kind === 'instagram' || /\/shorts\//.test(url)
  return (
    <button
      className="video-card mx-3 mb-3 block text-left rounded-lg border border-neutral-800 bg-neutral-950 overflow-hidden relative w-[calc(100%-1.5rem)]"
      onClick={(e) => {
        e.stopPropagation()
        openVideo(url)
      }}
    >
      <Favicon url={url} preview={preview} />
      <div className={`video-poster ${tall ? 'is-tall' : 'is-wide'}`}>
        {preview?.image && <img src={preview.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => (e.currentTarget.style.display = 'none')} />}
        <span className="video-play">
          <Play size={20} fill="currentColor" />
        </span>
      </div>
      {(preview?.title || preview?.site_name) && (
        <div className="link-text">
          <div className="link-title text-white line-clamp-2">{preview?.title}</div>
          {preview?.site_name && <div className="link-desc text-neutral-500 truncate">{preview.site_name}</div>}
        </div>
      )}
    </button>
  )
}

function Previews({ note }: { note: Message }) {
  const { hideLinkPreviews } = useDash()
  if (hideLinkPreviews) return null
  const seen = new Set<string>()
  const urls = (note.extracted_urls ?? []).filter((u) => {
    if (seen.has(u) || note.link_previews?.[u]?.hidden) return false
    seen.add(u)
    return true
  })
  return (
    <>
      {urls.slice(0, 4).map((u) =>
        videoKind(u) ? <VideoCard key={u} url={u} preview={note.link_previews?.[u]} /> : <LinkCard key={u} url={u} preview={note.link_previews?.[u]} />,
      )}
    </>
  )
}

function Media({ note }: { note: Message }) {
  const { openImages } = useDash()
  const paths = allMedia(note)
  const urls = useSigned(paths)
  if (!paths.length) return null
  const images = paths.filter((p) => isImagePath(p) || (p === note.media_url && note.media_content_type?.startsWith('image/')))
  const files = paths.filter((p) => !images.includes(p))
  const imgUrls = images.map((p) => urls[p]).filter(Boolean)
  const open = (i: number) => (e: React.MouseEvent) => {
    e.stopPropagation()
    openImages(imgUrls, i)
  }
  return (
    <>
      {images.length === 1 && urls[images[0]] && (
        <div className="mx-3 mb-3">
          <img src={urls[images[0]]} alt="" className="w-full max-h-[420px] object-cover rounded-lg cursor-zoom-in" onClick={open(0)} loading="lazy" />
        </div>
      )}
      {images.length > 1 && (
        <div className="mx-3 mb-3 grid grid-cols-2 gap-0.5 rounded-lg overflow-hidden aspect-[16/10]">
          {images.slice(0, 4).map((p, i) => (
            <div key={p} className={`relative bg-neutral-800 ${images.length === 3 && i === 0 ? 'row-span-2' : ''}`}>
              {urls[p] && <img src={urls[p]} alt="" className="absolute inset-0 w-full h-full object-cover cursor-zoom-in" onClick={open(i)} loading="lazy" />}
              {i === 3 && images.length > 4 && (
                <div className="absolute inset-0 bg-black/55 text-white font-semibold text-2xl flex items-center justify-center pointer-events-none">+{images.length - 4}</div>
              )}
            </div>
          ))}
        </div>
      )}
      {files.map((p) => (
        <a
          key={p}
          href={urls[p]}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="mx-3 mb-3 group flex flex-col items-center justify-center gap-2 p-5 min-h-[140px] bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 hover:border-neutral-700 text-center rounded-lg relative"
        >
          <span className="absolute top-2 right-2 rounded-md bg-neutral-800/80 border border-neutral-700 text-neutral-300 font-semibold tracking-wider uppercase text-[10px] px-2 py-0.5">
            {isPdfPath(p) ? 'PDF' : (p.split('.').pop() ?? 'FILE').slice(0, 4)}
          </span>
          <FileText size={30} className="text-neutral-400" />
          <span className="text-sm text-neutral-300 break-all line-clamp-2">{p.split('/').pop()}</span>
          <span className="text-[11px] text-neutral-500">Click to open</span>
        </a>
      ))}
    </>
  )
}

function NoteCardImpl({ note, index = 0 }: { note: Message; index?: number }) {
  const dash = useDash()
  const { tagById, openNote, bulk, toggleBulk, startBulk, patchNote, holdToCrossOff } = dash
  const holdTimer = useRef<number | null>(null)
  const held = useRef(false)
  const isList = note.content_type === 'todo'
  const firstTag = note.tag_ids.map((id) => tagById.get(id)).find(Boolean)
  const selected = bulk?.has(note.id) ?? false
  const progress = todoProgress(note.todo_items)

  let state = `bg-neutral-900 ${firstTag ? `${tagColor(firstTag.color).border} tag-edge` : 'border-neutral-800 hover:border-neutral-700'}`
  if (note.pinned) state = 'bg-neutral-900 border-amber-500/50 ring-1 ring-amber-500/20 shadow-[0_0_12px_rgba(245,158,11,0.08)] pin-edge'
  if (note.done) state = 'bg-neutral-950 border-neutral-800/50 opacity-60'

  const onPointerDown = () => {
    held.current = false
    holdTimer.current = window.setTimeout(() => {
      held.current = true
      if (holdToCrossOff) patchNote(note.id, { done: !note.done })
      else startBulk(note.id)
    }, 520)
  }
  const cancelHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current)
  }

  return (
    <div
      className={`note-card relative rounded-xl border overflow-hidden transition-all duration-200 cursor-pointer select-none ${state} ${selected ? 'ring-2 ring-white' : ''}`}
      style={{ ['--i' as string]: index }}
      onPointerDown={onPointerDown}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerMove={(e) => e.buttons && cancelHold()}
      onClick={() => {
        if (held.current) return
        if (bulk) toggleBulk(note.id)
        else openNote(note)
      }}
    >
      {note.pinned && (
        <div className="flex items-center gap-1.5 px-3 pt-2.5">
          <Pin size={11} className="text-amber-400" />
          <span className="text-xs font-bold tracking-widest text-amber-400 uppercase">Pinned</span>
        </div>
      )}
      {note.done && (
        <div className="flex items-center gap-1.5 px-3 pt-2.5 text-neutral-500">
          <Check size={11} />
          <span className="text-xs font-bold tracking-widest uppercase">Done</span>
        </div>
      )}
      {note.archived && (
        <div className="flex items-center gap-1.5 px-3 pt-2.5 text-neutral-500">
          <Archive size={11} />
          <span className="text-xs font-bold tracking-widest uppercase">Archived</span>
        </div>
      )}
      <div className="card-head flex items-center justify-between gap-2 px-3 pt-3 pb-1">
        <CardWhen iso={note.sent_at} muted={note.done} />
        {note.sender_name && <span className="text-xs font-bold text-sky-400 truncate">{note.sender_name}</span>}
        {isList && progress.total > 0 && (
          <span className="flex items-center gap-1.5 shrink-0">
            <span className="w-10 h-1 rounded-full bg-neutral-800 overflow-hidden">
              <span className="block h-full bg-neutral-400 transition-all duration-300" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </span>
            <span className="text-xs text-neutral-600 tabular-nums">
              {progress.done}/{progress.total}
            </span>
          </span>
        )}
      </div>
      <TagPills
        ids={note.tag_ids}
        tagById={tagById}
        extra={
          note.email_subject || note.source === 'email' ? (
            <span className="inline-flex items-center gap-1 text-xs font-medium px-1.5 py-0.5 rounded border border-neutral-700 text-neutral-400">
              <Mail size={10} /> Email
            </span>
          ) : null
        }
      />
      {note.source === 'voice' && (
        <div className="voice-chip mx-3 mb-2">
          <span className="voice-chip-icon">
            <Mic size={15} />
          </span>
          <span>
            <span className="block text-[13px] font-bold">Voice memo</span>
            <span className="block text-xs opacity-60">{note.body.split(/\s+/).filter(Boolean).length} words</span>
          </span>
        </div>
      )}
      {note.email_subject && (
        <div className="px-3 pb-1">
          <div className="text-sm font-semibold text-white line-clamp-2">{note.email_subject}</div>
          {note.email_from && <div className="text-xs text-neutral-500 truncate">{note.email_from}</div>}
        </div>
      )}
      {isList ? <ListBody note={note} /> : <TextBody note={note} />}
      <Media note={note} />
      {!isList && <Previews note={note} />}

    </div>
  )
}

export const NoteCard = memo(NoteCardImpl)
