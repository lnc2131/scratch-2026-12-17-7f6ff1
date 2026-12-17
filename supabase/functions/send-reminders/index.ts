// Sends every reminder that is due. Called once a minute by pg_cron (see migrations).
// A repeating rule keeps exactly one unsent reminders row: after sending, the next one is
// inserted while the rule is active and inside ends_at / max_count (behavior-spec §1.4, §9.2).
import { admin } from '../_shared/admin.ts'
import { env } from '../_shared/env.ts'
import { json } from '../_shared/http.ts'
import { nextOccurrence, ruleFromRow, type TodoItem } from '../_shared/parse.ts'
import { type Channel, sendText } from '../_shared/send.ts'

interface Due {
  id: string
  user_id: string
  rule_id: string | null
  message_id: string | null
  body: string
  remind_at: string
  send_list: boolean
  channel: Channel | null
}

async function listText(messageId: string): Promise<string> {
  const { data: list } = await admin.from('messages').select('todo_items').eq('id', messageId).maybeSingle()
  const open = ((list?.todo_items as TodoItem[] | null) ?? []).filter((i) => !i.checked)
  return open.length ? '\n' + open.map((i) => `${i.indent ? '  ' : ''}• ${i.text}`).join('\n') : '\n(Everything on the list is done.)'
}

async function scheduleNext(r: Due) {
  const { data: rule } = await admin.from('reminder_rules').select('*').eq('id', r.rule_id).maybeSingle()
  if (!rule) return
  const count = (rule.sent_count ?? 0) + 1
  const next = rule.active ? nextOccurrence(ruleFromRow(rule), new Date(r.remind_at), rule.timezone) : null
  const more = !!next && (rule.max_count == null || count < rule.max_count)
  await admin.from('reminder_rules').update({ sent_count: count, active: rule.active && more }).eq('id', rule.id)
  if (!more) return

  // Keep the invariant: one unsent row per rule (the dashboard may already have made it).
  const { count: pending } = await admin
    .from('reminders').select('id', { count: 'exact', head: true }).eq('rule_id', rule.id).eq('sent', false)
  if (pending) return
  const { data: created, error } = await admin
    .from('reminders')
    .insert({
      user_id: r.user_id, body: rule.body ?? r.body, remind_at: next!.toISOString(), rule_id: rule.id,
      message_id: rule.message_id ?? r.message_id, send_list: rule.send_list || r.send_list,
      channel: rule.channel ?? r.channel ?? 'sms',
    })
    .select('id').single()
  if (error) throw error
  const { data: tags } = await admin.from('reminder_tags').select('tag_id').eq('reminder_id', r.id)
  if (tags?.length) {
    await admin.from('reminder_tags').insert(tags.map((t) => ({ reminder_id: created.id, tag_id: t.tag_id })))
  }
}

Deno.serve(async (req) => {
  if (!env.cronSecret || req.headers.get('x-cron-secret') !== env.cronSecret) return json({ error: 'unauthorized' }, 401)

  const { data: due } = await admin
    .from('reminders').select('id, user_id, rule_id, message_id, body, remind_at, send_list, channel')
    .eq('sent', false).lte('remind_at', new Date().toISOString()).order('remind_at').limit(200)

  let sent = 0
  let failed = 0
  for (const r of (due ?? []) as Due[]) {
    // Claim it first so two overlapping runs never send the same reminder twice.
    const { data: claimed } = await admin
      .from('reminders').update({ sent: true, sent_at: new Date().toISOString() })
      .eq('id', r.id).eq('sent', false).select('id')
    if (!claimed?.length) continue

    try {
      const { data: profile } = await admin
        .from('users_profile').select('phone, reminder_after_send').eq('id', r.user_id).maybeSingle()
      let to: string | null = profile?.phone ?? null
      if (r.rule_id) {
        const { data: rule } = await admin.from('reminder_rules').select('target_phone').eq('id', r.rule_id).maybeSingle()
        to = rule?.target_phone || to
      }
      let text = `Reminder: ${r.body}`
      if (r.send_list && r.message_id) text += await listText(r.message_id)
      if (to) {
        await sendText(to, text, r.channel ?? 'sms')
        sent++
      }

      if (r.rule_id) await scheduleNext(r)
      // reminder_after_send: 'cross_off' keeps the sent row (shown struck through), 'delete' removes it.
      if (profile?.reminder_after_send === 'delete') await admin.from('reminders').delete().eq('id', r.id)
    } catch (e) {
      failed++
      console.error('send-reminders: reminder failed', r.id, e)
    }
  }
  return json({ due: due?.length ?? 0, sent, failed })
})
