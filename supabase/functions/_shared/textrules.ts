// Text rules shared by the Edge Functions and the web dashboard (behavior-spec §4.1–§4.4, §4.6).
// This file must stay free of imports: the web app loads it directly through a Vite alias,
// and Deno runs it as is. Everything here is a pure function.

// ------------------------------------------------------------------ types
export interface TodoItem {
  id: string
  text: string
  checked: boolean
  indent?: 1
}

/** The tag fields keyword auto-tagging needs (a `tags` row has them all). */
export interface TagLike {
  id: string
  name: string
  keywords?: string[] | null
  parent_tag_id?: string | null
}

/** The list fields append-by-keyword needs (a `messages` row has them all). */
export interface ListLike {
  sms_keywords?: string[] | null
  sent_at: string
  archived?: boolean | null
  content_type?: string | null
}

// ------------------------------------------------------------------ constants
/** Longest tag name, in characters (Unicode code points), as the database enforces. */
export const TAG_MAX_LENGTH = 20
/** Control words: they trigger behavior and are never stored as tags. */
export const PIN_TAG = 'PIN'
export const CREATE_LIST_TAG = 'CREATELIST'
export const DEFAULT_LIST_TITLE = 'To Do List'
export const MAX_LIST_ITEMS = 1000
export const MAX_ITEM_LENGTH = 1000

// A tag character: a Unicode letter, mark or number, '_' or '-'.
const TAG_CHAR = '[\\p{L}\\p{M}\\p{N}_-]'
const NOT_TAG_CHARS = new RegExp(`[^\\p{L}\\p{M}\\p{N}_-]`, 'gu')
const WORD_RUN = new RegExp(`${TAG_CHAR}+`, 'gu')
// "#" + one or more tag characters. A "#" glued to a word, a "/" or "&" (URL fragments,
// "a#b", HTML entities like "&#39;") does not start a tag.
const TAG_TOKEN = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_\\-#/&])#(${TAG_CHAR}+)`, 'gu')
const COMBINING_MARK = /\p{M}/gu

// ------------------------------------------------------------------ tags (§4.1)
/** NFC → uppercase → keep only letters, marks, numbers, "_" and "-". "#Café!" → "CAFÉ". */
export function normalizeTagName(raw: string): string {
  return (raw ?? '').normalize('NFC').toUpperCase().replace(NOT_TAG_CHARS, '').normalize('NFC')
}

/** Normalized name without diacritics, for matching: "café" and "CAFE" share the key "CAFE". */
export function tagMatchKey(name: string): string {
  return normalizeTagName(name).normalize('NFD').replace(COMBINING_MARK, '')
}

/** Length in characters as Postgres counts them (code points, not UTF-16 units). */
export const charLength = (s: string) => Array.from(s).length

/** A normalized name the database accepts (1..20 characters). */
export const isValidTagName = (name: string) => {
  const n = charLength(name)
  return n >= 1 && n <= TAG_MAX_LENGTH && name === normalizeTagName(name)
}

