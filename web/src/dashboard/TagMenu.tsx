// Searchable tag picker (ui-spec §3.15 "is-tags" menu): toggle tags, create new ones.
import { useMemo, useState } from 'react'
import { Check, Plus, Search } from 'lucide-react'
import { tagColor } from '../lib/tagColors'
import { matchKey, normalizeTagName } from '../lib/text'
import { useDash } from './context'

export function TagMenu({ selected, onToggle, className = '' }: { selected: string[]; onToggle: (id: string, on: boolean) => void; className?: string }) {
  const { tags, createTag } = useDash()
  const [q, setQ] = useState('')
  const name = normalizeTagName(q.replace(/^#/, ''))
  const list = useMemo(() => {
    const key = matchKey(name)
    return [...tags]
      .filter((t) => !key || matchKey(t.name).includes(key))
      .sort((a, b) => Number(selected.includes(b.id)) - Number(selected.includes(a.id)) || a.name.localeCompare(b.name))
  }, [tags, name, selected])
  const exact = tags.some((t) => matchKey(t.name) === matchKey(name))

  return (
    <div className={`pop-menu w-[320px] max-w-[calc(100vw-2rem)] ${className}`} onClick={(e) => e.stopPropagation()}>
      <label className="flex items-center gap-2 h-[34px] px-2.5 rounded-[10px] mb-1.5" style={{ background: 'color-mix(in srgb, currentColor 6%, transparent)' }}>
        <Search size={14} className="opacity-60" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={async (e) => {
            if (e.key === 'Enter' && name && !exact) {
              const t = await createTag(name)
              if (t) {
                onToggle(t.id, true)
                setQ('')
              }
            }
          }}
          placeholder="Search or create a tag"
          className="flex-1 bg-transparent outline-none text-sm"
        />
      </label>
      <div className="max-h-[min(460px,64vh)] overflow-y-auto scrollbar-hide">
        {name && !exact && (
          <button
            className="pop-item"
            onClick={async () => {
              const t = await createTag(name)
              if (t) {
                onToggle(t.id, true)
                setQ('')
              }
            }}
          >
            <Plus size={17} /> Create #{name}
          </button>
        )}
        {list.map((t) => {
          const on = selected.includes(t.id)
          return (
            <button key={t.id} className="pop-item" onClick={() => onToggle(t.id, !on)}>
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: tagColor(t.color).swatch }} />
              <span className="flex-1 truncate">
                {t.parent_tag_id ? '↳ ' : ''}#{t.name}
              </span>
              {on && <Check size={16} />}
            </button>
          )
        })}
        {list.length === 0 && !name && <div className="px-3 py-4 text-sm opacity-60">No tags yet. Type a name to create one.</div>}
      </div>
    </div>
  )
}
