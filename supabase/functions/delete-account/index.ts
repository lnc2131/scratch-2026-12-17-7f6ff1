// Delete the signed-in account for good (behavior-spec §3.3).
//   Body: { confirm: "DELETE", password }
//   → { ok: true } | { error: 'confirm_required' | 'wrong_password' | 'rate_limited' | 'unauthorized' | ... }
// Re-checks the password, removes the user's files under message-media/<uid>/, then deletes
// the auth user; every table row goes with it (all user tables cascade from auth.users).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { admin, userFromRequest } from '../_shared/admin.ts'
import { env } from '../_shared/env.ts'
import { json, preflight } from '../_shared/http.ts'
import { listUserMedia, MEDIA_BUCKET } from '../_shared/media.ts'

Deno.serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)
  const user = await userFromRequest(req)
  if (!user) return json({ error: 'unauthorized' }, 401)

  const b = await req.json().catch(() => ({}))
  if (b.confirm !== 'DELETE') return json({ error: 'confirm_required' }, 400)
  const password = typeof b.password === 'string' ? b.password : ''
  if (!password || !user.email) return json({ error: 'wrong_password' }, 400)

  // Check the password with a throwaway anon client, so no session is kept anywhere.
  const anon = createClient(env.supabaseUrl, env.anonKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: signIn, error: signInErr } = await anon.auth.signInWithPassword({ email: user.email, password })
  if (signInErr) {
    if (signInErr.status === 429) return json({ error: 'rate_limited' }, 429)
    return json({ error: 'wrong_password' }, 400)
  }
  if (signIn.user?.id !== user.id) return json({ error: 'wrong_password' }, 400)

  try {
    const paths = await listUserMedia(user.id)
    for (let i = 0; i < paths.length; i += 1000) {
      const { error } = await admin.storage.from(MEDIA_BUCKET).remove(paths.slice(i, i + 1000))
      if (error) throw error
    }
    const { error } = await admin.auth.admin.deleteUser(user.id)
    if (error) throw error
  } catch (e) {
    console.error('delete-account failed', user.id, e)
    return json({ error: 'delete_failed' }, 500)
  }
  return json({ ok: true })
})
