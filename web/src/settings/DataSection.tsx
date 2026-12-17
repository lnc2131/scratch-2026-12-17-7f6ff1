// Account › Data: export notes as CSV, Markdown, plain text or JSON (ui-spec §5.8, behavior-spec §5.5).
import { useEffect, useMemo, useState } from 'react'
import { Download, Plus, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useProfile } from '../lib/profile'
import { fetchTags } from '../lib/data'
import { tagClasses } from '../lib/tagColors'
import type { Tag } from '../lib/types'
import { Group, Notice, Pill, Toggle, inputClass } from './ui'
import { FORMATS, buildCsv, buildDoc, buildJson, download, exportFilename, type ExportFormat, type ExportNote } from './exportFile'

interface Row {
  id: string
  title: string | null
  body: string | null
  content_type: string
  todo_items: { text?: string; checked?: boolean; done?: boolean }[] | null
  media_url: string | null
  media_urls: string[] | null
  extracted_urls: string[] | null
  sent_at: string | null
  created_at: string
  pinned: boolean
  archived: boolean
  source: string | null
}

interface Note extends ExportNote {
  id: string
  tagIds: string[]
  /** Lowercased text used by the keyword filter. */
  hay: string
  ms: number
}

type When = 'all' | '7d' | '30d' | '90d' | 'year' | 'custom' | 'days'
const WHEN: { key: When; label: string }[] = [
  { key: 'all', label: 'All time' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '90d', label: 'Last 90 days' },
  { key: 'year', label: 'This year' },
  { key: 'custom', label: 'Date range' },
  { key: 'days', label: 'Specific days' },
]

const PAGE = 1000

async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>) {
  const out: T[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...(data ?? []))
    if (!data || data.length < PAGE) return out
  }
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi

const dayKeyFmt = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })

const prettyDay = (key: string) => {
  const [y, m, d] = key.split('-').map(Number)
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(y, m - 1, d))
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <div className="px-4 py-4">
      <div className="flex items-center gap-2 mb-3">
        <span className="w-5 h-5 rounded-full bg-neutral-800 text-neutral-400 text-[10px] font-bold flex items-center justify-center">{n}</span>
        <h4 className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">{title}</h4>
      </div>
      {children}
    </div>
  )
}

function MiniToggle({ label, on, onChange, hint }: { label: string; on: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="flex items-center justify-between gap-3 py-2 cursor-pointer">
      <span className="min-w-0">
        <span className="block text-sm font-semibold text-neutral-200">{label}</span>
        {hint && <span className="block text-[11px] text-neutral-500">{hint}</span>}
      </span>
      <Toggle size="sm" on={on} onChange={onChange} label={label} />
    </label>
  )
}

