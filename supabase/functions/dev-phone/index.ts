// Fake phone for testing without Twilio. Only works when DEV_PHONE_ENABLED=true.
//   GET  ?phone=+15551234567  → the conversation with the app number
//   POST { from, body }       → same path as a real incoming text
import { admin } from '../_shared/admin.ts'
import { env } from '../_shared/env.ts'
import { json, preflight } from '../_shared/http.ts'
import { handleInbound } from '../_shared/inbound.ts'
import { normalizePhone } from '../_shared/phone.ts'

Deno.serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  if (!env.devPhone) return json({ error: 'dev_phone_disabled' }, 403)

  if (req.method === 'GET') {
    const phone = normalizePhone(new URL(req.url).searchParams.get('phone') ?? '')
    if (!phone) return json({ error: 'invalid_phone' }, 400)
    const [{ data: ins }, { data: outs }] = await Promise.all([
      admin.from('inbound_log').select('body, created_at').eq('from_address', phone).order('created_at', { ascending: false }).limit(100),
      admin.from('outbound_messages').select('body, created_at').eq('to_address', phone).order('created_at', { ascending: false }).limit(100),
    ])
    const thread = [
      ...(ins ?? []).map((m) => ({ dir: 'in', body: m.body, at: m.created_at })),
      ...(outs ?? []).map((m) => ({ dir: 'out', body: m.body, at: m.created_at })),
    ].sort((a, b) => a.at.localeCompare(b.at))
    return json({ appNumber: env.inboundNumber, phone, thread })
  }

  if (req.method === 'POST') {
    const b = await req.json().catch(() => ({}))
    const reply = await handleInbound({
      from: String(b.from ?? ''), body: String(b.body ?? ''), channel: b.channel === 'whatsapp' ? 'whatsapp' : 'sms',
      externalId: `dev-${crypto.randomUUID()}`,
    })
    return json({ reply })
  }
  return json({ error: 'method_not_allowed' }, 405)
})