/** Normalized names of every "#tag" in the text, in order, without duplicates. */
export function extractTagTokens(text: string): string[] {
  const out: string[] = []
  for (const m of (text ?? '').matchAll(TAG_TOKEN)) {
    const name = normalizeTagName(m[1])
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

/** True when the text holds "#pin" (any case) anywhere. */
export const hasPinToken = (text: string) => extractTagTokens(text).includes(PIN_TAG)

/** True when the text holds "#createlist" (any case) anywhere. */
export const hasCreateListToken = (text: string) => extractTagTokens(text).includes(CREATE_LIST_TAG)

// Spaces and tabs collapse; line breaks stay, without blank-space padding.
function tidyWhitespace(s: string): string {
  return s
    .replace(/[ \t ]{2,}/g, ' ')
    .replace(/[ \t ]*\n[ \t ]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Remove the "#token"s for which `drop(normalizedName)` is true, then tidy whitespace. */
export function removeTagTokens(text: string, drop: (name: string) => boolean = () => true): string {
  return tidyWhitespace((text ?? '').replace(TAG_TOKEN, (all, tok: string) => (drop(normalizeTagName(tok)) ? '' : all)))
}

/**
 * The strip_tag_text display rule (§4.1): hide each "#token" whose match key equals one of the
 * note's tag names or one of those tags' keywords. Display only; the stored body keeps them.
 */
export function stripTagTokensForDisplay(body: string, tagNames: string[], tagKeywords: string[] = []): string {
  const keys = new Set([...tagNames, ...tagKeywords].map(tagMatchKey).filter(Boolean))
  if (!keys.size) return body ?? ''
  return removeTagTokens(body, (name) => keys.has(tagMatchKey(name)))
}

// ------------------------------------------------------------------ keyword auto-tagging (§4.2)
/** Match keys of every run of letters, marks, numbers, "_" and "-" in the text. */
export function wordKeys(text: string): Set<string> {
  const out = new Set<string>()
  for (const m of (text ?? '').matchAll(WORD_RUN)) {
    const key = tagMatchKey(m[0])
    if (key) out.add(key)
  }
  return out
}

/**
 * Ids of the tags the text should carry: a tag applies when any word equals its name or one of
 * its keywords (case- and diacritic-insensitive). Applying a child also applies its parent.
 * Pass `email_subject + "\n" + body` (optionally with the title) as the text.
 */
export function keywordTagIds(text: string, tags: TagLike[]): string[] {
  const words = wordKeys(text)
  const hits: string[] = []
  for (const t of tags) {
    const keys = [t.name, ...(t.keywords ?? [])].map(tagMatchKey).filter(Boolean)
    if (keys.some((k) => words.has(k))) hits.push(t.id)
  }
  return withParents(hits, tags)
}

/** The given tag ids plus every ancestor, without duplicates. */
export function withParents(tagIds: string[], tags: TagLike[]): string[] {
  const byId = new Map(tags.map((t) => [t.id, t]))
  const out: string[] = []
  for (const id of tagIds) {
    let cur: string | null | undefined = id
    while (cur && !out.includes(cur)) {
      out.push(cur)
      cur = byId.get(cur)?.parent_tag_id
    }
  }
  return out
}

// ------------------------------------------------------------------ list items (§4.4)
/** A random id for a new list item. */
export function newItemId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto
  if (c?.randomUUID) return c.randomUUID()
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
}

const BULLET = /^(?:[-*]\s+|[•‣◦·–—]\s*|\d{1,3}[.)]\s+)/
const CHECKBOX = /^(?:\[( |x|X)\]|(☐)|(☑|✓|✔|✅))\uFE0F?\s*/
// deno-lint-ignore no-control-regex
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/g

/**
 * One line → an item, or null for a blank line. Strips a leading bullet ("- * • ‣ ◦ · – —")
 * or "1." / "1)" number, then an optional checkbox ("[ ]", "[x]", "☐", "☑", "✓", "✔", "✅");
 * a checked mark sets checked. A line indented by a tab or 2+ spaces becomes a sub-item.
 */
export function parseListLine(line: string): Omit<TodoItem, 'id'> | null {
  const raw = (line ?? '').replace(/\r$/, '')
  const indented = /^(?:\t| {2,})\S/.test(raw)
  let s = raw.trim().replace(BULLET, '')
  let checked = false
  const box = s.match(CHECKBOX)
  if (box) {
    checked = !!(box[3] || (box[1] && box[1] !== ' '))
    s = s.slice(box[0].length)
  }
  s = s.replace(CONTROL, ' ').replace(/\s{2,}/g, ' ').trim()
  if (!s) return null
  const text = Array.from(s).slice(0, MAX_ITEM_LENGTH).join('')
  return indented ? { text, checked, indent: 1 } : { text, checked }
}

/** Lines → list items (blank lines skipped, at most 1000 items of at most 1000 characters). */
export function linesToTodoItems(lines: string[]): TodoItem[] {
  const out: TodoItem[] = []
  for (const line of lines) {
    if (out.length >= MAX_LIST_ITEMS) break
    const item = parseListLine(line)
    if (item) out.push({ id: newItemId(), ...item })
  }
  return out
}

/** Pasted or texted text → list items, one per line. */
export function parseListLines(text: string): TodoItem[] {
  return linesToTodoItems((text ?? '').split('\n'))
}

// ------------------------------------------------------------------ lists by text (§4.3)
export interface CreateListCommand {
  /** The list's tag (normalized) and keyword source, or null when no "#name" was given. */
  name: string | null
  /** Other "#tags" in the text, normalized (not CREATELIST, PIN or the name). */
  otherTags: string[]
  title: string
  items: TodoItem[]
  pin: boolean
}

/**
 * "#createlist #groceries\nEggs\nOat milk" → a list named GROCERIES with two unchecked items.
 * Words on the "#createlist" line other than tags become the title (default "To Do List");
 * every following line is an item. Returns null when the text has no "#createlist".
 */
export function parseCreateList(text: string): CreateListCommand | null {
  const raw = (text ?? '').replace(/\r\n?/g, '\n')
  const lines = raw.split('\n')
  const at = lines.findIndex((l) => extractTagTokens(l).includes(CREATE_LIST_TAG))
  if (at < 0) return null
  const tags = extractTagTokens(raw).filter((t) => t !== CREATE_LIST_TAG && t !== PIN_TAG)
  const name = tags.find((t) => charLength(t) <= TAG_MAX_LENGTH) ?? null
  const head = [...lines.slice(0, at), lines[at]].map((l) => removeTagTokens(l)).filter(Boolean).join(' ')
  const title = head.trim() || DEFAULT_LIST_TITLE
  const items = linesToTodoItems(lines.slice(at + 1).map((l) => removeTagTokens(l, (n) => n === PIN_TAG)))
  return {
    name,
    otherTags: tags.filter((t) => t !== name && charLength(t) <= TAG_MAX_LENGTH),
    title: Array.from(title).slice(0, 200).join(''),
    items,
    pin: hasPinToken(raw),
  }
}

export interface ListAppendCommand {
  /** Match key of the first word ("#groceries" or "groceries" → "GROCERIES"). */
  key: string
  /** Whether the first word was written as a "#tag". */
  hashed: boolean
  items: TodoItem[]
}

/**
 * "#groceries coffee" or "groceries coffee\nbread" → the first word's match key and the items
 * that follow it (the rest of the first line, then one per line). Null when nothing follows.
 */
export function parseListAppend(text: string): ListAppendCommand | null {
  const raw = (text ?? '').replace(/\r\n?/g, '\n').replace(/^\s+/, '')
  const m = raw.match(new RegExp(`^(#?)(${TAG_CHAR}+)`, 'u'))
  if (!m) return null
  const key = tagMatchKey(m[2])
  if (!key || key === CREATE_LIST_TAG || key === PIN_TAG) return null
  const rest = raw.slice(m[0].length)
  // The word must end at a space, the end, or punctuation followed by a space ("Groceries: milk");
  // so "https://…" or "a.b" never count.
  if (rest && !/^(?:\s|[:,.;—–-](?:\s|$))/u.test(rest)) return null
  const lines = rest.replace(/^[ \t]*[:,;—–-]?[ \t]*/, '').split('\n')
  const items = linesToTodoItems(lines)
  if (!items.length) return null
  return { key, hashed: m[1] === '#', items }
}

/** The newest non-archived list with a keyword whose match key equals `key`, or null. */
export function matchListByKeyword<T extends ListLike>(lists: T[], key: string): T | null {
  let best: T | null = null
  for (const l of lists) {
    if (l.archived) continue
    if (l.content_type && l.content_type !== 'todo') continue
    if (!(l.sms_keywords ?? []).some((k) => tagMatchKey(k) === key)) continue
    if (!best || Date.parse(l.sent_at) > Date.parse(best.sent_at)) best = l
  }
  return best
}

// ------------------------------------------------------------------ URLs (§4.6)
const URL_RE = /https?:\/\/[^\s<>"]+/gi
const URL_TRAILING = /[.,;:!?)\]}'"’”»]+$/

/**
 * Every http(s) URL in the text, in order, without duplicates, with trailing punctuation and
 * closing quotes trimmed. The database trigger (public.message_urls) applies the same rule.
 */
export function extractUrls(text: string): string[] {
  const out: string[] = []
  for (const m of (text ?? '').matchAll(URL_RE)) {
    const u = m[0].replace(URL_TRAILING, '')
    if (/^https?:\/\/[^/]/i.test(u) && !out.includes(u)) out.push(u)
  }
  return out
}
