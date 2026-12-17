// Twilio SMS/WhatsApp webhook. Point your Twilio number's "A message comes in" URL here.
// Until Twilio is set up, the fake phone (/dev/phone) posts here in the same format.
import { env } from '../_shared/env.ts'
import { json, preflight, twiml } from '../_shared/http.ts'
import { handleInbound } from '../_shared/inbound.ts'
import { validTwilioSignature } from '../_shared/send.ts'

Deno.serve(async (req) => {
  const pre = preflight(req)
  if (pre) return pre
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const isDev = req.headers.get('x-dev-phone') === '1'
  if (isDev && !env.devPhone) return json({ error: 'dev_phone_disabled' }, 403)

  const params: Record<string, string> = {}
  const type = req.headers.get('content-type') ?? ''
  if (type.includes('application/json')) {
    for (const [k, v] of Object.entries(await req.json())) params[k] = String(v)
  } else {
    for (const [k, v] of new URLSearchParams(await req.text())) params[k] = v
  }

  // Real Twilio traffic must carry a valid signature.
  if (!isDev) {
    const ok = await validTwilioSignature(req.headers.get('x-twilio-signature') ?? '', params)
    if (!ok) return json({ error: 'bad_signature' }, 403)
  }

  const from = params.From ?? ''
  const channel = /^whatsapp:/i.test(from) ? 'whatsapp' : 'sms'
  const n = Number(params.NumMedia ?? 0)
  const media = Array.from({ length: n }, (_, i) => ({
    url: params[`MediaUrl${i}`], contentType: params[`MediaContentType${i}`] ?? '',
  })).filter((m) => m.url)

  try {
    const reply = await handleInbound({
      from, body: params.Body ?? '', channel, externalId: params.MessageSid ?? null, media,
      mediaAuth: env.twilio.sid ? 'Basic ' + btoa(`${env.twilio.sid}:${env.twilio.token}`) : null,
    })
    return isDev ? json({ reply }) : twiml(reply ?? undefined)
  } catch (e) {
    console.error('inbound-message failed', e)
    return isDev ? json({ error: String(e) }, 500) : twiml('Sorry, that didn\'t save. Please try again.')
  }
})
