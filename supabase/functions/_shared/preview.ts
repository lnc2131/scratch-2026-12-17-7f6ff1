// Link preview cards: title, description, image and site name for a URL.
// Stored in messages.link_previews as a map keyed by the URL exactly as it appears in the body.
import { admin } from './admin.ts'

export interface LinkPreview {
  url: string
  title: string | null
  description: string | null
  image: string | null
  site_name: string | null
  favicon: string | null
  embed?: { kind: 'youtube' | 'vimeo' | 'tiktok'; id: string }
  hidden?: boolean
}

const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?|\[?f[cd][0-9a-f]{2}:)/i

// Refuse anything that points back into a private network.
export function safeUrl(raw: string): URL | null {
  try {
    const u = new URL(raw)
    if (!/^https?:$/.test(u.protocol)) return null
    if (PRIVATE_HOST.test(u.hostname)) return null
    return u
  } catch {
    return null
  }
}

function embedFor(u: URL): LinkPreview['embed'] | null {
  const host = u.hostname.replace(/^www\.|^m\./, '')
  if (host === 'youtu.be') return { kind: 'youtube', id: u.pathname.slice(1) }
  if (host === 'youtube.com') {
    const v = u.searchParams.get('v')
    if (v) return { kind: 'youtube', id: v }
    const m = u.pathname.match(/^\/(shorts|embed|live)\/([\w-]+)/)
    if (m) return { kind: 'youtube', id: m[2] }
  }
  if (host === 'vimeo.com') {
    const m = u.pathname.match(/^\/(\d+)/)
    if (m) return { kind: 'vimeo', id: m[1] }
  }
  if (host === 'tiktok.com') {
    const m = u.pathname.match(/\/video\/(\d+)/)
    if (m) return { kind: 'tiktok', id: m[1] }
  }
  return null
}

const decode = (s: string) =>
  s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n))).trim()

function meta(html: string, ...keys: string[]): string | null {
  for (const key of keys) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i')
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, 'i')
    const m = html.match(re1) ?? html.match(re2)
    if (m?.[1]) return decode(m[1])
  }
  return null
}

async function fetchText(url: string, ms = 6000, maxBytes = 1_000_000): Promise<string | null> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NotesLinkPreview/1.0)', Accept: 'text/html,*/*' },
    })
    if (!res.ok || !res.body) return null
    if (res.url && !safeUrl(res.url)) return null
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    while (size < maxBytes) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      size += value.length
    }
    reader.cancel().catch(() => {})
    const all = new Uint8Array(size)
    let o = 0
    for (const c of chunks) { all.set(c.subarray(0, Math.min(c.length, size - o)), o); o += c.length }
    return new TextDecoder().decode(all)
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

export async function fetchPreview(raw: string): Promise<LinkPreview | null> {
  const u = safeUrl(raw)
  if (!u) return null
  const embed = embedFor(u)
  const out: LinkPreview = {
    url: raw, title: null, description: null, image: null,
    site_name: u.hostname.replace(/^www\./, ''), favicon: `${u.origin}/favicon.ico`,
  }
  if (embed) out.embed = embed

  if (embed?.kind === 'youtube') {
    const o = await fetchText(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(u.toString())}`)
    try {
      const j = JSON.parse(o ?? '')
      out.title = j.title ?? null
      out.site_name = 'YouTube'
      out.description = j.author_name ?? null
    } catch { /* fall back to defaults */ }
    out.image = `https://i.ytimg.com/vi/${embed.id}/hqdefault.jpg`
    return out
  }

  const html = await fetchText(u.toString())
  if (!html) return out
  out.title = meta(html, 'og:title', 'twitter:title') ?? (html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)?.[1] ? decode(html.match(/<title[^>]*>([^<]{1,300})<\/title>/i)![1]) : null)
  out.description = meta(html, 'og:description', 'twitter:description', 'description')
  const img = meta(html, 'og:image', 'twitter:image', 'og:image:url')
  out.image = img ? new URL(img, u).toString() : null
  out.site_name = meta(html, 'og:site_name') ?? out.site_name
  const icon = html.match(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]*href=["']([^"']+)["']/i)?.[1]
  if (icon) out.favicon = new URL(decode(icon), u).toString()
  return out
}

export async function fetchPreviews(urls: string[]): Promise<LinkPreview[]> {
  const results = await Promise.all(urls.slice(0, 5).map((u) => fetchPreview(u).catch(() => null)))
  return results.filter((r): r is LinkPreview => !!r)
}

// Merge fresh previews into a note's link_previews map. A hidden entry stays hidden.
export async function storePreviews(messageId: string, previews: LinkPreview[]) {
  if (!previews.length) return null
  const { data: row } = await admin.from('messages').select('link_previews').eq('id', messageId).maybeSingle()
  if (!row) return null
  const map: Record<string, LinkPreview> = { ...(row.link_previews ?? {}) }
  for (const p of previews) map[p.url] = map[p.url]?.hidden ? { ...p, hidden: true } : p
  await admin.from('messages').update({ link_previews: map }).eq('id', messageId)
  return map
}
