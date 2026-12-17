import { createClient } from '@supabase/supabase-js'

export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY as string
export const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`
export const DEV_PHONE = import.meta.env.VITE_DEV_PHONE === 'true'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
})

// Call one of our Edge Functions as the signed-in user.
export async function callFunction<T = unknown>(name: string, body?: unknown, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T }> {
  const { data: s } = await supabase.auth.getSession()
  const token = s.session?.access_token
  const res = await fetch(`${FUNCTIONS_URL}/${name}`, {
    method: body === undefined ? 'GET' : 'POST',
    ...init,
    headers: {
      apikey: SUPABASE_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = (await res.json().catch(() => ({}))) as T
  return { ok: res.ok, status: res.status, data }
}
