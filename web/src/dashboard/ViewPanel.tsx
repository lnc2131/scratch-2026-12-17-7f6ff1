// "View" panel from the dots button (ui-spec §2.3).
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import { useProfile } from '../lib/profile'
import type { Profile, ViewMode } from '../lib/types'

const ICONS: Record<ViewMode, React.ReactNode> = {
  list: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="3" y="3" width="8" height="10" rx="1.5" />
      <rect x="13" y="3" width="8" height="6" rx="1.5" />
      <rect x="3" y="15" width="8" height="6" rx="1.5" />
      <rect x="13" y="11" width="8" height="10" rx="1.5" />
    </svg>
  ),
  board: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="3" y="3" width="5" height="18" rx="1.5" />
      <rect x="9.5" y="3" width="5" height="12" rx="1.5" />
      <rect x="16" y="3" width="5" height="15" rx="1.5" />
    </svg>
  ),
  calendar: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </svg>
  ),
  swipe: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="6" y="4" width="12" height="16" rx="2" />
      <path d="M3 9v6M21 9v6" />
    </svg>
  ),
  flex: (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="3" y="3" width="8" height="8" rx="1.5" />
      <rect x="13" y="3" width="8" height="12" rx="1.5" />
      <rect x="3" y="13" width="8" height="8" rx="1.5" />
      <path d="M15 19h4M17 17v4" />
    </svg>
  ),
}

const LABELS: Record<ViewMode, string> = { list: 'List', board: 'Board', calendar: 'Calendar', swipe: 'Swipe', flex: 'Flex' }

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button role="switch" aria-checked={on} aria-label={label} className="app-switch" data-on={String(on)} onClick={() => onChange(!on)} />
}

export function ViewPanel({ onClose }: { onClose: () => void }) {
  const { profile, update } = useProfile()
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest('.dots-btn')) onClose()
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  if (!profile) return null
  const ink = profile.ui_theme === 'ink'
  const row = (key: keyof Profile, label: string, value: boolean, set: (v: boolean) => void) => (
    <div key={key} className="px-3.5 py-2.5 text-sm text-neutral-200 flex items-center justify-between gap-4">
      <span>{label}</span>
      <Switch on={value} onChange={set} label={label} />
    </div>
  )

  return (
    <div ref={ref} className="absolute right-0 top-full mt-2 w-[calc(100vw-2.5rem)] sm:w-[360px] rounded-2xl border border-neutral-800 bg-neutral-950 shadow-2xl z-40 p-3 space-y-4">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-lg font-bold text-white">View</h2>
        <button className="w-8 h-8 rounded-full border border-neutral-700 text-neutral-400 hover:text-white flex items-center justify-center" onClick={onClose} aria-label="Close">
          <X size={14} />
        </button>
      </div>
      <div>
        <div className="px-1 mb-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500">Layout</div>
        <div className="grid grid-cols-4 sm:grid-cols-5 gap-1.5">
          {(Object.keys(LABELS) as ViewMode[]).map((m) => {
            const on = profile.default_view_mode === m
            return (
              <button
                key={m}
                onClick={() => update({ default_view_mode: m })}
                className={`h-[68px] rounded-xl border text-[11px] font-bold flex-col items-center justify-center gap-1.5 ${m === 'flex' ? 'hidden sm:flex' : 'flex'} ${
                  on ? 'border-neutral-500 bg-neutral-800 text-white' : 'border-neutral-800 text-neutral-400 hover:border-neutral-600'
                }`}
              >
                {ICONS[m]}
                {LABELS[m]}
              </button>
            )
          })}
        </div>
      </div>
      <div>
        <div className="px-1 mb-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500">Display</div>
        <div className="rounded-2xl border border-neutral-800 divide-y divide-neutral-800">
          {row('show_date_sections', 'Group by time frame', profile.show_date_sections, (v) => update({ show_date_sections: v }))}
          {row('compact_view', 'Compact view', profile.compact_view, (v) => update({ compact_view: v }))}
          {row('sort_oldest', 'Oldest first', profile.sort_oldest, (v) => update({ sort_oldest: v }))}
          {row('hide_tag_bar', 'Hide tag bar', profile.hide_tag_bar, (v) => update({ hide_tag_bar: v }))}
          {row('hide_search_bar', 'Hide search bar', profile.hide_search_bar, (v) => update({ hide_search_bar: v }))}
          {!ink && row('theme', 'Light mode', profile.theme === 'light', (v) => update({ theme: v ? 'light' : 'dark' }))}
        </div>
      </div>
      <div>
        <div className="px-1 mb-2 text-[11px] font-bold uppercase tracking-wider text-neutral-500">Appearance</div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['Dark', { ui_theme: 'default', theme: 'dark' }],
              ['Light', { ui_theme: 'default', theme: 'light' }],
              ['Ink', { ui_theme: 'ink' }],
            ] as const
          ).map(([label, patch]) => {
            const on = label === 'Ink' ? ink : !ink && profile.theme === (label === 'Light' ? 'light' : 'dark')
            return (
              <button
                key={label}
                onClick={() => update(patch as Partial<Profile>)}
                className={`px-3 py-2.5 rounded-xl border text-center text-xs font-bold ${on ? 'border-white bg-white/10 text-white' : 'border-neutral-800 bg-neutral-900/40 text-neutral-400 hover:border-neutral-600'}`}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export const VIEW_NAMES: Record<ViewMode, string | null> = { list: null, board: 'Board View', calendar: 'Calendar View', swipe: 'Swipe View', flex: 'Flex View' }
