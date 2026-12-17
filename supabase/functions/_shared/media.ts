// Attachments live in the private bucket message-media under <user id>/. Notes store the
// object PATH (never a URL); the dashboard signs URLs when it shows them.
import { admin } from './admin.ts'

export const MEDIA_BUCKET = 'message-media'
export const MAX_FILES = 10
export const MAX_FILE_BYTES = 15 * 1024 * 1024

export interface StoredMedia {
  path: string
  contentType: string
}

const EXT: Record<string, string> = {
  'image/jpeg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp', 'image/heic': '.heic',
  'video/mp4': '.mp4', 'video/quicktime': '.mov', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'audio/amr': '.amr',
  'audio/mp4': '.m4a', 'application/pdf': '.pdf', 'text/vcard': '.vcf', 'text/x-vcard': '.vcf',
}

export const extFor = (type: string) => EXT[type.split(';')[0].trim().toLowerCase()] ?? ''

// Upload one attachment as <uid>/<timestamp>-<index><ext>. Returns null if storage refuses it.
export async function uploadMedia(
  userId: string,
  index: number,
  bytes: ArrayBuffer | Uint8Array,
  contentType: string,
): Promise<StoredMedia | null> {
  const type = contentType || 'application/octet-stream'
  const path = `${userId}/${Date.now()}-${index}${extFor(type)}`
  const { error } = await admin.storage.from(MEDIA_BUCKET).upload(path, bytes, { contentType: type, upsert: false })
  if (error) {
    console.error('media upload failed', path, error.message)
    return null
  }
  return { path, contentType: type }
}

// Every object under <uid>/, including sub-folders.
export async function listUserMedia(userId: string): Promise<string[]> {
  const out: string[] = []
  const folders = [userId]
  while (folders.length) {
    const folder = folders.pop()!
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await admin.storage.from(MEDIA_BUCKET).list(folder, { limit: 1000, offset })
      if (error) throw error
      for (const item of data ?? []) {
        // Folders come back without an id.
        if (item.id) out.push(`${folder}/${item.name}`)
        else folders.push(`${folder}/${item.name}`)
      }
      if (!data || data.length < 1000) break
    }
  }
  return out
}
