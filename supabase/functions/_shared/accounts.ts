import { admin } from './admin.ts'

export interface PhoneSender {
  userId: string
  name: string | null // an additional phone's name, shown as sender_name
}

// Which account does this phone belong to? Verified primary phone first, then verified extra phones.
export async function senderForPhone(phone: string): Promise<PhoneSender | null> {
  const { data: primary } = await admin
    .from('users_profile').select('id').eq('phone', phone).eq('phone_verified', true).maybeSingle()
  if (primary) return { userId: primary.id, name: null }
  const { data: extra } = await admin
    .from('additional_phones').select('account_user_id, name').eq('phone', phone).eq('verified', true).maybeSingle()
  return extra ? { userId: extra.account_user_id, name: extra.name ?? null } : null
}

export async function userIdForCaptureToken(token: string): Promise<string | null> {
  if (!token || token.length < 16) return null
  const { data } = await admin.from('users_profile').select('id').eq('capture_token', token).maybeSingle()
  return data?.id ?? null
}
