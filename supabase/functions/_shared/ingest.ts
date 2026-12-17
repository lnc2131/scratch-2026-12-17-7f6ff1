// One pipeline for every way a note arrives: text, WhatsApp, capture link, web, AI apps.
// Order (behavior-spec §9.1): reminders, then #createlist, then append-by-keyword, else a note.
import { admin } from './admin.ts'
import {
  CREATE_LIST_TAG, extractTagTokens, extractUrls, hasPinToken, isReminder, isValidTagName,
  keywordTagIds, matchListByKeyword, MAX_LIST_ITEMS, parseCreateList, parseListAppend, parseReminder,
  PIN_TAG, removeTagTokens, ruleToRow, tagMatchKey, type TodoItem, withParents,
} from './parse.ts'
import { formatWhen, isValidTimeZone } from './time.ts'
import { fetchPreviews, storePreviews } from './preview.ts'
import type { StoredMedia } from './media.ts'

export type Source =
  | 'app' | 'sms' | 'whatsapp' | 'email' | 'voice' | 'extension' | 'share_sheet' | 'import' | 'api' | 'telegram'
export type Channel = 'sms' | 'whatsapp'

export interface IngestInput {
  userId: string
  text: string
  source: Source
  channel?: Channel // how reminders made from this text are sent; defaults from source
  sender?: string | null
  senderName?: string | null
  externalId?: string | null
  media?: StoredMedia[]
  now?: Date
}

export interface IngestResult {
  kind: 'note' | 'list' | 'list-append' | 'reminder' | 'duplicate'
  messageId: string | null
  reminderId?: string | null
  reply: string | null // text to send back, or null for silence
}

interface Profile {
  timezone: string
  time_format: '12h' | '24h'
  reply_on_save: boolean
}

interface TagRow {
  id: string
  name: string
  keywords: string[]
  parent_tag_id: string | null
}

const TAG_COLUMNS = 'id, name, keywords, parent_tag_id'
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

async function loadProfile(userId: string): Promise<Profile> {
  const { data } = await admin
    .from('users_profile').select('timezone, time_format, reply_on_save').eq('id', userId).single()
  return {
    // The dashboard fills timezone from the browser; until then, UTC (behavior-spec §1.5).
    timezone: data?.timezone && isValidTimeZone(data.timezone) ? data.timezone : 'UTC',
    time_format: data?.time_format ?? '12h',
    reply_on_save: data?.reply_on_save ?? false,
  }
}

async function loadTags(userId: string): Promise<TagRow[]> {
  const { data, error } = await admin.from('tags').select(TAG_COLUMNS).eq('user_id', userId)
  if (error) throw error
  return data ?? []
}

// Find or create tags by normalized name. An existing tag with the same match key wins,
// so "#cafe" files into CAFÉ. New tags are appended to `tags`.
export async function resolveTags(userId: string, names: string[], tags: TagRow[]): Promise<TagRow[]> {
  const out: TagRow[] = []
  const missing: string[] = []
  for (const name of names) {
    if (name === PIN_TAG || name === CREATE_LIST_TAG || !isValidTagName(name)) continue
    const key = tagMatchKey(name)
    const hit = tags.find((t) => t.name === name) ?? tags.find((t) => tagMatchKey(t.name) === key)
    if (hit) out.push(hit)
    else if (!missing.includes(name)) missing.push(name)
  }
  if (missing.length) {
    const { error } = await admin
      .from('tags')
      .upsert(missing.map((name) => ({ user_id: userId, name })), { onConflict: 'user_id,name', ignoreDuplicates: true })
    if (error) throw error
    const { data } = await admin.from('tags').select(TAG_COLUMNS).eq('user_id', userId).in('name', missing)
    for (const t of data ?? []) {
      out.push(t)
      tags.push(t)
    }
  }
  return out
}

