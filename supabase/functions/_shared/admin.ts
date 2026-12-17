import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { env } from './env.ts'

// Service-role client. Bypasses RLS, so every query must filter by user id itself.
export const admin: SupabaseClient = createClient(env.supabaseUrl, env.serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

// Resolve the signed-in user from a request's Authorization header, or null.
export async function userFromRequest(req: Request) {
  const auth = req.headers.get('authorization') ?? ''
  const jwt = auth.replace(/^Bearer\s+/i, '')
  if (!jwt || jwt.startsWith('sb_')) return null
  const { data, error } = await admin.auth.getUser(jwt)
  if (error || !data.user) return null
  return data.user
}
