// The 16 tag colors (ui-spec §1.6). Class strings are kept literal so Tailwind sees them.

export interface TagColor {
  key: string
  label: string
  border: string
  text: string
  fill: string
  swatch: string
}

export const TAG_COLORS: TagColor[] = [
  { key: 'sky', label: 'Blue', border: 'border-sky-500', text: 'text-sky-400', fill: 'bg-sky-500/10', swatch: '#0ea5e9' },
  { key: 'green', label: 'Green', border: 'border-green-500', text: 'text-green-400', fill: 'bg-green-500/10', swatch: '#22c55e' },
  { key: 'amber', label: 'Amber', border: 'border-amber-500', text: 'text-amber-400', fill: 'bg-amber-500/10', swatch: '#f59e0b' },
  { key: 'red', label: 'Red', border: 'border-red-500', text: 'text-red-400', fill: 'bg-red-500/10', swatch: '#ef4444' },
  { key: 'rose', label: 'Pink', border: 'border-rose-500', text: 'text-rose-400', fill: 'bg-rose-500/10', swatch: '#f43f5e' },
  { key: 'teal', label: 'Teal', border: 'border-teal-500', text: 'text-teal-400', fill: 'bg-teal-500/10', swatch: '#14b8a6' },
  { key: 'orange', label: 'Orange', border: 'border-orange-500', text: 'text-orange-400', fill: 'bg-orange-500/10', swatch: '#f97316' },
  { key: 'cyan', label: 'Cyan', border: 'border-cyan-500', text: 'text-cyan-400', fill: 'bg-cyan-500/10', swatch: '#06b6d4' },
  { key: 'lime', label: 'Lime', border: 'border-lime-500', text: 'text-lime-400', fill: 'bg-lime-500/10', swatch: '#84cc16' },
  { key: 'fuchsia', label: 'Fuchsia', border: 'border-fuchsia-500', text: 'text-fuchsia-400', fill: 'bg-fuchsia-500/10', swatch: '#d946ef' },
  { key: 'slate', label: 'Slate', border: 'border-slate-400', text: 'text-slate-300', fill: 'bg-slate-500/10', swatch: '#94a3b8' },
  { key: 'rose2', label: 'Rose', border: 'border-rose-400', text: 'text-rose-400', fill: 'bg-rose-400/10', swatch: '#fb7185' },
  { key: 'peach', label: 'Peach', border: 'border-orange-300', text: 'text-orange-300', fill: 'bg-orange-300/10', swatch: '#fdba74' },
  { key: 'white', label: 'White', border: 'border-white/60', text: 'text-white', fill: 'bg-white/10', swatch: '#ffffff' },
  { key: 'lime2', label: 'Light lime', border: 'border-lime-400', text: 'text-lime-400', fill: 'bg-lime-400/10', swatch: '#a3e635' },
  { key: 'lavender', label: 'Lavender', border: 'border-violet-300', text: 'text-violet-300', fill: 'bg-violet-300/10', swatch: '#c4b5fd' },
]

const byKey = new Map(TAG_COLORS.map((c) => [c.key, c]))

/** Unknown or empty keys fall back to sky. */
export const tagColor = (key: string | null | undefined): TagColor => byKey.get(key ?? '') ?? TAG_COLORS[0]

/** Classes for an active chip / pill of this color, plus the Ink hook classes. */
export const tagClasses = (key: string | null | undefined) => {
  const c = tagColor(key)
  return `${c.border} ${c.text} ${c.fill} tag-${c.key}`
}

/** New tags take the next color in the list. */
export const nextTagColor = (tagCount: number) => TAG_COLORS[tagCount % TAG_COLORS.length].key

// System filter chip colors (not user tags).
export const SYSTEM_CHIP = {
  reminders: 'border-amber-500 text-amber-400 bg-amber-500/10',
  lists: 'border-sky-500 text-sky-400 bg-sky-500/10',
  videos: 'border-emerald-500 text-emerald-400 bg-emerald-500/10',
  neutral: 'border-neutral-600 text-white bg-neutral-800',
} as const

// Ink accent swatches (ui-spec §1.5).
export const INK_ACCENTS: { label: string; hex: string }[] = [
  { label: 'Black', hex: '#111111' },
  { label: 'Red', hex: '#dc2626' },
  { label: 'Orange', hex: '#f97316' },
  { label: 'Amber', hex: '#f59e0b' },
  { label: 'Yellow', hex: '#eab308' },
  { label: 'Green', hex: '#16a34a' },
  { label: 'Emerald', hex: '#10b981' },
  { label: 'Teal', hex: '#14b8a6' },
  { label: 'Cyan', hex: '#06b6d4' },
  { label: 'Carolina', hex: '#4b9cd3' },
  { label: 'Blue', hex: '#2563eb' },
  { label: 'Indigo', hex: '#4f46e5' },
  { label: 'Purple', hex: '#9333ea' },
  { label: 'Violet', hex: '#a855f7' },
  { label: 'Pink', hex: '#ec4899' },
  { label: 'Light pink', hex: '#f9a8d4' },
  { label: 'Slate', hex: '#64748b' },
]

/** Text color that reads on top of an accent fill. */
export function accentInk(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#ffffff'
  const n = parseInt(m[1], 16)
  const lin = (v: number) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255)
  return (1.05) / (L + 0.05) >= (L + 0.05) / 0.05 ? '#ffffff' : '#111111'
}
