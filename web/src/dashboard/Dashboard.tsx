// Signed-in dashboard (ui-spec §2, behavior-spec §5.1–§5.4).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Phone, Plus, Search, User, X } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { APP_NAME } from '../lib/brand'
import {
  createTag as insertTag,
  deleteMessage,
  fetchCounts,
  fetchFeedPage,
  fetchMessage,
  fetchPinned,
  fetchReminders,
  fetchTags,
  isVideoNote,
  searchPage,
  setMessageTags,
  updateMessage,
  withParents,
  type Counts,
  type FeedQuery,
  type MessagePatch,
} from '../lib/data'
import { bucketOf } from '../lib/format'
import { useProfile } from '../lib/profile'
import { parseDatePhrase, weekdayIn } from '../lib/searchDates'
import { supabase } from '../lib/supabase'
import { nextTagColor } from '../lib/tagColors'
import { queryTerms } from '../lib/text'
import type { FeedItem, LinkPreview, Message, Reminder, SavedView, SystemFilter, Tag } from '../lib/types'
import { BoardView } from './BoardView'
import { BulkBar } from './BulkBar'
import { CalendarView } from './CalendarView'
import { Compose } from './Compose'
import { DashContext, type DashApi } from './context'
import { FlexGrid } from './FlexGrid'
import { Masonry } from './Masonry'
import { NoteCard } from './NoteCard'
import { NoteEditor } from './NoteEditor'
import { Lightbox, LinkViewer, VideoPlayer } from './Overlays'
import { ReminderCard } from './ReminderCard'
import { ReminderEditor } from './ReminderEditor'
import { SwipeView } from './SwipeView'
import { TagBar } from './TagBar'
import { TagPanel } from './TagPanel'
import { VIEW_NAMES, ViewPanel } from './ViewPanel'

const EMPTY_COUNTS: Counts = { archived: 0, untagged: 0, lists: 0, videos: 0 }

