// Shared by the Twilio webhook and the fake phone: one text in → saved note + optional reply.
import { admin } from './admin.ts'
import { senderForPhone } from './accounts.ts'
import { env } from './env.ts'
import { ingest } from './ingest.ts'
import { MAX_FILE_BYTES, MAX_FILES, type StoredMedia, uploadMedia } from './media.ts'
import { normalizePhone } from './phone.ts'

export interface InboundText {
  from: string
  body: string
  channel: 'sms' | 'whatsapp'
  externalId?: string | null
  media?: { url: string; contentType: string }[]
  mediaAuth?: string | null // Basic auth header for fetching provider media
}

const HELP = () =>
  `${env.appName}: text anything to save it. Add #tags to file it. ` +
  `"#createlist #name" + items makes a list; "#name item" adds to it. ` +
  `"remind me tomorrow at 9am to …" sets a reminder. Dashboard: ${env.siteUrl}`

export async function handleInbound(msg: InboundText): Promise<string | null> {
  const phone = normalizePhone(msg.from)
  const body = (msg.body ?? '').trim()
  const log = (matched: string | null, result: string) =>
    admin.from('inbound_log').insert({ from_address: phone ?? msg.from, channel: msg.channel, body, matched_user_id: matched, result })

  if (!phone) {
    await log(null, 'bad-number')
    return null
  }
  if (/^(help|info)$/i.test(body)) {
    await log(null, 'help')
    return HELP()
  }
  // Carriers and Twilio handle STOP/START themselves; acknowledge and store nothing.
  if (/^(stop|stopall|unsubscribe|cancel|end|quit|start|unstop)$/i.test(body)) {
    await log(null, 'keyword')
    return null
  }

  const sender = await senderForPhone(phone)
  if (!sender) {
    await log(null, 'unknown-sender')
    return `This number isn't connected to a ${env.appName} account yet. Sign in at ${env.siteUrl} and add your phone under Account › Phone numbers.`
  }
  const { userId } = sender

  const media = await storeMedia(userId, msg)
  const result = await ingest({
    userId, text: body, source: msg.channel, channel: msg.channel, sender: phone, senderName: sender.name,
    externalId: msg.externalId ?? null, media,
  })
  await log(userId, result.kind)
  if (result.reply) {
    // Replies go back inside the webhook response; log them so the fake phone can show them.
    await admin.from('outbound_messages').insert({
      to_address: phone, channel: msg.channel, body: result.reply, provider: 'reply', status: 'replied',
    })
  }
  return result.reply
}

// Copy MMS/WhatsApp media into our own storage (message-media/<uid>/...) so links never expire.
async function storeMedia(userId: string, msg: InboundText) {
  const out: StoredMedia[] = []
  for (const [i, m] of (msg.media ?? []).slice(0, MAX_FILES).entries()) {
    try {
      const res = await fetch(m.url, { headers: msg.mediaAuth ? { Authorization: msg.mediaAuth } : {} })
      if (!res.ok) continue
      const bytes = await res.arrayBuffer()
      if (bytes.byteLength > MAX_FILE_BYTES) continue
      const type = m.contentType || res.headers.get('content-type') || 'application/octet-stream'
      const stored = await uploadMedia(userId, i, bytes, type)
      if (stored) out.push(stored)
    } catch { /* skip this attachment */ }
  }
  return out
}
