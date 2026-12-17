import { admin } from './admin.ts'
import { env, twilioEnabled } from './env.ts'

export type Channel = 'sms' | 'whatsapp'

// Send a text. Always logged in outbound_messages (the fake phone reads that log).
// When Twilio settings are present it is also sent for real.
export async function sendText(to: string, body: string, channel: Channel = 'sms') {
  const row = { to_address: to, channel, body, provider: twilioEnabled() ? 'twilio' : 'log', status: 'queued' }
  const { data: logged } = await admin.from('outbound_messages').insert(row).select('id').single()

  if (!twilioEnabled()) {
    await admin.from('outbound_messages').update({ status: 'logged' }).eq('id', logged?.id)
    return { ok: true, provider: 'log' as const }
  }

  const from = channel === 'whatsapp' ? `whatsapp:${env.twilio.whatsappFrom || env.twilio.from}` : env.twilio.from
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.twilio.sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + btoa(`${env.twilio.sid}:${env.twilio.token}`),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: channel === 'whatsapp' ? `whatsapp:${to}` : to, From: from, Body: body }),
  })
  const out = await res.json().catch(() => ({}))
  await admin
    .from('outbound_messages')
    .update({ status: res.ok ? 'sent' : 'failed', provider_id: out.sid ?? null, error: res.ok ? null : JSON.stringify(out) })
    .eq('id', logged?.id)
  return { ok: res.ok, provider: 'twilio' as const }
}

// Check Twilio's X-Twilio-Signature header (HMAC-SHA1 of URL + sorted form params).
export async function validTwilioSignature(signature: string, params: Record<string, string>) {
  if (!env.twilio.token || !env.twilio.webhookUrl) return false
  const data = env.twilio.webhookUrl + Object.keys(params).sort().map((k) => k + params[k]).join('')
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(env.twilio.token), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'],
  )
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data))
  const expected = btoa(String.fromCharCode(...new Uint8Array(mac)))
  return expected === signature
}