export default function Dashboard() {
  const { session } = useAuth()
  const uid = session!.user.id
  const meta = (session!.user.user_metadata ?? {}) as { hide_link_previews?: boolean; hold_card?: string }
  const { profile, lookClass, timePrefs } = useProfile()
  const navigate = useNavigate()

  // ------------------------------------------------------------ reference data
  const [tags, setTags] = useState<Tag[]>([])
  const [reminders, setReminders] = useState<Reminder[]>([])
  const [counts, setCounts] = useState<Counts>(EMPTY_COUNTS)
  const [savedViews, setSavedViews] = useState<SavedView[]>([])

  const reloadTags = useCallback(() => fetchTags().then(setTags).catch(() => undefined), [])
  const reloadReminders = useCallback(() => fetchReminders().then(setReminders).catch(() => undefined), [])
  const countsTimer = useRef(0)
  const reloadCounts = useCallback(() => {
    clearTimeout(countsTimer.current)
    countsTimer.current = window.setTimeout(() => fetchCounts().then(setCounts).catch(() => undefined), 250)
  }, [])
  const reloadViews = useCallback(
    () =>
      supabase
        .from('saved_views')
        .select('*')
        .order('position')
        .then(({ data }) => setSavedViews((data as SavedView[]) ?? [])),
    [],
  )

  useEffect(() => {
    reloadTags()
    reloadReminders()
    reloadCounts()
    reloadViews()
  }, [reloadTags, reloadReminders, reloadCounts, reloadViews])

  // ------------------------------------------------------------ filters
  const [filter, setFilter] = useState<SystemFilter | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [tagMode, setTagMode] = useState<'any' | 'all'>('any')
  const [hidden, setHidden] = useState<string[]>([])
  const [expanded, setExpanded] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 400)
    return () => clearTimeout(t)
  }, [query])

  const tagById = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags])
  // Keyed on parent links, not the tags array, so a new or recolored tag doesn't reload the feed.
  const parentSig = useMemo(() => tags.map((t) => `${t.id}>${t.parent_tag_id ?? ''}`).join(','), [tags])
  const groups = useMemo(
    () => selected.map((id) => [id, ...tags.filter((t) => t.parent_tag_id === id).map((t) => t.id)]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, parentSig],
  )
  const expandedIds = useMemo(() => [...new Set(groups.flat())], [groups])
  const dateFilter = useMemo(() => parseDatePhrase(debounced, timePrefs.timezone), [debounced, timePrefs.timezone])
  const textQuery = dateFilter ? '' : debounced
  const ascending = !!profile?.sort_oldest
  const terms = useMemo(() => queryTerms(textQuery), [textQuery])

  const feedQuery: FeedQuery = useMemo(
    () => ({
      filter,
      tagIds: expandedIds,
      allGroups: tagMode === 'all' ? groups : undefined,
      ascending,
      range: dateFilter ? { from: dateFilter.from, to: dateFilter.to } : null,
    }),
    [filter, expandedIds, tagMode, groups, ascending, dateFilter],
  )

  // ------------------------------------------------------------ toasts
  const [toasts, setToasts] = useState<{ id: number; msg: string }[]>([])
  const toast = useCallback((msg: string) => {
    const id = Date.now() + Math.random()
    setToasts((t) => [...t, { id, msg }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200)
  }, [])

  // ------------------------------------------------------------ feed
  const [notes, setNotes] = useState<Message[]>([])
  const [pinned, setPinned] = useState<Message[]>([])
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadKey, setLoadKey] = useState(0)
  const seq = useRef(0)
  const cursor = useRef(0) // server offset of the next page (rows filtered in the browser still count)
  const resetting = useRef(false)
  const notesRef = useRef(notes)
  const pinnedRef = useRef(pinned)
  notesRef.current = notes
  pinnedRef.current = pinned

  const matchesLocal = useCallback(
    (m: Message) => {
      if (filter === 'lists' && m.content_type !== 'todo') return false
      if (filter === 'videos' && !isVideoNote(m)) return false
      if (filter === 'untagged' && m.tag_ids.length) return false
      if (filter === 'reminders') return false
      if ((filter === 'archived') !== m.archived) return false
      if (groups.length) {
        const hit = (g: string[]) => g.some((id) => m.tag_ids.includes(id))
        if (tagMode === 'all' ? !groups.every(hit) : !hit(expandedIds)) return false
      }
      if (dateFilter) {
        const t = Date.parse(m.sent_at)
        if (t < dateFilter.from.getTime() || t >= dateFilter.to.getTime()) return false
        if (dateFilter.weekday !== undefined && weekdayIn(m.sent_at, timePrefs.timezone) !== dateFilter.weekday) return false
      }
      return true
    },
    [filter, groups, tagMode, expandedIds, dateFilter, timePrefs.timezone],
  )

  const load = useCallback(
    async (reset: boolean) => {
      if (!profile) return
      if (!reset && resetting.current) return
      const from = reset ? 0 : cursor.current
      const my = ++seq.current
      if (reset) {
        resetting.current = true
        setLoading(true)
      } else setLoadingMore(true)
      const append = (rows: Message[]) =>
        setNotes((prev) => {
          if (reset) return rows
          const seen = new Set(prev.map((m) => m.id))
          return [...prev, ...rows.filter((m) => !seen.has(m.id))]
        })
      try {
        if (filter === 'reminders') {
          setNotes([])
          setPinned([])
          setMore(false)
          return
        }
        if (textQuery) {
          const r = await searchPage(textQuery, from, ascending, filter === 'archived')
          if (my !== seq.current) return
          cursor.current = r.next
          append(r.rows.filter(matchesLocal))
          setPinned([])
          setMore(r.more)
        } else {
          const [page, pins] = await Promise.all([fetchFeedPage(feedQuery, from), from === 0 ? fetchPinned(feedQuery) : Promise.resolve(null)])
          if (my !== seq.current) return
          const keep = (m: Message) => dateFilter?.weekday === undefined || weekdayIn(m.sent_at, timePrefs.timezone) === dateFilter.weekday
          cursor.current = page.next
          append(page.rows.filter(keep))
          if (pins) setPinned(pins.filter(keep))
          setMore(page.more)
        }
        if (reset) setLoadKey((k) => k + 1)
      } catch {
        toast("Couldn't load your notes. Check that the server is running.")
      } finally {
        if (my === seq.current) {
          resetting.current = false
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profile?.id, filter, textQuery, ascending, feedQuery, matchesLocal],
  )

  useEffect(() => {
    load(true)
  }, [load])

  // ------------------------------------------------------------ local edits
  const [editing, setEditing] = useState<Message | null>(null)
  const editingId = useRef<string | null>(null)
  editingId.current = editing?.id ?? null

  const replaceLocal = useCallback(
    (m: Message) => {
      const visible = matchesLocal(m)
      setNotes((list) => {
        const without = list.filter((x) => x.id !== m.id)
        if (!visible || (m.pinned && !textQuery && filter !== 'archived')) return without
        const had = list.some((x) => x.id === m.id)
        if (had) return list.map((x) => (x.id === m.id ? m : x))
        if (textQuery) return list // the server decides what matches a search
        const at = Date.parse(m.sent_at)
        const idx = without.findIndex((x) => (ascending ? Date.parse(x.sent_at) > at : Date.parse(x.sent_at) < at))
        if (idx === -1) return moreRef.current ? without : [...without, m]
        return [...without.slice(0, idx), m, ...without.slice(idx)]
      })
      setPinned((list) => {
        const without = list.filter((x) => x.id !== m.id)
        if (!visible || !m.pinned || textQuery || filter === 'archived') return without
        return [m, ...without].sort((a, b) => (b.pinned_at ?? '').localeCompare(a.pinned_at ?? ''))
      })
    },
    [matchesLocal, textQuery, filter, ascending],
  )
  const moreRef = useRef(more)
  moreRef.current = more

  const findLocal = (id: string) => notesRef.current.find((m) => m.id === id) ?? pinnedRef.current.find((m) => m.id === id)

  const patchNote = useCallback(
    async (id: string, patch: MessagePatch) => {
      const before = findLocal(id)
      if (!before) {
        // Not on screen (filtered out or paged away): save without the optimistic step.
        try {
          await updateMessage(id, patch)
          reloadCounts()
        } catch {
          toast("Couldn't save that change. Try again.")
        }
        return
      }
      replaceLocal({ ...before, ...patch })
      try {
        await updateMessage(id, patch)
        if ('archived' in patch || 'content_type' in patch) reloadCounts()
      } catch {
        replaceLocal(before)
        toast("Couldn't save that change. Try again.")
      }
    },
    [replaceLocal, reloadCounts, toast],
  )

  const setNoteTags = useCallback(
    async (m: Message, ids: string[]) => {
      const full = withParents(ids, tags)
      const current = findLocal(m.id) ?? m
      replaceLocal({ ...current, tag_ids: full })
      try {
        await setMessageTags(m.id, current.tag_ids, full)
        reloadCounts()
      } catch {
        replaceLocal(current)
        toast("Couldn't update tags.")
      }
    },
    [tags, replaceLocal, reloadCounts, toast],
  )

  const refreshNote = useCallback(
    async (id: string) => {
      const m = await fetchMessage(id)
      if (m) replaceLocal(m)
    },
    [replaceLocal],
  )

  const removeNote = useCallback(
    async (id: string) => {
      setNotes((l) => l.filter((m) => m.id !== id))
      setPinned((l) => l.filter((m) => m.id !== id))
      try {
        await deleteMessage(id)
        reloadCounts()
      } catch {
        toast("Couldn't delete. Try again.")
        load(true)
      }
    },
    [reloadCounts, toast, load],
  )

  const createTag = useCallback(
    async (name: string) => {
      try {
        const t = await insertTag(uid, name, nextTagColor(tags.length))
        setTags((list) => [...list, t])
        return t
      } catch (e) {
        toast(String((e as Error).message).includes('duplicate') ? `#${name} already exists.` : "Couldn't create the tag. Try again.")
        return null
      }
    },
    [uid, tags.length, toast],
  )

  // ------------------------------------------------------------ realtime
  const liveRef = useRef({ replaceLocal, reloadCounts })
  liveRef.current = { replaceLocal, reloadCounts }
  useEffect(() => {
    const ch = supabase
      .channel('messages-feed')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `user_id=eq.${uid}` }, (p) => {
        if (p.eventType === 'DELETE') {
          const id = (p.old as { id?: string }).id
          if (id) {
            setNotes((l) => l.filter((m) => m.id !== id))
            setPinned((l) => l.filter((m) => m.id !== id))
          }
          liveRef.current.reloadCounts()
          return
        }
        const id = (p.new as { id: string }).id
        if (p.eventType === 'UPDATE' && editingId.current === id) return
        // Tags are written right after the row, so read it back a moment later.
        setTimeout(
          async () => {
            const m = await fetchMessage(id)
            if (m) liveRef.current.replaceLocal(m)
            liveRef.current.reloadCounts()
          },
          p.eventType === 'INSERT' ? 700 : 250,
        )
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reminders', filter: `user_id=eq.${uid}` }, () => reloadReminders())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tags', filter: `user_id=eq.${uid}` }, () => reloadTags())
      .subscribe()
    const onFocus = () => document.visibilityState === 'visible' && reloadReminders()
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      supabase.removeChannel(ch)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [uid, reloadReminders, reloadTags])

  // ------------------------------------------------------------ overlays & bulk
  const [composeOpen, setComposeOpen] = useState(false)
  const [reminderEditing, setReminderEditing] = useState<Reminder | null>(null)
  const [tagPanel, setTagPanel] = useState<'add' | 'edit' | null>(null)
  const [viewOpen, setViewOpen] = useState(false)
  const [bulk, setBulk] = useState<Set<string> | null>(null)
  const [lightbox, setLightbox] = useState<{ urls: string[]; index: number } | null>(null)
  const [link, setLink] = useState<{ url: string; preview?: LinkPreview } | null>(null)
  const [video, setVideo] = useState<string | null>(null)
  const [nudgeHidden, setNudgeHidden] = useState(() => localStorage.getItem('app:hidePhoneNudge') === '1')

  useEffect(() => {
    if (!bulk) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setBulk(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [bulk])

  const api: DashApi = useMemo(
    () => ({
      tags,
      tagById,
      terms,
      compact: !!profile?.compact_view,
      hideLinkPreviews: !!meta.hide_link_previews,
      holdToCrossOff: meta.hold_card === 'crossoff',
      bulk,
      userId: uid,
      openNote: (m) => setEditing(m),
      openReminder: (r) => setReminderEditing(r),
      patchNote,
      setNoteTags,
      removeNote,
      openLink: (url, preview) => setLink({ url, preview }),
      openImages: (urls, index) => setLightbox({ urls, index }),
      openVideo: (url) => setVideo(url),
      toggleBulk: (id) =>
        setBulk((b) => {
          const n = new Set(b ?? [])
          if (n.has(id)) n.delete(id)
          else n.add(id)
          return n
        }),
      startBulk: (id) => setBulk(new Set([id])),
      toast,
      createTag,
      reloadReminders,
      refreshNote,
    }),
    [tags, tagById, terms, profile?.compact_view, meta.hide_link_previews, meta.hold_card, bulk, uid, patchNote, setNoteTags, removeNote, toast, createTag, reloadReminders, refreshNote],
  )

  // ------------------------------------------------------------ feed items
  const hiddenSet = useMemo(() => new Set(hidden), [hidden])
  const visibleReminders = useMemo(() => {
    if (filter && filter !== 'reminders') return []
    let rs = reminders
    if (groups.length) {
      const hit = (r: Reminder, g: string[]) => g.some((id) => r.tag_ids.includes(id))
      rs = rs.filter((r) => (tagMode === 'all' ? groups.every((g) => hit(r, g)) : hit(r, expandedIds)))
    }
    if (textQuery) rs = rs.filter((r) => terms.every((t) => r.body.toLowerCase().includes(t.toLowerCase())))
    if (dateFilter) rs = rs.filter((r) => Date.parse(r.remind_at) >= dateFilter.from.getTime() && Date.parse(r.remind_at) < dateFilter.to.getTime())
    if (filter !== 'reminders' && more && notes.length) {
      const edge = Date.parse(notes[notes.length - 1].sent_at)
      rs = rs.filter((r) => (ascending ? Date.parse(r.remind_at) <= edge : Date.parse(r.remind_at) >= edge))
    }
    return rs
  }, [filter, reminders, groups, tagMode, expandedIds, textQuery, terms, dateFilter, more, notes, ascending])

  const visibleNote = useCallback((m: Message) => !m.tag_ids.some((id) => hiddenSet.has(id)), [hiddenSet])

  const { pinnedItems, items } = useMemo(() => {
    const pinnedList = (textQuery ? notes.filter((m) => m.pinned && filter !== 'archived') : pinned).filter(visibleNote)
    const regular = (textQuery ? notes.filter((m) => !m.pinned || filter === 'archived') : notes).filter(visibleNote)
    const all: FeedItem[] = [
      ...regular.map((note) => ({ kind: 'note' as const, note, at: Date.parse(filter === 'archived' ? (note.archived_at ?? note.sent_at) : note.sent_at) })),
      ...visibleReminders.map((reminder) => ({ kind: 'reminder' as const, reminder, at: Date.parse(reminder.remind_at) })),
    ]
    if (filter === 'reminders') {
      const now = Date.now()
      all.sort((a, b) => {
        const fa = a.at >= now ? 0 : 1
        const fb = b.at >= now ? 0 : 1
        return fa - fb || (fa === 0 ? a.at - b.at : b.at - a.at)
      })
    } else all.sort((a, b) => (ascending ? a.at - b.at : b.at - a.at))
    return { pinnedItems: pinnedList, items: all }
  }, [notes, pinned, visibleReminders, textQuery, filter, ascending, visibleNote])

  const renderItem = (it: FeedItem) =>
    it.kind === 'note'
      ? { key: it.note.id, node: <NoteCard note={it.note} /> }
      : { key: `r-${it.reminder.id}`, node: <ReminderCard reminder={it.reminder} onChanged={reloadReminders} /> }

  const sections = useMemo(() => {
    const out: { label: string; items: FeedItem[] }[] = []
    if (pinnedItems.length) out.push({ label: 'Pinned', items: pinnedItems.map((note) => ({ kind: 'note', note, at: 0 })) })
    if (!profile?.show_date_sections || filter === 'reminders') {
      if (items.length) out.push({ label: '', items })
      return out
    }
    for (const it of items) {
      const label = bucketOf(new Date(it.at).toISOString(), timePrefs.timezone)
      const last = out[out.length - 1]
      if (last && last.label === label) last.items.push(it)
      else out.push({ label, items: [it] })
    }
    return out
  }, [pinnedItems, items, profile?.show_date_sections, filter, timePrefs.timezone])

  if (!profile) return <div className="min-h-screen bg-black" />

  const ink = profile.ui_theme === 'ink'
  const view = profile.default_view_mode ?? 'list'
  const anyFilter = filter !== null || selected.length > 0 || !!debounced
  const totalShown = pinnedItems.length + items.length
  const statusLine = debounced
    ? `${totalShown}${more ? '+' : ''} result${totalShown === 1 ? '' : 's'} for "${debounced}"`
    : filter === 'archived'
      ? `Showing archived (${counts.archived})`
      : selected.length
        ? `Showing ${selected.map((id) => `#${tagById.get(id)?.name ?? ''}`).join(tagMode === 'all' ? ' + ' : ', ')}`
        : filter
          ? `Showing ${{ reminders: 'Reminders', lists: 'Lists', videos: 'Videos', untagged: 'No Tag', archived: 'Archived' }[filter]}`
          : ''

  const clearFilters = () => {
    setFilter(null)
    setSelected([])
    setExpanded(null)
    setQuery('')
    setDebounced('')
  }

  const toggleTag = (id: string) => {
    const t = tagById.get(id)
    setFilter((f) => (f === 'reminders' || f === 'archived' ? f : null))
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
    if (t && !t.parent_tag_id) setExpanded((e) => (e === id ? null : tags.some((c) => c.parent_tag_id === id) ? id : e))
  }

  const feedBody = () => {
    if (loading && notes.length === 0 && pinned.length === 0 && filter !== 'reminders')
      return (
        <div className="columns-2 sm:columns-3 lg:columns-4 xl:columns-5 2xl:columns-6 gap-3">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="rounded-xl border border-neutral-800 bg-neutral-900 animate-pulse mb-3" style={{ height: [80, 120, 160][i % 3] }} />
          ))}
        </div>
      )
    if (totalShown === 0)
      return (
        <div className="py-20 text-center text-neutral-500">
          <Search size={32} className="mx-auto opacity-30 mb-3" />
          <p>{anyFilter ? 'No results found.' : 'Nothing here yet.'}</p>
          {anyFilter ? (
            <button className="mt-4 text-xs font-bold px-3 py-1.5 rounded-full border border-neutral-700 text-neutral-400 hover:border-neutral-500" onClick={clearFilters}>
              Show all notes
            </button>
          ) : (
            <p className="mt-2 text-sm">{profile.phone ? 'Text your first note, or press + to type one.' : 'Press + to write your first note, or connect your phone to text one in.'}</p>
          )}
        </div>
      )
    if (view === 'board') return <BoardView notes={[...pinnedItems, ...items.flatMap((i) => (i.kind === 'note' ? [i.note] : []))]} onTagged={reloadCounts} />
    if (view === 'calendar') return <CalendarView notes={[...pinnedItems, ...items.flatMap((i) => (i.kind === 'note' ? [i.note] : []))]} reminders={visibleReminders} />
    if (view === 'swipe') return <SwipeView items={[...pinnedItems.map((note) => ({ kind: 'note' as const, note, at: 0 })), ...items]} />
    if (view === 'flex' && window.innerWidth >= 640)
      return <FlexGrid context={selected[0] ?? filter ?? 'all'} items={[...pinnedItems.map((note) => ({ kind: 'note' as const, note, at: 0 })), ...items].map(renderItem)} />
    return sections.map((s, i) => (
      <section key={`${s.label}-${i}`} className="mb-8">
        {s.label && (
          <div className="flex items-center gap-4 mb-5">
            <div className="datehead-line flex-1 h-px bg-neutral-800" />
            <span className={`datehead-label text-xs font-semibold tracking-widest uppercase ${s.label === 'Pinned' ? 'text-amber-400' : 'text-neutral-500'}`}>{s.label}</span>
            <div className="datehead-line flex-1 h-px bg-neutral-800" />
          </div>
        )}
        <Masonry items={s.items.map(renderItem)} />
      </section>
    ))
  }

  return (
    <DashContext.Provider value={api}>
      <div
        className={`min-h-screen bg-black text-white flex flex-col ${lookClass}`}
        style={ink ? undefined : { fontFamily: 'var(--dashboard-font)', fontWeight: 'var(--dashboard-font-weight)' as unknown as number }}
      >
        <header className="sticky top-0 z-30 bg-black border-b border-neutral-800 px-5 py-4">
          <div className="max-w-screen-2xl mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button className="font-display text-xl text-white leading-6 h-6" onClick={clearFilters}>
                {APP_NAME}
              </button>
              {VIEW_NAMES[view] && <span className="text-xs text-neutral-500 truncate">{VIEW_NAMES[view]}</span>}
            </div>
            <div className="relative flex items-center gap-2">
              <button
                className={`dots-btn flex items-center h-8 min-w-8 justify-center rounded-full border px-2 ${viewOpen ? 'border-neutral-500 text-white bg-neutral-800' : 'border-neutral-700 text-neutral-400 hover:text-white hover:border-neutral-500'}`}
                onClick={() => setViewOpen((v) => !v)}
                aria-label="More options"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                  <circle cx="5" cy="12" r="2" />
                  <circle cx="12" cy="12" r="2" />
                  <circle cx="19" cy="12" r="2" />
                </svg>
              </button>
              <button
                className="w-8 h-8 rounded-full border border-neutral-700 text-neutral-400 hover:text-white hover:border-neutral-500 flex items-center justify-center"
                aria-label="Account"
                onClick={() => navigate('/account')}
              >
                <User size={14} />
              </button>
              {viewOpen && <ViewPanel onClose={() => setViewOpen(false)} />}
            </div>
          </div>
        </header>

        <main className="flex-1 max-w-screen-2xl mx-auto w-full px-5 py-6 space-y-6">
          {!profile.phone && !nudgeHidden && (
            <div className="relative">
              <button
                className="w-full flex items-center gap-3 pl-4 pr-10 py-3 rounded-xl border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 text-left"
                onClick={() => navigate('/account/phone')}
              >
                <Phone size={16} className="text-neutral-400 shrink-0" />
                <span className="flex-1 text-sm text-white">Connect your phone to start texting</span>
                <span className="text-sm text-neutral-400">Connect →</span>
              </button>
              <button
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-neutral-500 hover:text-white"
                aria-label="Dismiss"
                onClick={() => {
                  localStorage.setItem('app:hidePhoneNudge', '1')
                  setNudgeHidden(true)
                }}
              >
                <X size={14} />
              </button>
            </div>
          )}

          {(!profile.hide_search_bar || !profile.hide_tag_bar) && (
            <div className="space-y-2 sticky top-[57px] z-20 bg-black py-3 -mt-3 -mx-5 px-5">
              {!profile.hide_search_bar && (
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search size={15} className={`absolute left-3.5 top-1/2 -translate-y-1/2 ${loading && debounced ? 'text-white animate-pulse' : 'text-neutral-500'}`} />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
                      placeholder={`Search your ${APP_NAME}`}
                      className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-neutral-800 bg-neutral-900 text-white placeholder-neutral-600 text-sm outline-none focus:border-neutral-600"
                    />
                    {query && (
                      <button className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-neutral-500 hover:text-white" onClick={() => setQuery('')} aria-label="Clear search">
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  <button
                    className="w-10 h-10 rounded-xl border border-neutral-800 bg-neutral-900 text-neutral-400 hover:bg-neutral-800 hover:text-white hover:border-neutral-600 active:scale-95 flex items-center justify-center"
                    aria-label="Add note"
                    onClick={() => setComposeOpen(true)}
                  >
                    <Plus size={18} />
                  </button>
                </div>
              )}
              {!profile.hide_tag_bar && (
                <TagBar
                  tags={tags}
                  tagOrder={profile.tag_order}
                  counts={counts}
                  hasReminders={reminders.length > 0}
                  filter={filter}
                  selected={selected}
                  hidden={hidden}
                  expanded={expanded}
                  savedViews={savedViews}
                  tagMode={tagMode}
                  editing={tagPanel}
                  onFilter={(f) => {
                    setFilter(f)
                    if (f === 'lists' || f === 'videos' || f === 'untagged') setSelected([])
                  }}
                  onToggleTag={toggleTag}
                  onHide={(id) => setHidden((h) => (h.includes(id) ? h : [...h, id]))}
                  onClearHidden={() => setHidden([])}
                  onClear={clearFilters}
                  onAddTag={() => setTagPanel((p) => (p === 'add' ? null : 'add'))}
                  onEditTags={() => setTagPanel((p) => (p === 'edit' ? null : 'edit'))}
                  onApplyView={(v) => {
                    setFilter(v.system_filter)
                    setSelected(v.tag_ids.filter((id) => tagById.has(id)))
                    setTagMode(v.mode)
                  }}
                  onSaveView={async (name) => {
                    if (!name) return 'Give it a name.'
                    if (savedViews.length >= 30) return '30 saved views is the most'
                    const { error } = await supabase
                      .from('saved_views')
                      .insert({ user_id: uid, name, tag_ids: selected, mode: tagMode, system_filter: filter, position: savedViews.length })
                    if (error) return "Couldn't save the view."
                    reloadViews()
                    return null
                  }}
                  onRemoveView={async (id) => {
                    await supabase.from('saved_views').delete().eq('id', id)
                    reloadViews()
                  }}
                  onTagMode={setTagMode}
                />
              )}
            </div>
          )}
          {profile.hide_search_bar && (
            <button
              className="fixed right-5 bottom-6 z-30 w-12 h-12 rounded-full bg-white text-black shadow-2xl flex items-center justify-center active:scale-95"
              aria-label="Add note"
              onClick={() => setComposeOpen(true)}
            >
              <Plus size={22} />
            </button>
          )}

          {tagPanel && (
            <TagPanel
              mode={tagPanel}
              onClose={() => setTagPanel(null)}
              onChanged={() => {
                reloadTags()
                load(true)
              }}
            />
          )}

          <div>
            {statusLine && <div className="text-xs text-neutral-500 pb-4">{statusLine}</div>}
            {/* Only the list replays its entrance on reload; swipe, calendar, board and flex keep their state. */}
            <div key={view === 'list' ? loadKey : view} className={view === 'list' ? (ink ? 'ink-assemble' : 'dash-enter') : ''}>
              {feedBody()}
            </div>
            {more && view !== 'swipe' && (
              <div className="flex justify-center pt-4 pb-2">
                <button
                  className="flex items-center gap-2 px-5 py-2 rounded-xl border border-neutral-700 bg-neutral-900 text-sm text-neutral-400 hover:text-white hover:border-neutral-500 hover:bg-neutral-800 active:scale-95 disabled:opacity-50 transition-all"
                  disabled={loadingMore || loading}
                  onClick={() => load(false)}
                >
                  {loadingMore ? (
                    <>
                      <span className="flex gap-1">
                        {[0, 0.15, 0.3].map((d) => (
                          <span key={d} className="w-1 h-1 rounded-full bg-current animate-bounce" style={{ animationDelay: `${d}s` }} />
                        ))}
                      </span>
                      Loading…
                    </>
                  ) : (
                    'Load More'
                  )}
                </button>
              </div>
            )}
          </div>
        </main>

        {bulk && (
          <BulkBar
            ids={bulk}
            notes={[...pinned, ...notes]}
            inArchive={filter === 'archived'}
            onDone={() => {
              setBulk(null)
              load(true)
              reloadCounts()
            }}
            onCancel={() => setBulk(null)}
          />
        )}

        <NoteEditor note={editing} onClose={() => setEditing(null)} onReminderSet={reloadReminders} />
        <Compose
          open={composeOpen}
          onClose={() => setComposeOpen(false)}
          onCreated={(m) => {
            if (m) replaceLocal(m)
            reloadCounts()
            reloadReminders()
          }}
          defaultTagIds={selected}
        />
        <ReminderEditor reminder={reminderEditing} onClose={() => setReminderEditing(null)} onChanged={reloadReminders} />
        {lightbox && <Lightbox urls={lightbox.urls} index={lightbox.index} onClose={() => setLightbox(null)} />}
        {link && <LinkViewer url={link.url} preview={link.preview} onClose={() => setLink(null)} />}
        {video && <VideoPlayer url={video} onClose={() => setVideo(null)} />}

        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] flex flex-col items-center gap-2 pointer-events-none">
          {toasts.map((t) => (
            <div key={t.id} className="pointer-events-auto px-4 py-2.5 rounded-xl bg-white text-black text-sm font-bold shadow-2xl">
              {t.msg}
            </div>
          ))}
        </div>
      </div>
    </DashContext.Provider>
  )
}
