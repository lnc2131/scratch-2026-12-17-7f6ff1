// Save a note over HTTP. Used by the dashboard composer, the Chrome extension,
// iPhone Shortcuts, Android automations and curl.
//   Auth: a signed-in user's token (Authorization: Bearer <jwt>)   → source 'app'
//     or the personal capture token (x-capture-token header or ?token=) → source 'api',
//     or 'extension' / 'voice' when the body says so.
//   Body: JSON { text, source? }, form fields text=… source=… plus files (multipart, up to 10,
//     each under 15 MB; stored in message-media/<uid>/ and saved as paths), or plain text.
import { userFromRequest } from '../_shared/admin.ts'
import { userIdForCaptureToken } from '../_shared/accounts.ts'
import { json, preflight } from '../_shared/http.ts'
import { ingest, type Source } from '../_shared/ingest.ts'
import { MAX_FILE_BYTES, MAX_FILES, type StoredMedia, uploadMedia } from '../_shared/media.ts'

const TOKEN_SOURCES: Source[] = ['extension', 'voice']

Deno.serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const url = new URL(req.url)
  const token = req.headers.get('x-capture-token') ?? url.searchParams.get('token') ?? ''
  const user = await userFromRequest(req)
  const userId = user?.id ?? (await userIdForCaptureToken(token))
  if (!userId) return json({ error: 'unauthorized' }, 401)

  let text = ''
  let asked = ''
  const files: File[] = []
  const type = req.headers.get('content-type') ?? ''
  if (type.includes('application/json')) {
    const b = await req.json().catch(() => ({}))
    text = String(b.text ?? b.body ?? '')
    asked = String(b.source ?? '')
  } else if (type.includes('form')) {
    const f = await req.formData().catch(() => null)
    if (!f) return json({ error: 'bad_form' }, 400)
    text = String(f.get('text') ?? f.get('body') ?? '')
    asked = String(f.get('source') ?? '')
    for (const [, v] of f.entries()) if (v instanceof File) files.push(v)
  } else {
    text = await req.text()
  }
  const source: Source = user ? 'app' : TOKEN_SOURCES.includes(asked as Source) ? (asked as Source) : 'api'

  if (!text.trim() && !files.length) return json({ error: 'empty' }, 400)
  if (text.length > 20000) return json({ error: 'too_long' }, 413)
  if (files.length > MAX_FILES) return json({ error: 'too_many_files' }, 413)
  if (files.some((f) => f.size > MAX_FILE_BYTES)) return json({ error: 'file_too_large' }, 413)

  try {
    const media: StoredMedia[] = []
    for (const [i, f] of files.entries()) {
      const stored = await uploadMedia(userId, i, new Uint8Array(await f.arrayBuffer()), f.type)
      if (!stored) return json({ error: 'upload_failed' }, 500)
      media.push(stored)
    }
    const result = await ingest({ userId, text, source, media })
    return json(result)
  } catch (e) {
    console.error('capture failed', e)
    return json({ error: 'save_failed' }, 500)
  }
})
