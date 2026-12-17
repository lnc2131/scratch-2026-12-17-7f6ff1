// The signed-in "Account" screen at /account/:section? (ui-spec §5.2).
// Desktop (≥1024px): fixed sidebar + content. Phones: grouped list, each row opens a sub-page.
import { useEffect, useState, useSyncExternalStore, type ComponentType } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronLeft, ChevronRight, Database, LifeBuoy, LogOut, Mail, Palette, Plug, ShieldCheck, Smartphone, type LucideIcon } from 'lucide-react'
import { APP_NAME } from '../lib/brand'
import { useAuth } from '../lib/auth'
import { useProfile } from '../lib/profile'
import { supabase } from '../lib/supabase'
import PhoneSection from './PhoneSection'
import EmailSection from './EmailSection'
import SecuritySection from './SecuritySection'
import AppearanceSection from './AppearanceSection'
import DataSection from './DataSection'
import IntegrationsSection from './IntegrationsSection'
import SupportSection from './SupportSection'

interface Section {
  key: string
  label: string
  icon: LucideIcon
  group: 'Account' | 'App'
  blurb: string
  View: ComponentType
}

const SECTIONS: Section[] = [
  { key: 'phone', label: 'Phone Numbers', icon: Smartphone, group: 'Account', blurb: 'Your phone and who else can text in', View: PhoneSection },
  { key: 'email', label: 'Email Addresses', icon: Mail, group: 'Account', blurb: 'The address you sign in with', View: EmailSection },
  { key: 'security', label: 'Security', icon: ShieldCheck, group: 'Account', blurb: 'Password and account deletion', View: SecuritySection },
  { key: 'appearance', label: 'Appearance', icon: Palette, group: 'App', blurb: 'Look, fonts, dates and time zone', View: AppearanceSection },
  { key: 'data', label: 'Data', icon: Database, group: 'App', blurb: 'Export your notes', View: DataSection },
  { key: 'integrations', label: 'Integrations', icon: Plug, group: 'App', blurb: 'Capture link and text-back replies', View: IntegrationsSection },
  { key: 'support', label: 'Support', icon: LifeBuoy, group: 'App', blurb: 'What you can text', View: SupportSection },
]

const WIDE = '(min-width: 1024px)'
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(WIDE)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}
const useWide = () => useSyncExternalStore(subscribe, () => window.matchMedia(WIDE).matches, () => false)

function SignOutButton({ card = false }: { card?: boolean }) {
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true)
        await supabase.auth.signOut()
        navigate('/', { replace: true })
      }}
      className={`danger-card text-danger w-full flex items-center justify-center gap-2 px-3 border border-red-500/30 bg-red-500/[0.06] text-red-400 text-sm font-bold hover:bg-red-500/10 disabled:opacity-60 transition-colors ${
        card ? 'rounded-2xl py-3.5' : 'rounded-xl py-2.5'
      }`}
    >
      <LogOut size={15} strokeWidth={2.4} />
      {busy ? 'Signing out…' : 'Sign Out'}
    </button>
  )
}

function SignedInAs({ email }: { email: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wider text-neutral-500">Signed in as</div>
      <div className="text-sm font-bold text-white truncate" title={email}>
        {email}
      </div>
    </div>
  )
}

