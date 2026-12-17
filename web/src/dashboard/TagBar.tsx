// Tag filter row and subtag row (ui-spec §2.6–§2.8).
import { useRef, useState } from 'react'
import { Bell, Bookmark, Pencil, Plus, X } from 'lucide-react'
import { SYSTEM_CHIP, tagClasses } from '../lib/tagColors'
import type { SavedView, SystemFilter, Tag } from '../lib/types'
import type { Counts } from '../lib/data'

const CHIP = 'shrink-0 whitespace-nowrap flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full border font-bold transition-all'
const OFF = 'border-neutral-800 text-neutral-500 hover:text-neutral-300 hover:border-neutral-600'

export function sortTags(tags: Tag[], order: 'created' | 'alphabetical' | 'custom') {
  const list = [...tags]
  if (order === 'alphabetical') list.sort((a, b) => a.name.localeCompare(b.name))
  else if (order === 'custom') list.sort((a, b) => (a.position ?? 1e12) - (b.position ?? 1e12) || a.created_at.localeCompare(b.created_at))
  else list.sort((a, b) => a.created_at.localeCompare(b.created_at))
  return list
}

interface Props {
  tags: Tag[]
  tagOrder: 'created' | 'alphabetical' | 'custom'
  counts: Counts
  hasReminders: boolean
  filter: SystemFilter | null
  selected: string[]
  hidden: string[]
  expanded: string | null
  savedViews: SavedView[]
  tagMode: 'any' | 'all'
  editing: 'add' | 'edit' | null
  onFilter: (f: SystemFilter | null) => void
  onToggleTag: (id: string) => void
  onHide: (id: string) => void
  onClearHidden: () => void
  onClear: () => void
  onAddTag: () => void
  onEditTags: () => void
  onApplyView: (v: SavedView) => void
  onSaveView: (name: string) => Promise<string | null>
  onRemoveView: (id: string) => void
  onTagMode: (m: 'any' | 'all') => void
}

