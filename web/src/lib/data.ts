// Reads and writes for the dashboard (behavior-spec §5.1).
import { supabase } from './supabase'
import type { Message, Reminder, SystemFilter, Tag, TodoItem } from './types'

export const PAGE_SIZE = 25

const COLUMNS =
  'id, user_id, body, title, media_url, media_urls, media_content_type, contains_url, extracted_url, extracted_urls, link_previews, sent_at, created_at, done, pinned, pinned_at, archived, archived_at, content_type, todo_items, sms_keywords, sender_name, source, email_subject, email_from'

type Row = Omit<Message, 'tag_ids'> & { message_tags?: { tag_id: string }[] }

const toMessage = (r: Row): Message => {
  const { message_tags, ...rest } = r
  return { ...rest, sms_keywords: rest.sms_keywords ?? [], tag_ids: (message_tags ?? []).map((t) => t.tag_id) }
}

export interface FeedQuery {
  filter: SystemFilter | null
  /** Tag ids already expanded with children. For 'all' mode pass groups. */
  tagIds: string[]
  /** In 'all' mode, each group must match (a parent counts its children). */
  allGroups?: string[][]
  ascending: boolean
  pinned?: boolean
  /** sent_at range from a typed date phrase. */
  range?: { from: Date; to: Date } | null
}

function baseQuery(q: FeedQuery) {
  const embedFilter = q.tagIds.length > 0 && q.filter !== 'untagged'
  let sel = `${COLUMNS}, message_tags(tag_id)`
  if (embedFilter) sel += ', hit:message_tags!inner(tag_id)'
  if (q.filter === 'untagged') sel = `${COLUMNS}, message_tags!left(tag_id)`
  let query = supabase.from('messages').select(sel)
  if (embedFilter) query = query.in('hit.tag_id', q.tagIds)
  if (q.filter === 'untagged') query = query.is('message_tags', null)
  if (q.filter === 'archived') query = query.eq('archived', true)
  else query = query.eq('archived', false)
  if (q.filter === 'lists') query = query.eq('content_type', 'todo')
  if (q.filter === 'videos') query = query.eq('contains_url', true)
  if (q.pinned !== undefined && q.filter !== 'archived') query = query.eq('pinned', q.pinned)
  if (q.range) query = query.gte('sent_at', q.range.from.toISOString()).lt('sent_at', q.range.to.toISOString())
  return query
}

function keepAll(rows: Message[], groups?: string[][]) {
  if (!groups || groups.length < 2) return rows
  return rows.filter((m) => groups.every((g) => g.some((id) => m.tag_ids.includes(id))))
}

/** One page of the feed (not pinned). */
/** `next` is the server offset for the following page: rows filtered out here still count. */
export async function fetchFeedPage(q: FeedQuery, from: number): Promise<{ rows: Message[]; more: boolean; next: number }> {
  const orderCol = q.filter === 'archived' ? 'archived_at' : 'sent_at'
  const { data, error } = await baseQuery({ ...q, pinned: false })
    .order(orderCol, { ascending: q.ascending })
    .order('id', { ascending: q.ascending })
    .range(from, from + PAGE_SIZE - 1)
  if (error) throw error
  const rows = (data as unknown as Row[]).map(toMessage)
  let full = await fillTags(rows)
  if (q.filter === 'videos') full = full.filter(isVideoNote)
  return { rows: keepAll(full, q.allGroups), more: rows.length === PAGE_SIZE, next: from + rows.length }
}

/** Pinned notes, newest pin first. */
export async function fetchPinned(q: FeedQuery): Promise<Message[]> {
  if (q.filter === 'archived' || q.filter === 'reminders') return []
  const { data, error } = await baseQuery({ ...q, pinned: true }).order('pinned_at', { ascending: false }).limit(200)
  if (error) throw error
  let rows = await fillTags((data as unknown as Row[]).map(toMessage))
  if (q.filter === 'videos') rows = rows.filter(isVideoNote)
  return keepAll(rows, q.allGroups)
}

/** When a tag filter is on, the embed only returns matching tags. Reload the full set. */
async function fillTags(rows: Message[]): Promise<Message[]> {
  if (rows.length === 0) return rows
  const { data } = await supabase
    .from('message_tags')
    .select('message_id, tag_id')
    .in(
      'message_id',
      rows.map((r) => r.id),
    )
  const map = new Map<string, string[]>()
  for (const r of data ?? []) map.set(r.message_id, [...(map.get(r.message_id) ?? []), r.tag_id])
  return rows.map((r) => ({ ...r, tag_ids: map.get(r.id) ?? [] }))
}

export async function fetchMessage(id: string): Promise<Message | null> {
  const { data } = await supabase.from('messages').select(`${COLUMNS}, message_tags(tag_id)`).eq('id', id).maybeSingle()
  return data ? toMessage(data as unknown as Row) : null
}