async function tagMessage(messageId: string, tagIds: string[]) {
  if (!tagIds.length) return
  const { error } = await admin
    .from('message_tags')
    .upsert(tagIds.map((tag_id) => ({ message_id: messageId, tag_id })), { ignoreDuplicates: true })
  if (error) throw error
}

// Fetch link previews after the response has gone out.
function previewLater(messageId: string, urls: string[]) {
  if (!urls.length) return
  const job = fetchPreviews(urls).then((previews) => storePreviews(messageId, previews)).catch((e) => {
    console.error('link preview failed', e)
  })
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime
  if (rt?.waitUntil) rt.waitUntil(job)
}

export async function ingest(input: IngestInput): Promise<IngestResult> {
  const now = input.now ?? new Date()
  const raw = (input.text ?? '').replace(/\r\n?/g, '\n').trim()
  const media = input.media ?? []
  if (!raw && !media.length) return { kind: 'note', messageId: null, reply: null }

  // Same provider message twice (webhook retry): do nothing.
  if (input.externalId) {
    const { data: dup } = await admin
      .from('messages').select('id').eq('user_id', input.userId).eq('external_id', input.externalId).maybeSingle()
    if (dup) return { kind: 'duplicate', messageId: dup.id, reply: null }
  }

  const profile = await loadProfile(input.userId)
  const channel: Channel = input.channel ?? (input.source === 'whatsapp' ? 'whatsapp' : 'sms')
  const base = {
    user_id: input.userId,
    source: input.source,
    sender: input.sender ?? null,
    sender_name: input.senderName ?? null,
    external_id: input.externalId ?? null,
    sent_at: now.toISOString(),
    media_url: media[0]?.path ?? null,
    media_urls: media.length > 1 ? media.slice(1).map((m) => m.path) : null,
    media_content_type: media[0]?.contentType ?? null,
  }

  // ---- reminder: only reminders rows, no note
  if (raw && isReminder(raw)) {
    const saved = await saveReminder(input.userId, raw, now, profile, channel)
    if (saved) return saved
    // No time found: keep it as a note and say how to phrase it.
    const note = await saveNote(input.userId, base, raw, profile, now)
    return { ...note, reply: 'Saved as a note. I couldn\'t find a time — try "remind me tomorrow at 9am to call the vet".' }
  }

  // ---- new list: "#createlist #groceries\nEggs\nOat milk"
  const create = parseCreateList(raw)
  if (create) {
    const tags = await loadTags(input.userId)
    const named = await resolveTags(input.userId, [create.name, ...create.otherTags].filter((n): n is string => !!n), tags)
    const listTag = create.name ? named.find((t) => tagMatchKey(t.name) === tagMatchKey(create.name!)) : undefined
    const keyword = listTag ? listTag.name.toLowerCase() : null
    const { data: msg, error } = await admin
      .from('messages')
      .insert({
        ...base, content_type: 'todo', title: create.title, body: create.title, todo_items: create.items,
        sms_keywords: keyword ? [keyword] : [],
        pinned: create.pin, pinned_at: create.pin ? now.toISOString() : null,
      })
      .select('id').single()
    if (error) throw error
    await tagMessage(msg.id, withParents([...named.map((t) => t.id), ...keywordTagIds(create.title, tags)], tags))
    const hint = keyword ? ` Text "#${keyword} <item>" to add more.` : ''
    return {
      kind: 'list',
      messageId: msg.id,
      reply: `List "${create.title}" created with ${plural(create.items.length, 'item')}.${hint}`,
    }
  }

  // ---- add to an existing list: "#groceries milk" or "groceries milk"
  const append = media.length ? null : parseListAppend(raw)
  if (append) {
    const appended = await appendToList(input.userId, append.key, append.items)
    if (appended) return appended
  }

  // ---- plain note
  return saveNote(input.userId, base, raw, profile, now)
}

