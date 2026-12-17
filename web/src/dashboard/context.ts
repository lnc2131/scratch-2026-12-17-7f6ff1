import { createContext, useContext } from 'react'
import type { MessagePatch } from '../lib/data'
import type { LinkPreview, Message, Reminder, Tag } from '../lib/types'

export interface DashApi {
  tags: Tag[]
  tagById: Map<string, Tag>
  terms: string[]
  compact: boolean
  hideLinkPreviews: boolean
  /** "Hold a card to": cross off instead of starting a selection. */
  holdToCrossOff: boolean
  /** Bulk selection; null when not selecting. */
  bulk: Set<string> | null
  openNote: (m: Message) => void
  openReminder: (r: Reminder) => void
  patchNote: (id: string, patch: MessagePatch) => Promise<void>
  setNoteTags: (m: Message, tagIds: string[]) => Promise<void>
  removeNote: (id: string) => Promise<void>
  openLink: (url: string, preview?: LinkPreview) => void
  openImages: (urls: string[], index: number) => void
  openVideo: (url: string) => void
  toggleBulk: (id: string) => void
  startBulk: (id: string) => void
  toast: (msg: string) => void
  /** Create a tag by name (already normalized); returns null on failure. */
  createTag: (name: string) => Promise<Tag | null>
  reloadReminders: () => void
  /** Re-read one note from the server and merge it into the feed. */
  refreshNote: (id: string) => Promise<void>
  userId: string
}

export const DashContext = createContext<DashApi | null>(null)

export function useDash() {
  const v = useContext(DashContext)
  if (!v) throw new Error('useDash must be used inside the dashboard')
  return v
}
