// Connect a phone to the signed-in account by texting it a 6-digit code.
//   { action: "send",   phone, kind: "primary" | "additional", name? }
//   { action: "check" | "verify", phone, code, kind, name? }   ("additionalPhone: true" = kind "additional")
//   { action: "remove", phone }
// A verified primary phone sets users_profile.phone, phone_verified and phone_verified_at.
import { admin, userFromRequest } from '../_shared/admin.ts'
import { env } from '../_shared/env.ts'
import { json, preflight } from '../_shared/http.ts'
import { normalizePhone, prettyPhone } from '../_shared/phone.ts'
import { sendText } from '../_shared/send.ts'

const sha256 = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
    .map((b) => b.toString(16).padStart(2, '0')).join('')

async function phoneOwner(phone: string): Promise<string | null> {
  const { data: p } = await admin.from('users_profile').select('id').eq('phone', phone).maybeSingle()
  if (p) return p.id
  const { data: a } = await admin.from('additional_phones').select('account_user_id').eq('phone', phone).eq('verified', true).maybeSingle()
  return a?.account_user_id ?? null
}

Deno.serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  const user = await userFromRequest(req)
  if (!user) return json({ error: 'unauthorized' }, 401)

  const b = await req.json().catch(() => ({}))
  const phone = normalizePhone(String(b.phone ?? ''))
  if (!phone) return json({ error: 'invalid_phone' }, 400)
  const kind = b.kind === 'additional' || b.additionalPhone === true ? 'additional' : 'primary'

  if (b.action === 'send') {
    const owner = await phoneOwner(phone)
    if (owner && owner !== user.id) return json({ error: 'phone_taken' }, 409)
    const { data: recent } = await admin
      .from('verification_codes').select('created_at').eq('user_id', user.id).eq('kind', 'phone')
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (recent && Date.now() - Date.parse(recent.created_at) < 30_000) return json({ error: 'wait_30s' }, 429)

    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')
    await admin.from('verification_codes').delete().eq('user_id', user.id).eq('kind', 'phone')
    await admin.from('verification_codes').insert({
      user_id: user.id, kind: 'phone', target: phone,
      code_hash: await sha256(`${user.id}:${phone}:${code}`),
      expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
    })
    await sendText(phone, `${code} is your ${env.appName} code. It expires in 10 minutes.`)
    return json({ sent: true, phone })
  }

  if (b.action === 'check' || b.action === 'verify') {
    const { data: row } = await admin
      .from('verification_codes').select('*').eq('user_id', user.id).eq('kind', 'phone').eq('target', phone)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (!row || Date.parse(row.expires_at) < Date.now()) return json({ error: 'code_expired' }, 400)
    if (row.attempts >= 5) return json({ error: 'too_many_attempts' }, 429)
    const ok = row.code_hash === (await sha256(`${user.id}:${phone}:${String(b.code ?? '').trim()}`))
    if (!ok) {
      await admin.from('verification_codes').update({ attempts: row.attempts + 1 }).eq('id', row.id)
      return json({ error: 'wrong_code' }, 400)
    }
    await admin.from('verification_codes').delete().eq('id', row.id)

    const owner = await phoneOwner(phone)
    if (owner && owner !== user.id) return json({ error: 'phone_taken' }, 409)
    if (kind === 'primary') {
      const { error } = await admin.from('users_profile')
        .update({ phone, phone_verified: true, phone_verified_at: new Date().toISOString() }).eq('id', user.id)
      if (error) return json({ error: 'save_failed' }, 500)
    } else {
      const { error } = await admin.from('additional_phones').upsert(
        { account_user_id: user.id, phone, name: b.name ?? null, verified: true }, { onConflict: 'phone' },
      )
      if (error) return json({ error: 'save_failed' }, 500)
    }
    await sendText(
      phone,
      `You're connected to ${env.appName}. Text ${prettyPhone(env.inboundNumber)} anything to save it. ` +
        `Try: "call the vet tomorrow #home". Text HELP for commands.`,
    )
    return json({ verified: true, phone, kind })
  }

  if (b.action === 'remove') {
    await admin.from('users_profile')
      .update({ phone: null, phone_verified: false, phone_verified_at: null }).eq('id', user.id).eq('phone', phone)
    await admin.from('additional_phones').delete().eq('account_user_id', user.id).eq('phone', phone)
    return json({ removed: true })
  }

  return json({ error: 'unknown_action' }, 400)
})