export default function Settings() {
  const { section } = useParams()
  const { session } = useAuth()
  const { lookClass } = useProfile()
  const wide = useWide()
  const email = session?.user.email ?? ''

  const found = SECTIONS.find((s) => s.key === section)
  // Desktop always shows a section; phones show the menu at /account.
  const active = found ?? (wide ? SECTIONS[0] : null)

  useEffect(() => {
    const before = document.title
    document.title = `${active ? active.label : 'Account'} · ${APP_NAME}`
    return () => {
      document.title = before
    }
  }, [active])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [section])

  if (section && !found) return <Navigate to="/account" replace />

  const rootStyle = {
    fontFamily: 'var(--dashboard-font)',
    fontWeight: 'var(--dashboard-font-weight)',
    ...(lookClass === '' ? { colorScheme: 'dark' as const } : {}),
  }

  if (wide && active) {
    const View = active.View
    return (
      <div className={`account-root min-h-screen bg-black text-white ${lookClass}`} style={rootStyle}>
        <header className="sticky top-0 z-30 bg-black border-b border-neutral-800 px-5 py-4">
          <div className="max-w-screen-2xl mx-auto flex items-center justify-between gap-4">
            <Link to="/" className="font-display text-xl leading-6 text-white" aria-label={`${APP_NAME} notes`}>
              {APP_NAME}
            </Link>
            <Link
              to="/"
              className="flex items-center gap-1.5 h-8 px-3 rounded-full border border-neutral-700 text-neutral-400 hover:text-white hover:border-neutral-500 text-xs font-bold transition-colors"
            >
              <ArrowLeft size={14} strokeWidth={2.4} /> Back to notes
            </Link>
          </div>
        </header>

        <aside className="fixed left-8 top-[65px] bottom-6 w-56 flex flex-col pt-6">
          <div className="px-3 mb-5">
            <SignedInAs email={email} />
          </div>
          <nav aria-label="Account sections" className="flex-1 overflow-y-auto scrollbar-hide space-y-0.5">
            {(['Account', 'App'] as const).map((g) => (
              <div key={g} className="pb-3">
                <div className="px-3 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-600">{g}</div>
                {SECTIONS.filter((s) => s.group === g).map((s) => {
                  const on = s.key === active.key
                  const Icon = s.icon
                  return (
                    <Link
                      key={s.key}
                      to={`/account/${s.key}`}
                      aria-current={on ? 'page' : undefined}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-bold transition-colors ${
                        on ? 'bg-neutral-800 text-white' : 'text-neutral-400 hover:bg-neutral-900 hover:text-white'
                      }`}
                    >
                      <Icon size={16} strokeWidth={2.2} />
                      {s.label}
                    </Link>
                  )
                })}
              </div>
            ))}
          </nav>
          <SignOutButton />
        </aside>

        <main className="lg:ml-72 xl:mx-auto max-w-2xl px-5 py-8">
          <div key={active.key} className="account-enter">
            <h2 className="text-lg font-semibold text-white mb-5">{active.label}</h2>
            <View />
          </div>
        </main>
      </div>
    )
  }

  if (active) {
    const View = active.View
    return (
      <div className={`account-root min-h-screen bg-black text-white ${lookClass}`} style={rootStyle}>
        <header className="sticky top-0 z-30 bg-black border-b border-neutral-800 px-4 py-3">
          <div className="flex items-center gap-3">
            <Link
              to="/account"
              className="inline-flex items-center gap-0.5 bg-white text-black rounded-full pl-2 pr-3 py-1.5 text-sm font-bold active:scale-95 transition-transform"
            >
              <ChevronLeft size={16} strokeWidth={2.6} /> Back
            </Link>
            <h2 className="text-base font-bold text-white truncate">{active.label}</h2>
          </div>
        </header>
        <main key={active.key} className="account-enter px-4 py-6 max-w-2xl mx-auto">
          <View />
        </main>
      </div>
    )
  }

  return (
    <div className={`account-root min-h-screen bg-black text-white ${lookClass}`} style={rootStyle}>
      <header className="sticky top-0 z-30 bg-black border-b border-neutral-800 px-4 py-3">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-0.5 bg-white text-black rounded-full pl-2 pr-3 py-1.5 text-sm font-bold active:scale-95 transition-transform"
          >
            <ChevronLeft size={16} strokeWidth={2.6} /> Notes
          </Link>
          <h1 className="text-base font-bold text-white">Account</h1>
        </div>
      </header>

      <main className="account-enter px-4 py-6 max-w-2xl mx-auto space-y-7">
        <div className="rounded-2xl border border-neutral-800 bg-neutral-950 px-4 py-3.5">
          <SignedInAs email={email} />
        </div>

        {(['Account', 'App'] as const).map((g) => (
          <section key={g}>
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2 px-1">{g}</h3>
            <div className="set-group rounded-2xl border border-neutral-800 bg-neutral-950 overflow-hidden divide-y divide-neutral-800">
              {SECTIONS.filter((s) => s.group === g).map((s) => {
                const Icon = s.icon
                return (
                  <Link key={s.key} to={`/account/${s.key}`} className="flex items-center gap-3.5 px-4 py-3 hover:bg-neutral-900 active:bg-neutral-900 transition-colors">
                    <span className="w-9 h-9 shrink-0 rounded-xl bg-neutral-800 text-neutral-300 flex items-center justify-center">
                      <Icon size={16} strokeWidth={2.2} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold text-white">{s.label}</span>
                      <span className="block text-[11px] text-neutral-500 truncate">{s.blurb}</span>
                    </span>
                    <ChevronRight size={16} className="text-neutral-600 shrink-0" />
                  </Link>
                )
              })}
            </div>
          </section>
        ))}

        <SignOutButton card />
      </main>
    </div>
  )
}
