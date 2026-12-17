// Row shapes. They follow docs/spec/behavior-spec.md §1 and the schema contract.

export type Theme = 'dark' | 'light'
export type UiTheme = 'default' | 'ink'
export type ViewMode = 'list' | 'board' | 'calendar' | 'flex' | 'swipe'
export type SystemFilter = 'reminders' | 'lists' | 'archived' | 'videos' | 'untagged'

export interface Profile {
  id: string
  email: string | null
  first_name: string | null
  last_name: string | null
  phone: string | null
  phone_verified: boolean
  timezone: string | null
  theme: Theme
  ui_theme: UiTheme
  ink_shade: 'light' | 'dark'
  ink_tag_style: string | null
  dashboard_font: 'courier' | 'modern' | 'classic'
  note_text_scale: number
  tag_order: 'created' | 'alphabetical' | 'custom'
  default_view_mode: ViewMode
  show_date_sections: boolean
  compact_view: boolean
  sort_oldest: boolean
  hide_tag_bar: boolean
  hide_search_bar: boolean
  list_item_behavior: 'cross_off' | 'delete'
  reminder_after_send: 'cross_off' | 'delete'
  strip_tag_text: boolean
  show_weekday: boolean
  time_format: '12h' | '24h'
  push_reminders: boolean
  enable_2fa: boolean
  reply_on_save: boolean
  capture_token: string
  role: 'owner' | 'member'
  onboarding_completed_at: string | null
  created_at: string
}

export interface TodoItem {
  id: string
  text: string
  checked: boolean
  indent?: 1
}

export interface LinkPreview {
  url: string
  title?: string | null
  description?: string | null
  image?: string | null
  favicon?: string | null
  site_name?: string | null
  embed?: 'youtube' | 'vimeo' | 'tiktok' | 'instagram' | null
  hidden?: boolean
}

export interface Message {
  id: string
  user_id: string
  body: string
  title: string | null
  content_type: 'note' | 'todo'
  todo_items: TodoItem[] | null
  sms_keywords: string[]
  media_url: string | null
  media_urls: string[] | null
  media_content_type: string | null
  contains_url: boolean
  extracted_url: string | null
  extracted_urls: string[] | null
  link_previews: Record<string, LinkPreview> | null
  sent_at: string
  created_at: string
  done: boolean
  pinned: boolean
  pinned_at: string | null
  archived: boolean
  archived_at: string | null
  source: string | null
  sender_name: string | null
  email_subject: string | null
  email_from: string | null
  /** Filled by the client from message_tags. */
  tag_ids: string[]
}

export interface Tag {
  id: string
  user_id: string
  name: string
  color: string
  keywords: string[]
  parent_tag_id: string | null
  position: number | null
  created_at: string
}

export interface ReminderRule {
  id: string
  body: string
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly'
  interval: number
  by_weekday: number[] | null
  by_month_day: number | null
  nth: number | null
  by_month: number | null
  hour: number
  minute: number
  starts_at: string | null
  ends_at: string | null
  max_count: number | null
  sent_count: number
  summary: string
  timezone: string
  active: boolean
}

export interface Reminder {
  id: string
  user_id: string
  body: string
  remind_at: string
  sent: boolean
  sent_at: string | null
  rule_id: string | null
  message_id: string | null
  send_list: boolean
  channel: 'sms' | 'whatsapp'
  created_at: string
  rule: ReminderRule | null
  tag_ids: string[]
}

export interface SavedView {
  id: string
  name: string
  tag_ids: string[]
  mode: 'any' | 'all'
  system_filter: SystemFilter | null
  position: number | null
}

/** One item in the merged feed. */
export type FeedItem = { kind: 'note'; note: Message; at: number } | { kind: 'reminder'; reminder: Reminder; at: number }
