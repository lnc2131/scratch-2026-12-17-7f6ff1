// Build export files in the browser (behavior-spec §5.5). Pure functions, no network.
import { APP_NAME } from '../lib/brand'

export type ExportFormat = 'csv' | 'markdown' | 'text' | 'json'

export const FORMATS: { key: ExportFormat; label: string; ext: string; mime: string }[] = [
  { key: 'csv', label: 'CSV', ext: 'csv', mime: 'text/csv' },
  { key: 'markdown', label: 'Markdown', ext: 'md', mime: 'text/markdown' },
  { key: 'text', label: 'Plain text', ext: 'txt', mime: 'text/plain' },
  { key: 'json', label: 'JSON', ext: 'json', mime: 'application/json' },
]

export interface ExportNote {
  /** ISO time: sent_at, or created_at when missing. */
  date: string
  title: string | null
  body: string
  /** List items, or null for plain notes. */
  items: { text: string; checked: boolean }[] | null
  tags: string[]
  links: string[]
  attachments: string[]
  isList: boolean
  pinned: boolean
  archived: boolean
  source: string
}

// ---------------------------------------------------------------- CSV

/** A cell starting with = + - @ tab or CR would run as a formula in a spreadsheet. */
const guard = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v)
const cell = (v: string) => `"${guard(v).replace(/"/g, '""')}"`

function csvDate(iso: string, tz: string) {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
}

export function buildCsv(notes: ExportNote[], tz: string): string {
  const head = ['Date', 'Title', 'Note', 'Items', 'Tags', 'Links', 'Attachments', 'Type', 'Pinned', 'Archived', 'Source']
  const rows = notes.map((n) => [
    csvDate(n.date, tz),
    n.title ?? '',
    n.body,
    (n.items ?? []).map((i) => `${i.checked ? '☑' : '☐'} ${i.text}`).join('\n'),
    n.tags.join(', '),
    n.links.join('\n'),
    n.attachments.join('\n'),
    n.isList ? 'list' : 'note',
    n.pinned ? 'yes' : 'no',
    n.archived ? 'yes' : 'no',
    n.source,
  ])
  return '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

// ---------------------------------------------------------------- JSON

export function buildJson(notes: ExportNote[], summary: string, now = new Date()): string {
  return JSON.stringify(
    {
      export: `${APP_NAME} Notes`,
      exported_at: now.toISOString(),
      filters: summary,
      total: notes.length,
      notes: notes.map((n) => ({
        date: n.date,
        title: n.title,
        body: n.body,
        ...(n.isList ? { items: n.items ?? [] } : {}),
        tags: n.tags,
        links: n.links,
        attachments: n.attachments,
        type: n.isList ? 'list' : 'note',
        pinned: n.pinned,
        archived: n.archived,
        has_media: n.attachments.length > 0,
        source: n.source,
      })),
    },
    null,
    2,
  )
}

// ---------------------------------------------------------------- Markdown and plain text

export function buildDoc(notes: ExportNote[], summary: string, tz: string, kind: 'markdown' | 'text', now = new Date()): string {
  const md = kind === 'markdown'
  const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
  const timeFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' })
  const stamp = new Intl.DateTimeFormat('en-US', { timeZone: tz, dateStyle: 'medium', timeStyle: 'short' }).format(now)
  const count = `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`
  const out: string[] = []

  if (md) {
    out.push(`# ${APP_NAME} notes`, '', `Exported ${stamp}  `, `Filters: ${summary}  `, `${count}`, '')
  } else {
    const title = `${APP_NAME} notes`
    out.push(title, '='.repeat(title.length), `Exported ${stamp}`, `Filters: ${summary}`, count, '')
  }

  let day = ''
  for (const n of notes) {
    const d = new Date(n.date)
    const thisDay = dayFmt.format(d)
    if (thisDay !== day) {
      day = thisDay
      if (md) out.push(`## ${day}`, '')
      else out.push('', day, '-'.repeat(day.length), '')
    }
    const flags = [n.pinned && 'pinned', n.archived && 'archived', n.isList && 'list'].filter(Boolean)
    const time = timeFmt.format(d) + (flags.length ? ` (${flags.join(', ')})` : '')
    out.push(md ? `### ${time}` : time)
    if (n.title) out.push(md ? `**${n.title}**` : n.title)
    if (n.body && n.body !== n.title) out.push(n.body)
    for (const i of n.items ?? []) out.push(md ? `- [${i.checked ? 'x' : ' '}] ${i.text}` : `${i.checked ? '☑' : '☐'} ${i.text}`)
    for (const l of n.links) out.push(md ? `<${l}>` : l)
    for (const a of n.attachments) out.push(`Attachment: ${a}`)
    if (n.tags.length) out.push(md ? `_${n.tags.map((t) => `#${t}`).join(' ')}_` : `[${n.tags.join(', ')}]`)
    out.push('')
  }
  return out.join('\n')
}

// ---------------------------------------------------------------- file name and download

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 60)
    .replace(/-+$/, '')
}

/** "#######-notes-2026-12-17-last-30-days.csv" */
export function exportFilename(summaryParts: string[], ext: string, today: string): string {
  const app = APP_NAME.replace(/[\\/:*?"<>|%\s]+/g, '-') || 'notes'
  const slug = slugify(summaryParts.join(' '))
  return `${app}-notes-${today}${slug ? `-${slug}` : ''}.${ext}`
}

export function download(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