async function saveReminder(
  userId: string,
  raw: string,
  now: Date,
  profile: Profile,
  channel: Channel,
): Promise<IngestResult | null> {
  const parsed = parseReminder(raw, now, profile.timezone, profile.time_format)
  if (!parsed) return null
  const tags = await loadTags(userId)
  const explicit = await resolveTags(userId, extractTagTokens(raw), tags)

  let ruleId: string | null = null
  if (parsed.rule) {
    const { data: rule, error } = await admin
      .from('reminder_rules')
      .insert({
        user_id: userId, body: parsed.body, ...ruleToRow(parsed.rule),
        summary: parsed.summary, timezone: profile.timezone, channel,
      })
      .select('id').single()
    if (error) throw error
    ruleId = rule.id
  }
  const { data: rem, error } = await admin
    .from('reminders')
    .insert({ user_id: userId, body: parsed.body, remind_at: parsed.at.toISOString(), rule_id: ruleId, channel })
    .select('id').single()
  if (error) {
    if (ruleId) await admin.from('reminder_rules').delete().eq('id', ruleId)
    throw error
  }
  const tagIds = withParents(explicit.map((t) => t.id), tags)
  if (tagIds.length) {
    const { error: tagErr } = await admin
      .from('reminder_tags')
      .upsert(tagIds.map((tag_id) => ({ reminder_id: rem.id, tag_id })), { ignoreDuplicates: true })
    if (tagErr) throw tagErr
  }
  const when = parsed.rule
    ? `${parsed.summary}, starting ${formatWhen(parsed.at, profile.timezone, profile.time_format)}`
    : formatWhen(parsed.at, profile.timezone, profile.time_format)
  return { kind: 'reminder', messageId: null, reminderId: rem.id, reply: `Reminder set: ${parsed.body} — ${when}.` }
}

async function saveNote(
  userId: string,
  base: Record<string, unknown>,
  raw: string,
  profile: Profile,
  now: Date,
): Promise<IngestResult> {
  // The body keeps its #tags (strip_tag_text is display-only); only the #pin command is removed.
  const pin = hasPinToken(raw)
  const body = pin ? removeTagTokens(raw, (n) => n === PIN_TAG) : raw
  const tags = await loadTags(userId)
  const explicit = await resolveTags(userId, extractTagTokens(raw), tags)
  const tagIds = withParents([...explicit.map((t) => t.id), ...keywordTagIds(body, tags)], tags)

  const { data: msg, error } = await admin
    .from('messages')
    .insert({ ...base, content_type: 'note', body, pinned: pin, pinned_at: pin ? now.toISOString() : null })
    .select('id').single()
  if (error) throw error
  await tagMessage(msg.id, tagIds)
  previewLater(msg.id, extractUrls(body))

  let reply: string | null = null
  if (profile.reply_on_save) {
    const names = tags.filter((t) => tagIds.includes(t.id)).map((t) => `#${t.name}`)
    reply = names.length ? `Saved to ${names.join(' ')}.` : 'Saved.'
  }
  return { kind: 'note', messageId: msg.id, reply }
}

async function appendToList(userId: string, key: string, items: TodoItem[]): Promise<IngestResult | null> {
  const { data: lists, error } = await admin
    .from('messages')
    .select('id, title, todo_items, sms_keywords, sent_at, archived, content_type')
    .eq('user_id', userId)
    .eq('content_type', 'todo')
    .eq('archived', false)
    .neq('sms_keywords', '{}')
    .order('sent_at', { ascending: false })
    .limit(1000)
  if (error) throw error
  const list = matchListByKeyword(lists ?? [], key)
  if (!list) return null

  const todo: TodoItem[] = [...((list.todo_items as TodoItem[] | null) ?? []), ...items].slice(0, MAX_LIST_ITEMS)
  const { error: updErr } = await admin.from('messages').update({ todo_items: todo }).eq('id', list.id)
  if (updErr) throw updErr
  return {
    kind: 'list-append',
    messageId: list.id,
    reply: `Added ${plural(items.length, 'item')} to ${list.title ?? 'your list'} (${todo.length} total).`,
  }
}
