// Link previews (behavior-spec §3.5).
//   { url, messageId?, refresh? } → the preview object (or null). With messageId (one of your
//     notes), it is also saved into that note's link_previews[url], keeping a hidden flag.
//   { message_id } → refresh every URL in that note; returns { link_previews }.
import { admin, userFromRequest } from '../_shared/admin.ts'
import { json, preflight } from '../_shared/http.ts'
import { fetchPreview, fetchPreviews, storePreviews } from '../_shared/preview.ts'

Deno.serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  const user = await userFromRequest(req)
  if (!user) return json({ error: 'unauthorized' }, 401)
  const b = await req.json().catch(() => ({}))
  const messageId = b.messageId ?? b.message_id ?? null

  let note: { id: string; extracted_urls: string[] | null } | null = null
  if (messageId) {
    const { data } = await admin
      .from('messages').select('id, extracted_urls').eq('id', messageId).eq('user_id', user.id).maybeSingle()
    if (!data) return json({ error: 'not_found' }, 404)
    note = data
  }

  if (b.url) {
    const preview = await fetchPreview(String(b.url))
    if (preview && note) await storePreviews(note.id, [preview])
    return json(preview)
  }
  if (note) {
    const map = await storePreviews(note.id, await fetchPreviews(note.extracted_urls ?? []))
    return json({ link_previews: map })
  }
  return json({ error: 'missing_url' }, 400)
})