/** Full-text search (row offsets, behavior-spec §2.1). */
export async function searchPage(query: string, from: number, ascending: boolean, archived: boolean) {
  const { data, error } = await supabase.rpc('search_messages', {
    p_query: query,
    p_from: from,
    p_to: from + PAGE_SIZE - 1,
    p_ascending: ascending,
    p_archived: archived,
  })
  if (error) throw error
  const rows = await fillTags((data as Row[]).map(toMessage))
  return { rows, more: (data as Row[]).length === PAGE_SIZE, next: from + (data as Row[]).length }
}

export async function createTag(userId: string, name: string, color: string, parentId: string | null = null): Promise<Tag> {
  const { data, error } = await supabase.from('tags').insert({ user_id: userId, name, color, parent_tag_id: parentId }).select('*').single()
  if (error) throw error
  return { ...(data as Tag), keywords: (data as Tag).keywords ?? [] }
}

export async function fetchTags(): Promise<Tag[]> {
  const { data, error } = await supabase.from('tags').select('*').order('created_at')
  if (error) throw error
  return (data as Tag[]).map((t) => ({ ...t, keywords: t.keywords ?? [] }))
}

export async function fetchReminders(): Promise<Reminder[]> {
  const { data, error } = await supabase
    .from('reminders')
    .select(REMINDER_SELECT)
    .order('remind_at', { ascending: true })
  if (error) throw error
  return (data as ReminderRow[]).map(toReminder)
}

type ReminderRow = Reminder & { reminder_tags: { tag_id: string }[] }
const REMINDER_SELECT = '*, rule:reminder_rules(*), reminder_tags(tag_id)'
const toReminder = ({ reminder_tags, ...r }: ReminderRow): Reminder => ({ ...r, tag_ids: reminder_tags.map((t) => t.tag_id) })

/** The next unsent reminder attached to a note, with its rule and tags. */
export async function fetchNoteReminder(messageId: string): Promise<Reminder | null> {
  const { data } = await supabase
    .from('reminders')
    .select(REMINDER_SELECT)
    .eq('message_id', messageId)
    .eq('sent', false)
    .order('remind_at')
    .limit(1)
  const row = ((data ?? []) as ReminderRow[])[0]
  return row ? toReminder(row) : null
}

export interface Counts {
  archived: number
  untagged: number
  lists: number
  videos: number
}

export async function fetchCounts(): Promise<Counts> {
  const head = { count: 'exact' as const, head: true }
  const [a, u, l, v] = await Promise.all([
    supabase.from('messages').select('id', head).eq('archived', true),
    supabase.from('messages').select('id, message_tags!left(tag_id)', head).eq('archived', false).is('message_tags', null),
    supabase.from('messages').select('id', head).eq('archived', false).eq('content_type', 'todo'),
    supabase.from('messages').select('id, link_previews, extracted_urls').eq('archived', false).eq('contains_url', true).limit(1000),
  ])
  const videos = ((v.data ?? []) as Pick<Message, 'link_previews' | 'extracted_urls'>[]).filter(isVideoNote).length
  return { archived: a.count ?? 0, untagged: u.count ?? 0, lists: l.count ?? 0, videos }
}

// ---------------------------------------------------------------- videos

const VIDEO_RE = /(youtube\.com\/(watch|shorts\/)|youtu\.be\/|vimeo\.com\/\d|tiktok\.com\/.+\/video\/|instagram\.com\/(reel|reels|p)\/)/i

