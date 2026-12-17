// The signed-in user's profile row, shared by the dashboard and settings.
// Settings save one field at a time and update the screen first (optimistic).
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import type { Profile } from './types'
import { accentInk } from './tagColors'
import { zoneOf, type TimePrefs } from './format'

interface ProfileState {
  profile: Profile | null
  update: (patch: Partial<Profile>) => Promise<string | null>
  reload: () => Promise<void>
  /** CSS class for the dashboard root and portals: '', 'light-mode' or 'ink-mode'. */
  lookClass: string
  timePrefs: TimePrefs
}

const Ctx = createContext<ProfileState | null>(null)

export const FONT_STACKS = {
  courier: { family: '"Courier New", Courier, monospace', weight: 700 },
  modern: { family: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif', weight: 400 },
  classic: { family: 'Georgia, "Times New Roman", Times, serif', weight: 400 },
} as const

const INK_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600&family=Inter+Tight:wght@400;500;600;700;800&family=Instrument+Serif&display=swap'

/** Apply the look to <html>/<body> and mirror it to localStorage for the next boot. */
function applyLook(p: Profile) {
  const html = document.documentElement
  const ink = p.ui_theme === 'ink'
  html.classList.toggle('ink-dark', ink && p.ink_shade === 'dark')
  html.classList.toggle('ink-tags-multi', ink && p.ink_tag_style === 'multi')
  html.classList.toggle('light-root', !ink && p.theme === 'light')
  html.classList.remove('ink-boot')
  html.classList.toggle('ink-root', ink)
  const accent = ink && p.ink_tag_style && p.ink_tag_style !== 'multi' ? p.ink_tag_style : null
  html.style.setProperty('--app-ink-accent', accent ?? '')
  html.style.setProperty('--app-ink-accent-ink', accent ? accentInk(accent) : '')
  document.body.style.setProperty('--note-scale', String((p.note_text_scale || 100) / 100))
  const font = FONT_STACKS[p.dashboard_font] ?? FONT_STACKS.courier
  document.body.style.setProperty('--dashboard-font', font.family)
  document.body.style.setProperty('--dashboard-font-weight', String(font.weight))
  if (ink && !document.getElementById('ink-fonts')) {
    const link = document.createElement('link')
    link.id = 'ink-fonts'
    link.rel = 'stylesheet'
    link.href = INK_FONTS_HREF
    document.head.appendChild(link)
  }
  try {
    localStorage.setItem('app:uiTheme', p.ui_theme)
    localStorage.setItem('app:inkShade', p.ink_shade)
    localStorage.setItem('app:theme', p.theme)
  } catch {
    /* storage full or blocked: the look still applies for this visit */
  }
  window.dispatchEvent(new Event('app:skin-changed'))
}

export function ProfileProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)

  const reload = useCallback(async () => {
    const { data } = await supabase.from('users_profile').select('*').eq('id', userId).single()
    if (data) setProfile(data as Profile)
  }, [userId])

  useEffect(() => {
    reload()
  }, [reload])

  // Fill in the time zone from the browser the first time.
  useEffect(() => {
    if (profile && !profile.timezone) {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
      if (tz) supabase.from('users_profile').update({ timezone: tz }).eq('id', userId).then(() => setProfile({ ...profile, timezone: tz }))
    }
  }, [profile, userId])

  useEffect(() => {
    if (profile) applyLook(profile)
  }, [profile])

  const update = useCallback(
    async (patch: Partial<Profile>) => {
      const before = profile
      setProfile((p) => (p ? { ...p, ...patch } : p))
      const { error } = await supabase.from('users_profile').update(patch).eq('id', userId)
      if (error) {
        setProfile(before)
        return error.message
      }
      return null
    },
    [profile, userId],
  )

  const value = useMemo<ProfileState>(() => {
    const ink = profile?.ui_theme === 'ink'
    return {
      profile,
      update,
      reload,
      lookClass: ink ? 'ink-mode' : profile?.theme === 'light' ? 'light-mode' : '',
      timePrefs: {
        timezone: zoneOf(profile?.timezone),
        time_format: profile?.time_format ?? '12h',
        show_weekday: profile?.show_weekday ?? false,
      },
    }
  }, [profile, update, reload])

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useProfile() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useProfile must be used inside ProfileProvider')
  return v
}
