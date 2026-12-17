// Display helpers for note text: links, search highlights, tag stripping, checklists.
import { Fragment, type ReactNode } from 'react'

const URL_RE = /\bhttps?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/gi
import {
  CREATE_LIST_TAG,
  PIN_TAG,
  TAG_MAX_LENGTH,
  extractTagTokens,
  keywordTagIds as sharedKeywordTagIds,
  normalizeTagName as sharedNormalize,
  removeTagTokens,
  tagMatchKey,
  type TagLike,
} from '@shared/textrules.ts'

// Tag rules come from the same file the server uses, so typed and texted notes agree.
/** Tag match key: normalized uppercase name without diacritics (behavior-spec §4.1). */
export const matchKey = tagMatchKey

/** Normalize a typed tag name: NFC, uppercase, letters/marks/numbers/_/- only, max 20. */
export const normalizeTagName = (s: string) => Array.from(sharedNormalize(s)).slice(0, TAG_MAX_LENGTH).join('')

/** Hide #tokens that name one of the note's tags or their keywords (display only). */
export function stripTagText(body: string, keys: Set<string>): string {
  if (keys.size === 0) return body
  return removeTagTokens(body, (name) => keys.has(tagMatchKey(name)))
}

/** Remove the #pin control word from typed text, as the server does for texted notes. */
export const withoutPinToken = (text: string) => removeTagTokens(text, (name) => name === PIN_TAG)

export const displayUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')
export const domainOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '')
  } catch {
    return displayUrl(u).split('/')[0]
  }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Search terms worth highlighting. */
export function queryTerms(query: string): string[] {
  return query
    .split(/\s+/)
    .map((t) => t.replace(/^#/, '').replace(/^"|"$/g, ''))
    .filter((t) => t.length >= 2)
}

function highlight(text: string, terms: string[], keyBase: string): ReactNode {
  if (terms.length === 0 || !text) return text
  const re = new RegExp(`(${terms.map(escapeRe).join('|')})`, 'gi')
  const parts = text.split(re)
  return parts.map((p, i) =>
    i % 2 === 1 ? (
      <mark key={`${keyBase}-${i}`} className="search-hit">
        {p}
      </mark>
    ) : (
      <Fragment key={`${keyBase}-${i}`}>{p}</Fragment>
    ),
  )
}

/** Text with bare URLs turned into quiet links and search terms highlighted. */
export function RichText({ text, terms = [], onLink }: { text: string; terms?: string[]; onLink?: (url: string) => void }) {
  const out: ReactNode[] = []
  let last = 0
  let i = 0
  for (const m of text.matchAll(URL_RE)) {
    const start = m.index ?? 0
    if (start > last) out.push(highlight(text.slice(last, start), terms, `t${i}`))
    const url = m[0]
    out.push(
      <a
        key={`u${i}`}
        href={url}
        target="_blank"
        rel="noreferrer noopener"
        className="plainlink"
        onClick={(e) => {
          e.stopPropagation()
          if (onLink) {
            e.preventDefault()
            onLink(url)
          }
        }}
      >
        {highlight(displayUrl(url), terms, `l${i}`)}
      </a>,
    )
    last = start + url.length
    i++
  }
  if (last < text.length) out.push(highlight(text.slice(last), terms, 'end'))
  return <>{out}</>
}

/** Inline checklist lines inside a text note: "[ ] milk", "[x] eggs", "☐", "☑". */
const CHECK_RE = /^(\s*)(\[( |x|X)\]|☐|☑|✅)\s+(.*)$/

export type BodyBlock = { kind: 'text'; text: string } | { kind: 'check'; line: number; checked: boolean; text: string }

export function splitChecklist(body: string): BodyBlock[] {
  const blocks: BodyBlock[] = []
  let buf: string[] = []
  const flush = () => {
    if (buf.length) blocks.push({ kind: 'text', text: buf.join('\n') })
    buf = []
  }
  body.split('\n').forEach((line, idx) => {
    const m = CHECK_RE.exec(line)
    if (m) {
      flush()
      blocks.push({ kind: 'check', line: idx, checked: m[2] !== '[ ]' && m[2] !== '☐', text: m[4] })
    } else buf.push(line)
  })
  flush()
  return blocks
}

export function toggleChecklistLine(body: string, lineNo: number): string {
  const lines = body.split('\n')
  const m = CHECK_RE.exec(lines[lineNo] ?? '')
  if (!m) return body
  const checked = m[2] !== '[ ]' && m[2] !== '☐'
  lines[lineNo] = `${m[1]}${checked ? '[ ]' : '[x]'} ${m[4]}`
  return lines.join('\n')
}

/** Lines → list items for "Turn into list" (behavior-spec §4.4). */
export function linesToItems(text: string, newId: () => string) {
  return text
    .split('\n')
    .map((raw) => raw.replace(/[\u0000-\u0008\u000b-\u001f]/g, ''))
    .map((raw) => {
      let line = raw.trim()
      line = line.replace(/^([-*•‣◦·–—]|\d+[.)])\s+/, '')
      let checked = false
      const box = /^(\[( |x|X)\]|☐|☑|✓|✔|✅)\s*/.exec(line)
      if (box) {
        checked = !['[ ]', '☐'].includes(box[1])
        line = line.slice(box[0].length)
      }
      return { id: newId(), text: line.slice(0, 1000), checked }
    })
    .filter((i) => i.text)
    .slice(0, 1000)
}

/** #words in a text, normalized, without the control words #pin and #createlist. */
export function hashtagNames(text: string): string[] {
  return extractTagTokens(text).filter((n) => n !== PIN_TAG && n !== CREATE_LIST_TAG)
}

/** Tags whose name or trigger words appear as a word in the text (behavior-spec §4.2). */
export const keywordTagIds = (text: string, tags: TagLike[]): string[] => sharedKeywordTagIds(text, tags)