export function videoKind(url: string): 'youtube' | 'vimeo' | 'tiktok' | 'instagram' | null {
  if (/youtube\.com|youtu\.be/i.test(url)) return 'youtube'
  if (/vimeo\.com/i.test(url)) return 'vimeo'
  if (/tiktok\.com/i.test(url)) return 'tiktok'
  if (/instagram\.com\/(reel|reels)\//i.test(url)) return 'instagram'
  return null
}

export function isVideoNote(m: Pick<Message, 'link_previews' | 'extracted_urls'>) {
  return (m.extracted_urls ?? []).some((u) => VIDEO_RE.test(u))
}

// ---------------------------------------------------------------- writes

const queues = new Map<string, Promise<unknown>>()

/** Writes to one note run one at a time, in order (behavior-spec §1.1). */
function enqueue<T>(id: string, job: () => Promise<T>): Promise<T> {
  const prev = queues.get(id) ?? Promise.resolve()
  const next = prev.then(job, job)
  queues.set(
    id,
    next.catch(() => undefined),
  )
  return next
}

export type MessagePatch = Partial<
  Pick<Message, 'body' | 'title' | 'content_type' | 'todo_items' | 'sms_keywords' | 'done' | 'pinned' | 'pinned_at' | 'archived' | 'archived_at' | 'link_previews' | 'media_url' | 'media_urls' | 'media_content_type'>
>

export function updateMessage(id: string, patch: MessagePatch) {
  return enqueue(id, async () => {
    const { error } = await supabase.from('messages').update(patch).eq('id', id)
    if (error) throw error
  })
}

export const pinPatch = (pinned: boolean): MessagePatch => ({ pinned, pinned_at: pinned ? new Date().toISOString() : null })
export const archivePatch = (archived: boolean): MessagePatch => ({ archived, archived_at: archived ? new Date().toISOString() : null })

export function deleteMessage(id: string) {
  return enqueue(id, async () => {
    const { error } = await supabase.from('messages').delete().eq('id', id)
    if (error) throw error
  })
}

/** Make the note's tags exactly `tagIds`. Runs in the note's write queue. */
export function setMessageTags(id: string, before: string[], tagIds: string[]) {
  return enqueue(id, () => writeMessageTags(id, before, tagIds))
}

async function writeMessageTags(id: string, before: string[], tagIds: string[]) {
  const add = tagIds.filter((t) => !before.includes(t))
  const remove = before.filter((t) => !tagIds.includes(t))
  if (add.length) {
    const { error } = await supabase.from('message_tags').upsert(
      add.map((tag_id) => ({ message_id: id, tag_id })),
      { onConflict: 'message_id,tag_id', ignoreDuplicates: true },
    )
    if (error) throw error
  }
  if (remove.length) {
    const { error } = await supabase.from('message_tags').delete().eq('message_id', id).in('tag_id', remove)
    if (error) throw error
  }
}

/** Adding a child tag also adds its parent (behavior-spec §1.3). */
export function withParents(ids: string[], tags: Tag[]): string[] {
  const out = new Set(ids)
  for (const id of ids) {
    const p = tags.find((t) => t.id === id)?.parent_tag_id
    if (p) out.add(p)
  }
  return [...out]
}

export async function setReminderTags(id: string, before: string[], tagIds: string[]) {
  const add = tagIds.filter((t) => !before.includes(t))
  const remove = before.filter((t) => !tagIds.includes(t))
  if (add.length)
    await supabase.from('reminder_tags').upsert(
      add.map((tag_id) => ({ reminder_id: id, tag_id })),
      { onConflict: 'reminder_id,tag_id', ignoreDuplicates: true },
    )
  if (remove.length) await supabase.from('reminder_tags').delete().eq('reminder_id', id).in('tag_id', remove)
}

export const newItemId = () => crypto.randomUUID().slice(0, 8)

export const todoProgress = (items: TodoItem[] | null) => {
  const list = items ?? []
  return { done: list.filter((i) => i.checked).length, total: list.length }
}

// ---------------------------------------------------------------- media

const signed = new Map<string, { url: string; until: number }>()

/** Signed URLs for private attachments, cached for 50 minutes. */
export async function signMedia(paths: string[]): Promise<Record<string, string>> {
  const now = Date.now()
  const out: Record<string, string> = {}
  const need: string[] = []
  for (const p of paths) {
    if (/^https?:\/\//.test(p)) out[p] = p
    else {
      const hit = signed.get(p)
      if (hit && hit.until > now) out[p] = hit.url
      else need.push(p)
    }
  }
  if (need.length) {
    const { data } = await supabase.storage.from('message-media').createSignedUrls(need, 3600)
    for (const d of data ?? []) {
      if (d.signedUrl && d.path) {
        signed.set(d.path, { url: d.signedUrl, until: now + 50 * 60 * 1000 })
        out[d.path] = d.signedUrl
      }
    }
  }
  return out
}

/** Upload files for a note; returns storage paths. */
export async function uploadMedia(userId: string, files: File[]): Promise<{ paths: string[]; firstType: string | null }> {
  const paths: string[] = []
  for (const [i, f] of files.entries()) {
    const ext = (f.name.match(/\.[a-z0-9]{1,6}$/i)?.[0] ?? '').toLowerCase()
    const path = `${userId}/${Date.now()}-${i}${ext}`
    const { error } = await supabase.storage.from('message-media').upload(path, f, { contentType: f.type || undefined })
    if (error) throw error
    paths.push(path)
  }
  return { paths, firstType: files[0]?.type || null }
}

export const allMedia = (m: Pick<Message, 'media_url' | 'media_urls'>) => [m.media_url, ...(m.media_urls ?? [])].filter(Boolean) as string[]
export const isImagePath = (p: string) => /\.(jpe?g|png|gif|webp|heic|heif|avif)$/i.test(p)
export const isPdfPath = (p: string) => /\.pdf$/i.test(p)