export default function DataSection() {
  const { timePrefs } = useProfile()
  const tz = timePrefs.timezone
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [tags, setTags] = useState<Tag[]>([])
  const [loadError, setLoadError] = useState('')

  const [when, setWhen] = useState<When>('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [dayInput, setDayInput] = useState('')
  const [days, setDays] = useState<string[]>([])
  const [tagIds, setTagIds] = useState<string[]>([])
  const [tagMode, setTagMode] = useState<'any' | 'all'>('any')
  const [untagged, setUntagged] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [inc, setInc] = useState({ notes: true, lists: true, archived: false, pinned: false, media: false, links: false })
  const [format, setFormat] = useState<ExportFormat>('csv')
  const [done, setDone] = useState('')

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const [rows, links, tagList] = await Promise.all([
          fetchAll<Row>((a, b) =>
            supabase
              .from('messages')
              .select('id, title, body, content_type, todo_items, media_url, media_urls, extracted_urls, sent_at, created_at, pinned, archived, source')
              .order('created_at', { ascending: false })
              .order('id')
              .range(a, b),
          ),
          fetchAll<{ message_id: string; tag_id: string }>((a, b) =>
            supabase.from('message_tags').select('message_id, tag_id').order('message_id').order('tag_id').range(a, b),
          ),
          fetchTags(),
        ])
        if (!alive) return
        const tagName = new Map(tagList.map((t) => [t.id, t.name]))
        const byNote = new Map<string, string[]>()
        for (const l of links) byNote.set(l.message_id, [...(byNote.get(l.message_id) ?? []), l.tag_id])
        const list: Note[] = rows.map((r) => {
          const ids = byNote.get(r.id) ?? []
          const isList = r.content_type === 'todo' || r.content_type === 'list'
          const items = isList || r.todo_items?.length ? (r.todo_items ?? []).map((i) => ({ text: i.text ?? '', checked: !!(i.checked ?? i.done) })) : null
          const body = r.body ?? ''
          const fromBody = body.match(URL_RE) ?? []
          const date = r.sent_at ?? r.created_at
          const linksOut = [...new Set([...(r.extracted_urls ?? []), ...fromBody])]
          const attachments = [r.media_url, ...(r.media_urls ?? [])].filter((x): x is string => !!x)
          return {
            id: r.id,
            date,
            ms: Date.parse(date),
            title: r.title?.trim() || null,
            body,
            items,
            tagIds: ids,
            tags: ids.map((id) => tagName.get(id)).filter((x): x is string => !!x),
            links: linksOut,
            attachments: [...new Set(attachments)],
            isList,
            pinned: !!r.pinned,
            archived: !!r.archived,
            source: r.source || 'sms',
            hay: [r.title ?? '', body, ...(items ?? []).map((i) => i.text)].join('\n').toLowerCase(),
          }
        })
        list.sort((a, b) => b.ms - a.ms)
        setNotes(list)
        setTags(tagList)
      } catch (e) {
        if (alive) setLoadError(e instanceof Error ? e.message : 'Unknown error')
      }
    })()
    return () => {
      alive = false
    }
  }, [])

  const { matches, summaryParts } = useMemo(() => {
    const parts: string[] = []
    if (!notes) return { matches: [] as Note[], summaryParts: parts }
    const keyOf = dayKeyFmt(tz)
    const now = Date.now()
    const thisYear = keyOf.format(now).slice(0, 4)
    const kw = keyword.trim().toLowerCase()
    const daySet = new Set(days)
    const nameOf = (id: string) => tags.find((t) => t.id === id)?.name ?? ''

    if (when === '7d' || when === '30d' || when === '90d' || when === 'year') parts.push(WHEN.find((w) => w.key === when)!.label)
    if (when === 'custom' && (from || to)) parts.push(from && to ? `${prettyDay(from)} to ${prettyDay(to)}` : from ? `From ${prettyDay(from)}` : `Until ${prettyDay(to)}`)
    if (when === 'days' && days.length) parts.push(days.length === 1 ? prettyDay(days[0]) : `${days.length} days`)
    if (untagged) parts.push('Untagged')
    else if (tagIds.length) parts.push(tagIds.map((id) => `#${nameOf(id)}`).join(tagMode === 'all' ? ' and ' : ' or '))
    if (kw) parts.push(`Containing "${keyword.trim()}"`)
    if (inc.notes && !inc.lists) parts.push('Notes only')
    if (!inc.notes && inc.lists) parts.push('Lists only')
    if (inc.archived) parts.push('With archived')
    if (inc.pinned) parts.push('Pinned only')
    if (inc.media) parts.push('With photos or files')
    if (inc.links) parts.push('With links')

    const keep = notes.filter((n) => {
      if (n.isList ? !inc.lists : !inc.notes) return false
      if (n.archived && !inc.archived) return false
      if (inc.pinned && !n.pinned) return false
      if (inc.media && !n.attachments.length) return false
      if (inc.links && !n.links.length) return false
      if (when === '7d' && n.ms < now - 7 * 864e5) return false
      if (when === '30d' && n.ms < now - 30 * 864e5) return false
      if (when === '90d' && n.ms < now - 90 * 864e5) return false
      if (when === 'year' || when === 'custom' || when === 'days') {
        const k = keyOf.format(n.ms)
        if (when === 'year' && k.slice(0, 4) !== thisYear) return false
        if (when === 'custom' && ((from && k < from) || (to && k > to))) return false
        if (when === 'days' && daySet.size > 0 && !daySet.has(k)) return false
      }
      if (untagged) {
        if (n.tagIds.length) return false
      } else if (tagIds.length) {
        if (tagMode === 'all' ? !tagIds.every((id) => n.tagIds.includes(id)) : !tagIds.some((id) => n.tagIds.includes(id))) return false
      }
      if (kw && !n.hay.includes(kw)) return false
      return true
    })
    return { matches: keep, summaryParts: parts }
  }, [notes, tags, tz, when, from, to, days, untagged, tagIds, tagMode, keyword, inc])

  const fmt = FORMATS.find((f) => f.key === format)!
  const summary = summaryParts.length ? summaryParts.join(' · ') : 'All notes'

  function runExport() {
    const now = new Date()
    const content =
      format === 'csv'
        ? buildCsv(matches, tz)
        : format === 'json'
          ? buildJson(matches, summary, now)
          : buildDoc(matches, summary, tz, format, now)
    const name = exportFilename(summaryParts, fmt.ext, dayKeyFmt(tz).format(now))
    download(content, name, fmt.mime)
    setDone(`Saved ${name}`)
  }

  const toggleTag = (id: string) => {
    setUntagged(false)
    setTagIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
  }
  const addDay = () => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(dayInput) && !days.includes(dayInput)) setDays([...days, dayInput].sort())
    setDayInput('')
  }
  const total = notes?.length ?? 0
  const n = matches.length

  return (
    <div>
      <p className="text-sm text-neutral-400 mb-6 leading-relaxed max-w-prose">
        Download a copy of your notes. The file is made right here in your browser, so nothing is sent anywhere.
      </p>

      {loadError && (
        <div className="mb-6">
          <Notice tone="error">Couldn't load your notes: {loadError}</Notice>
        </div>
      )}

      <Group title="Export">
        <Step n={1} title="When">
          <div className="flex flex-wrap gap-2">
            {WHEN.map((w) => (
              <Pill key={w.key} on={when === w.key} onClick={() => setWhen(w.key)}>
                {w.label}
              </Pill>
            ))}
          </div>
          {when === 'custom' && (
            <div className="grid grid-cols-2 gap-3 mt-3">
              <label className="block">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-1.5">From</span>
                <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-1.5">To</span>
                <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={inputClass} />
              </label>
            </div>
          )}
          {when === 'days' && (
            <div className="mt-3">
              <div className="flex gap-2">
                <input
                  type="date"
                  aria-label="Day to add"
                  value={dayInput}
                  onChange={(e) => setDayInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addDay()}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={addDay}
                  disabled={!dayInput}
                  className="shrink-0 inline-flex items-center gap-1.5 px-3.5 rounded-lg border border-neutral-700 text-sm font-bold text-neutral-300 hover:text-white hover:border-neutral-500 disabled:opacity-40"
                >
                  <Plus size={14} /> Add
                </button>
              </div>
              {days.length > 0 ? (
                <div className="flex flex-wrap gap-2 mt-3">
                  {days.map((d) => (
                    <span key={d} className="inline-flex items-center gap-1 text-xs font-bold pl-3 pr-1.5 py-1 rounded-full border border-neutral-600 bg-neutral-800 text-white">
                      {prettyDay(d)}
                      <button
                        type="button"
                        aria-label={`Remove ${prettyDay(d)}`}
                        onClick={() => setDays(days.filter((x) => x !== d))}
                        className="w-5 h-5 rounded-full flex items-center justify-center text-neutral-400 hover:text-white"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-neutral-500 mt-2">Add one or more days. Until you do, every day counts.</p>
              )}
            </div>
          )}
        </Step>

        <Step n={2} title="Tags">
          {tags.length === 0 ? (
            <p className="text-xs text-neutral-500">{notes ? 'You have no tags yet.' : 'Loading tags…'}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                {tags.map((t) => {
                  const on = tagIds.includes(t.id)
                  return (
                    <Pill key={t.id} on={on} onClick={() => toggleTag(t.id)} onClass={`${tagClasses(t.color)} chip-active`} disabled={untagged}>
                      #{t.name}
                    </Pill>
                  )
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <Pill on={!untagged && tagMode === 'any'} onClick={() => {
                    setUntagged(false)
                    setTagMode('any')
                  }}>
                  Any of
                </Pill>
                <Pill on={!untagged && tagMode === 'all'} onClick={() => {
                    setUntagged(false)
                    setTagMode('all')
                  }}>
                  All of
                </Pill>
                <span className="w-px h-5 bg-neutral-800 mx-1" aria-hidden />
                <Pill
                  on={untagged}
                  onClick={() => {
                    setUntagged(!untagged)
                    setTagIds([])
                  }}
                >
                  Untagged only
                </Pill>
              </div>
            </>
          )}
        </Step>

        <Step n={3} title="Keyword">
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Only include notes containing…"
            aria-label="Keyword"
            className={inputClass}
          />
        </Step>

        <Step n={4} title="What to include">
          <div className="grid sm:grid-cols-2 gap-x-6">
            <MiniToggle label="Notes" on={inc.notes} onChange={(v) => setInc({ ...inc, notes: v })} />
            <MiniToggle label="Lists" on={inc.lists} onChange={(v) => setInc({ ...inc, lists: v })} />
            <MiniToggle label="Archived notes" on={inc.archived} onChange={(v) => setInc({ ...inc, archived: v })} />
            <MiniToggle label="Pinned only" on={inc.pinned} onChange={(v) => setInc({ ...inc, pinned: v })} />
            <MiniToggle label="With photos or files only" on={inc.media} onChange={(v) => setInc({ ...inc, media: v })} />
            <MiniToggle label="With links only" on={inc.links} onChange={(v) => setInc({ ...inc, links: v })} />
          </div>
        </Step>

        <Step n={5} title="Format">
          <div className="flex flex-wrap gap-2">
            {FORMATS.map((f) => (
              <Pill key={f.key} on={format === f.key} onClick={() => setFormat(f.key)}>
                {f.label}
              </Pill>
            ))}
          </div>
        </Step>

        <div className="px-4 py-4 space-y-3">
          <div className="rounded-xl bg-neutral-900 border border-neutral-800 px-3 py-2 text-xs flex items-center justify-between gap-3" aria-live="polite">
            <span className="text-neutral-300">
              {notes ? (
                <>
                  <span className="text-white font-bold">{n.toLocaleString()}</span> of {total.toLocaleString()} {total === 1 ? 'note' : 'notes'} match
                </>
              ) : loadError ? (
                'Notes unavailable'
              ) : (
                'Counting your notes…'
              )}
            </span>
            <span className="text-neutral-500 truncate text-right">{summary}</span>
          </div>
          <button
            type="button"
            onClick={runExport}
            disabled={!notes || n === 0}
            className="w-full inline-flex items-center justify-center gap-2 bg-white text-black rounded-lg py-2.5 text-sm font-bold active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 transition-all"
          >
            <Download size={15} strokeWidth={2.4} />
            Export {n.toLocaleString()} {n === 1 ? 'note' : 'notes'} as {fmt.label}
          </button>
          <Notice tone="ok">{done}</Notice>
        </div>
      </Group>
    </div>
  )
}