export function TagBar(p: Props) {
  const main = sortTags(
    p.tags.filter((t) => !t.parent_tag_id),
    p.tagOrder,
  )
  const children = (id: string) =>
    sortTags(
      p.tags.filter((t) => t.parent_tag_id === id),
      p.tagOrder,
    )
  const anyFilter = p.filter !== null || p.selected.length > 0
  const sub = p.expanded ? children(p.expanded) : []
  const [naming, setNaming] = useState(false)
  const [viewName, setViewName] = useState('')
  const [viewError, setViewError] = useState('')
  const lastTap = useRef<{ id: string; at: number } | null>(null)
  const holdTimer = useRef<number | null>(null)
  const disabled = p.editing === 'edit'
  const matchingView = p.savedViews.find(
    (v) =>
      v.system_filter === p.filter &&
      v.mode === p.tagMode &&
      v.tag_ids.length === p.selected.length &&
      v.tag_ids.every((id) => p.selected.includes(id)),
  )

  const sys = (key: SystemFilter, label: string, active: string, icon?: React.ReactNode) => (
    <button key={key} className={`${CHIP} ${p.filter === key ? active : OFF}`} onClick={() => p.onFilter(p.filter === key ? null : key)} disabled={disabled}>
      {icon}
      {label}
    </button>
  )

  const tagChip = (t: Tag) => {
    const on = p.selected.includes(t.id)
    const isParent = p.tags.some((c) => c.parent_tag_id === t.id)
    const isHidden = p.hidden.includes(t.id)
    return (
      <button
        key={t.id}
        title={`Double-click to hide cards tagged #${t.name}`}
        className={`${CHIP} ${disabled ? 'border-neutral-900 text-neutral-700 cursor-default opacity-50' : on ? `${tagClasses(t.color)} chip-active` : OFF} ${isHidden ? 'blur-[1px] opacity-40' : ''}`}
        onClick={() => {
          const now = Date.now()
          if (lastTap.current && lastTap.current.id === t.id && now - lastTap.current.at < 300) {
            lastTap.current = null
            p.onToggleTag(t.id)
            p.onHide(t.id)
            return
          }
          lastTap.current = { id: t.id, at: now }
          p.onToggleTag(t.id)
        }}
        onPointerDown={(e) => {
          if (e.pointerType !== 'touch') return
          holdTimer.current = window.setTimeout(() => p.onHide(t.id), 600)
        }}
        onPointerUp={() => holdTimer.current && clearTimeout(holdTimer.current)}
        onPointerLeave={() => holdTimer.current && clearTimeout(holdTimer.current)}
      >
        #{t.name}
        {isParent && <span className={`ml-1 text-[10px] transition-transform ${p.expanded === t.id ? 'rotate-180 opacity-80' : 'opacity-40'}`}>▾</span>}
      </button>
    )
  }

  async function saveView() {
    const err = await p.onSaveView(viewName.trim())
    if (err) setViewError(err)
    else {
      setNaming(false)
      setViewName('')
      setViewError('')
    }
  }

  return (
    <div className="space-y-2">
      <div className="relative -mx-5 sm:mx-0">
        <div className="tag-filters flex items-center gap-2 flex-nowrap overflow-x-auto scrollbar-hide px-5 sm:px-0 sm:flex-wrap sm:overflow-visible">
          <button className={`${CHIP} ${p.editing === 'add' ? SYSTEM_CHIP.neutral : OFF}`} onClick={p.onAddTag}>
            <Plus size={11} /> Add Tag
          </button>
          {p.tags.length > 0 && (
            <button className={`${CHIP} ${p.editing === 'edit' ? SYSTEM_CHIP.neutral : OFF}`} onClick={p.onEditTags}>
              <Pencil size={11} /> Edit Tags
            </button>
          )}
          {p.hasReminders && sys('reminders', 'Reminders', SYSTEM_CHIP.reminders, <Bell size={10} />)}
          {p.counts.lists > 0 && sys('lists', 'Lists', SYSTEM_CHIP.lists)}
          {p.counts.videos > 0 && sys('videos', 'Videos', SYSTEM_CHIP.videos)}
          {p.counts.untagged > 0 && sys('untagged', 'No Tag', SYSTEM_CHIP.neutral)}
          {p.counts.archived > 0 && sys('archived', 'Archived', SYSTEM_CHIP.neutral)}
          {main.map(tagChip)}
          {p.savedViews.map((v) => (
            <button key={v.id} className={`${CHIP} ${matchingView?.id === v.id ? SYSTEM_CHIP.neutral : OFF}`} onClick={() => p.onApplyView(v)}>
              <Bookmark size={10} />
              <span className="max-w-[11rem] truncate">{v.name}</span>
            </button>
          ))}
          {anyFilter && (
            <button className="shrink-0 flex items-center gap-1 text-xs text-neutral-500 hover:text-neutral-300 font-bold px-1" onClick={p.onClear}>
              <X size={11} /> Clear filters
            </button>
          )}
          {p.hidden.length > 0 && (
            <button className={`${CHIP} ${OFF}`} onClick={p.onClearHidden}>
              {p.hidden.length} hidden <X size={11} />
            </button>
          )}
        </div>
        <div className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-black to-transparent sm:hidden tag-bar-fade" />
      </div>

      <div className={`subtag-row ${sub.length ? 'is-open' : ''}`}>
        <div className="flex items-center gap-2 pt-1 pl-1 pr-5 overflow-x-auto scrollbar-hide">
          <span className="text-[10px] text-neutral-600 font-semibold uppercase tracking-wider shrink-0">subtags</span>
          {sub.map(tagChip)}
        </div>
      </div>

      {p.selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {p.selected.length > 1 && (
            <div className="flex items-center rounded-full border border-neutral-800 overflow-hidden">
              {(['any', 'all'] as const).map((m) => (
                <button key={m} className={`px-2.5 py-1 text-xs font-bold ${p.tagMode === m ? 'bg-neutral-800 text-white' : 'text-neutral-500'}`} onClick={() => p.onTagMode(m)}>
                  {m === 'any' ? 'Any of' : 'All of'}
                </button>
              ))}
            </div>
          )}
          {matchingView ? (
            <span className="text-xs text-neutral-500">
              Saved as {matchingView.name} ·{' '}
              <button className="underline hover:text-neutral-300" onClick={() => p.onRemoveView(matchingView.id)}>
                Remove
              </button>
            </span>
          ) : naming ? (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                saveView()
              }}
            >
              <input
                autoFocus
                maxLength={60}
                value={viewName}
                onChange={(e) => setViewName(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setNaming(false)}
                placeholder="Name this view"
                className="w-48 text-xs font-bold px-2.5 py-1 rounded-full border border-neutral-600 bg-neutral-900 text-white outline-none"
              />
              {viewError && <span className="text-xs text-red-400">{viewError}</span>}
            </form>
          ) : (
            <button className={`${CHIP} ${OFF}`} onClick={() => setNaming(true)}>
              <Bookmark size={11} /> Save this view
            </button>
          )}
        </div>
      )}
    </div>
  )
}
