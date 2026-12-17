// Signed-out front page (ui-spec §6). Layout follows the spec; every word here is ours.
// No images: the dashboard previews are drawn with HTML and CSS (`/* landing */` in index.css).
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Bell,
  Check,
  Ellipsis,
  Globe,
  Image as ImageIcon,
  Link as LinkIcon,
  Mail,
  MessageCircle,
  MessageSquareText,
  Mic,
  Monitor,
  Pin,
  Plus,
  Search,
  ShieldCheck,
  User,
  X,
} from 'lucide-react'
import { APP_NAME, HEADLINE, SUBHEAD } from '../lib/brand'
import { tagClasses } from '../lib/tagColors'

// ---------------------------------------------------------------- page helpers

const FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Archivo+Black&family=IBM+Plex+Mono:wght@500;600&family=Inter+Tight:wght@500;600;800&display=swap'

function useLandingFonts() {
  useEffect(() => {
    if (document.getElementById('landing-fonts')) return
    for (const href of ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']) {
      const pre = document.createElement('link')
      pre.rel = 'preconnect'
      pre.href = href
      if (href.includes('gstatic')) pre.crossOrigin = ''
      document.head.appendChild(pre)
    }
    const link = document.createElement('link')
    link.id = 'landing-fonts'
    link.rel = 'stylesheet'
    link.href = FONT_HREF
    document.head.appendChild(link)
  }, [])
}

const RM = '(prefers-reduced-motion: reduce)'
const subscribeRM = (cb: () => void) => {
  const m = window.matchMedia(RM)
  m.addEventListener('change', cb)
  return () => m.removeEventListener('change', cb)
}
const useReducedMotion = () => useSyncExternalStore(subscribeRM, () => window.matchMedia(RM).matches, () => false)

/** True while the element is on screen (or, with `once`, after it first shows up). */
function useInView<T extends Element>(once = false, margin = '0px') {
  const ref = useRef<T>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!('IntersectionObserver' in window)) {
      setSeen(true)
      return
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true)
          if (once) io.disconnect()
        } else if (!once) setSeen(false)
      },
      { rootMargin: margin, threshold: 0.15 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [once, margin])
  return [ref, seen] as const
}

/** Fades a block up the first time it scrolls into view. */
function Reveal({ children, className = '', delay = 0 }: { children: ReactNode; className?: string; delay?: number }) {
  const [ref, seen] = useInView<HTMLDivElement>(true, '0px 0px -8% 0px')
  return (
    <div ref={ref} className={`lp-reveal ${seen ? 'is-in' : ''} ${className}`} style={{ '--d': `${delay}ms` } as CSSProperties}>
      {children}
    </div>
  )
}

function Section({ id, children, className = '' }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`border-t border-neutral-900 py-16 sm:py-28 scroll-mt-14 ${className}`}>
      <div className="max-w-7xl mx-auto px-5 sm:px-8">{children}</div>
    </section>
  )
}

const Eyebrow = ({ n, children }: { n: string; children: ReactNode }) => (
  <p className="mb-4 flex items-center gap-3 text-[11px] uppercase tracking-[0.22em] text-neutral-500">
    <span className="text-neutral-300">{n}</span>
    <span className="h-px w-8 bg-neutral-700" aria-hidden />
    {children}
  </p>
)

const H2 = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <h2 className={`font-display text-white text-[32px] sm:text-5xl leading-[1.05] text-balance ${className}`}>{children}</h2>
)

const Sub = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <p className={`mt-4 text-neutral-400 text-sm sm:text-base leading-relaxed max-w-xl ${className}`}>{children}</p>
)

function PrimaryCta({ children = 'Get started', className = '' }: { children?: ReactNode; className?: string }) {
  return (
    <Link
      to="/signup"
      className={`group inline-flex items-center gap-2 bg-white text-black font-bold text-lg px-10 py-4 rounded-2xl shadow-[0_0_44px_rgba(255,255,255,0.16)] hover:shadow-[0_0_60px_rgba(255,255,255,0.26)] active:scale-[0.98] transition-all ${className}`}
    >
      {children}
      <ArrowRight size={18} strokeWidth={2.6} className="transition-transform group-hover:translate-x-1" />
    </Link>
  )
}

const SecondaryCta = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="inline-flex items-center border border-neutral-700 text-white rounded-2xl px-6 py-3 hover:border-neutral-500 transition-colors">
    {children}
  </Link>
)

// ---------------------------------------------------------------- dashboard mock (hero + looks)

type MockTag = 'IDEAS' | 'WORK' | 'HOME' | 'HEALTH' | 'TRAVEL'
const MOCK_TAG_CLASS: Record<MockTag, string> = { IDEAS: 'c-amber', WORK: 'c-sky', HOME: 'c-green', HEALTH: 'c-rose', TRAVEL: 'c-lime' }

type MockCard =
  | { id: string; kind: 'note'; tag: MockTag; text: string; old?: string; pinned?: boolean }
  | { id: string; kind: 'list'; tag: MockTag; title: string; items: string[] }
  | { id: string; kind: 'reminder'; text: string; due: string }

const CARDS: MockCard[] = [
  { id: 'pin', kind: 'note', tag: 'HOME', pinned: true, old: 'Pinned', text: "Mom's birthday is March 14. She wants the blue scarf, not the green one." },
  { id: 'idea', kind: 'note', tag: 'IDEAS', text: 'Podcast idea: walk one street per episode and talk to whoever is outside.' },
  { id: 'list', kind: 'list', tag: 'HOME', title: 'To Do List', items: ['wood glue', '2 hinges', 'sandpaper', "painter's tape"] },
  { id: 'rem', kind: 'reminder', text: 'Call the dentist to move my cleaning', due: 'Tomorrow · 9:00 AM' },
  { id: 'work', kind: 'note', tag: 'WORK', text: 'Q3 deck: put pricing before the demo. Ask Dana for the numbers.' },
  { id: 'health', kind: 'note', tag: 'HEALTH', text: 'Ran 5k in 31:20. Knee felt fine. New shoes next month.' },
  { id: 'travel', kind: 'note', tag: 'TRAVEL', text: 'Lisbon: custard tarts by the tram 28 stop. Go before 10am.' },
  { id: 'old', kind: 'note', tag: 'IDEAS', old: 'Yesterday', text: 'Read later: the piece on city bike lanes Sam sent.' },
]

/** What gets texted, in order, and which card it becomes. */
const SCRIPT: { text: string; card: string; reply?: string }[] = [
  { text: 'podcast idea: walk one street per episode and talk to whoever is outside #ideas', card: 'idea' },
  { text: "#createlist #home\nwood glue\n2 hinges\nsandpaper\npainter's tape", card: 'list' },
  { text: 'remind me tomorrow at 9am to call the dentist to move my cleaning', card: 'rem', reply: "Got it. I'll text you tomorrow at 9:00 AM." },
  { text: 'Q3 deck: put pricing before the demo. ask Dana for the numbers #work', card: 'work' },
  { text: 'ran 5k in 31:20, knee felt fine #health', card: 'health' },
  { text: 'lisbon: custard tarts by the tram 28 stop, go before 10am #travel', card: 'travel' },
]

const SEND_AT = (i: number) => 2 * i + 1
const ARRIVE_AT = (i: number) => 2 * i + 2
const LAST = ARRIVE_AT(SCRIPT.length - 1)
const CHECK_AT = [LAST + 1, LAST + 3]
const FADE_AT = LAST + 8
const ALL = 1e9

const arriveTick = (id: string) => {
  const i = SCRIPT.findIndex((s) => s.card === id)
  return i === -1 ? 0 : ARRIVE_AT(i)
}

type Look = 'dark' | 'ink' | 'light'

function MockTagPill({ tag }: { tag: MockTag }) {
  return <span className={`lpm-tag ${MOCK_TAG_CLASS[tag]}`}>{tag}</span>
}

function MockCardView({ card, tick }: { card: MockCard; tick: number }) {
  const at = arriveTick(card.id)
  const shown = tick >= at
  const fresh = at > 0 && tick >= at && tick < at + 2
  const cls = `lpm-card ${shown ? '' : 'is-hidden'} ${fresh ? 'is-fresh' : ''}`
  const when = card.kind === 'note' && card.old ? card.old : 'Just now'

  if (card.kind === 'list') {
    const done = CHECK_AT.filter((t) => tick >= t).length
    return (
      <div className={cls}>
        <div className="lpm-meta">
          <span>{when}</span>
          <span className="lpm-progress" aria-hidden>
            <span style={{ width: `${(done / card.items.length) * 100}%` }} />
          </span>
        </div>
        <div className="lpm-title">{card.title}</div>
        <ul className="lpm-items">
          {card.items.map((it, i) => (
            <li key={it} className={i < done ? 'is-done' : ''}>
              <span className="lpm-box">{i < done && <Check size={9} strokeWidth={4} />}</span>
              <span>{it}</span>
            </li>
          ))}
        </ul>
        <div className="lpm-tags">
          <MockTagPill tag={card.tag} />
        </div>
      </div>
    )
  }

  if (card.kind === 'reminder')
    return (
      <div className={cls}>
        <div className="lpm-meta">
          <span>{when}</span>
        </div>
        <div className="lpm-text">{card.text}</div>
        <div className="lpm-rem">
          <Bell size={12} strokeWidth={2.6} />
          <span>{card.due}</span>
        </div>
      </div>
    )

  return (
    <div className={cls}>
      <div className="lpm-meta">
        <span className={card.pinned ? 'lpm-pin' : ''}>
          {card.pinned && <Pin size={11} strokeWidth={2.6} />}
          {when}
        </span>
      </div>
      <div className="lpm-text">{card.text}</div>
      <div className="lpm-tags">
        <MockTagPill tag={card.tag} />
      </div>
    </div>
  )
}

function DashMock({ look, tick = ALL, className = '' }: { look: Look; tick?: number; className?: string }) {
  return (
    <div className={`lpm t-${look} ${className}`}>
      <div className="lpm-chrome" aria-hidden>
        <span />
        <span />
        <span />
        <em>{APP_NAME}</em>
      </div>
      <div className="lpm-body">
        <div className="lpm-head">
          <span className="lpm-word">{APP_NAME}</span>
          <span className="lpm-head-r">
            <span className="lpm-iconbtn">
              <Ellipsis size={12} />
            </span>
            <span className="lpm-iconbtn is-round">
              <User size={11} />
            </span>
          </span>
        </div>
        <div className="lpm-searchrow">
          <span className="lpm-search">
            <Search size={12} />
            Search your {APP_NAME}
          </span>
          <span className="lpm-iconbtn is-sq">
            <Plus size={13} />
          </span>
        </div>
        <div className="lpm-chips">
          <span className="lpm-chip">
            <Plus size={9} strokeWidth={3} /> Add Tag
          </span>
          <span className="lpm-chip">
            <Bell size={9} strokeWidth={3} /> Reminders
          </span>
          <span className="lpm-chip">Lists</span>
          {(Object.keys(MOCK_TAG_CLASS) as MockTag[]).map((t) => (
            <span key={t} className="lpm-chip">
              #{t}
            </span>
          ))}
        </div>
        <div className="lpm-date">
          <i />
          <span>Today</span>
          <i />
        </div>
        <div className="lpm-grid">
          {CARDS.map((c) => (
            <MockCardView key={c.id} card={c} tick={tick} />
          ))}
        </div>
      </div>
    </div>
  )
}

function Phone({ tick }: { tick: number }) {
  const sent = SCRIPT.map((s, i) => ({ ...s, i })).filter((s) => tick >= SEND_AT(s.i))
  const typing = SCRIPT.findIndex((_, i) => tick === SEND_AT(i) - 1)
  const last = sent[sent.length - 1]
  return (
    <div className="lp-phone">
      <div className="lp-phone-screen">
        <div className="lp-phone-top">
          <span className="lp-phone-avatar">#</span>
          <span className="lp-phone-name">{APP_NAME}</span>
          <span className="lp-phone-sub">Text Message · Today</span>
        </div>
        <div className="lp-thread">
          {sent.map((s) => (
            <div key={s.i} className="contents">
              <div className="lp-bub">{s.text}</div>
              {s.reply && tick >= SEND_AT(s.i) + 1 && <div className="lp-bub is-in">{s.reply}</div>}
            </div>
          ))}
          {last && !last.reply && <div className="lp-delivered">Delivered</div>}
        </div>
        <div className="lp-compose">
          <span key={typing} className={typing >= 0 ? 'lp-typing' : 'lp-placeholder'}>
            {typing >= 0 ? SCRIPT[typing].text.split('\n')[0] : 'Text Message'}
          </span>
          <span className={`lp-send ${typing >= 0 ? 'is-ready' : ''}`}>
            <ArrowRight size={12} strokeWidth={3} className="-rotate-90" />
          </span>
        </div>
      </div>
    </div>
  )
}

function HeroDemo() {
  const reduced = useReducedMotion()
  const [ref, visible] = useInView<HTMLDivElement>(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (reduced || !visible) return
    // After the fade, one hidden beat (-1) clears the cards before the stage comes back.
    const t = setInterval(() => setTick((v) => (v >= FADE_AT ? -1 : v + 1)), 850)
    return () => clearInterval(t)
  }, [reduced, visible])

  const shown = reduced ? ALL : tick
  return (
    <div
      ref={ref}
      role="img"
      aria-label={`Preview: texts sent from a phone turn into tagged cards, a checklist and a reminder in the ${APP_NAME} dashboard.`}
      className="lp-demo relative mt-14 sm:mt-20 max-w-6xl mx-auto px-5 sm:px-8"
    >
      <div className="lp-demo-glow" aria-hidden />
      <div className={`lp-demo-stage relative grid lg:grid-cols-[272px_1fr] gap-5 lg:gap-8 items-stretch ${!reduced && (tick >= FADE_AT || tick < 0) ? 'is-fading' : ''}`}>
        <Phone tick={shown} />
        <DashMock look="dark" tick={shown} className="lp-hero-mock" />
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- hero

function Headline() {
  const [one, two] = useMemo(() => {
    const cut = HEADLINE.indexOf('. ')
    return cut === -1 ? [HEADLINE, ''] : [HEADLINE.slice(0, cut + 1), HEADLINE.slice(cut + 2)]
  }, [])
  const m = one.match(/^(.*?)(your notes)(.*)$/i)
  const bubble = m ? m[2] : one.split(' ').slice(-1)[0]
  const before = m ? m[1] : one.slice(0, one.length - bubble.length)
  const after = m ? m[3] : ''
  return (
    <h1 className="lp-hero-h1 font-display text-white max-w-5xl mx-auto">
      <span className="lp-ln" style={{ '--d': '60ms' } as CSSProperties}>
        {before}
        <span className="lp-tb">
          <span>{bubble}</span>
        </span>
        {after}
      </span>
      {two && (
        <span className="lp-ln text-neutral-400" style={{ '--d': '240ms' } as CSSProperties}>
          {two}
        </span>
      )}
    </h1>
  )
}

function Hero() {
  return (
    <section className="relative pt-14 sm:pt-16 pb-16 sm:pb-24 overflow-hidden">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 text-center">
        <p className="lp-kicker inline-flex items-center gap-2 rounded-full border border-neutral-800 px-3 py-1.5 text-[11px] uppercase tracking-[0.18em] text-neutral-400 mb-7">
          <span className="lp-pulse" aria-hidden />
          Free · self-hosted · any phone that texts
        </p>
        <Headline />
        <p className="lp-fade mt-5 text-base sm:text-xl text-neutral-400 max-w-lg mx-auto leading-relaxed">{SUBHEAD}</p>
        <div className="lp-fade mt-9 flex flex-col sm:flex-row items-center justify-center gap-3" style={{ '--d': '520ms' } as CSSProperties}>
          <PrimaryCta />
          <SecondaryCta to="/login">I have an account</SecondaryCta>
        </div>
      </div>
      <HeroDemo />
    </section>
  )
}

// ---------------------------------------------------------------- who it's for (marquee)

const ROLES: { role: string; color: string; note: string }[] = [
  { role: 'Parents', color: 'amber', note: 'Pediatrician: 5 ml twice a day for 10 days. Finish the bottle even if she feels better.' },
  { role: 'Contractors', color: 'orange', note: 'Kitchen job: cabinet gap is 34¼ in. Left wall is not square, shim the bottom.' },
  { role: 'Students', color: 'sky', note: 'Exam covers chapters 4 to 7. Office hours moved to Thursday at 3.' },
  { role: 'Runners', color: 'rose', note: 'Long run, 14 miles at 9:05 pace. New shoes rubbed the left heel.' },
  { role: 'Home cooks', color: 'green', note: 'Dal: soak the lentils overnight. Way more cumin than you think.' },
  { role: 'Gardeners', color: 'lime', note: 'Tomatoes went in May 3. Basil between the rows keeps the bugs off.' },
  { role: 'Founders', color: 'lavender', note: 'Customer call: they would pay for the export, not the charts.' },
  { role: 'Musicians', color: 'fuchsia', note: 'Chorus idea: drop to the IV chord on "home". Capo on 2.' },
  { role: 'Nurses', color: 'teal', note: 'Swap shifts with Ana on the 22nd. Bring the spare badge reel.' },
  { role: 'Travelers', color: 'lime2', note: 'Passport expires August 2027. Renew before the Japan trip.' },
  { role: 'Writers', color: 'peach', note: 'Chapter 3 opens at the bus stop, not in the kitchen.' },
  { role: 'Teachers', color: 'cyan', note: 'Period 2 loved the egg-drop project. Order more straws.' },
]

function RoleCard({ r }: { r: (typeof ROLES)[number] }) {
  return (
    <div className="shrink-0 w-[205px] sm:w-[270px] rounded-xl border border-neutral-800 bg-neutral-900 p-4">
      <span className={`inline-flex items-center text-[11px] px-2 py-0.5 rounded-full border font-bold ${tagClasses(r.color)}`}>#{r.role.toUpperCase()}</span>
      <p className="mt-3 text-[13px] sm:text-sm text-neutral-300 leading-relaxed">{r.note}</p>
    </div>
  )
}

function MarqueeRow({ items, reverse }: { items: typeof ROLES; reverse?: boolean }) {
  return (
    <div className="lp-marquee">
      <div className={`lp-track ${reverse ? 'is-rev' : ''}`}>
        {[...items, ...items].map((r, i) => (
          <div key={i} aria-hidden={i >= items.length || undefined}>
            <RoleCard r={r} />
          </div>
        ))}
      </div>
    </div>
  )
}

function WhoFor() {
  return (
    <section className="border-t border-neutral-900 py-16 sm:py-24 overflow-hidden">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 mb-10 sm:mb-14">
        <Reveal>
          <Eyebrow n="01">Who it's for</Eyebrow>
          <H2>Anyone who thinks of things at the wrong moment.</H2>
          <Sub>In the car, on a ladder, halfway through a run. Text it now, sort it out later, or never, because it sorts itself.</Sub>
        </Reveal>
      </div>
      <div className="space-y-3">
        <MarqueeRow items={ROLES.slice(0, 6)} />
        <MarqueeRow items={ROLES.slice(6)} reverse />
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- find anything (search demo)

const FIND_NOTES: { tag: string; color: string; text: string; list?: boolean }[] = [
  { tag: 'HEALTH', color: 'rose', text: 'Call the dentist to move the cleaning to next week' },
  { tag: 'HOME', color: 'green', text: "Hardware run: wood glue, 2 hinges, sandpaper, painter's tape", list: true },
  { tag: 'TRAVEL', color: 'lime2', text: 'Lisbon: custard tarts by the tram 28 stop. Go before 10am.' },
  { tag: 'WORK', color: 'sky', text: 'Q3 deck: put pricing before the demo. Ask Dana for the numbers.' },
  { tag: 'IDEAS', color: 'amber', text: 'Podcast idea: walk one street per episode and talk to whoever is outside' },
  { tag: 'HOME', color: 'green', text: 'Tape measure is in the blue bin on the garage shelf' },
  { tag: 'WORK', color: 'sky', text: 'Standup: ship the export button Friday, demo it Monday' },
  { tag: 'TRAVEL', color: 'lime2', text: 'Duct tape fixed the kayak seat. Pack the good roll next trip.' },
  { tag: 'HEALTH', color: 'rose', text: 'Dentist says floss the back left molar. Next visit in 6 months.' },
  { tag: 'IDEAS', color: 'amber', text: 'Book rec from Sam: the one about trees. Ask him for the title.' },
]

const SUGGESTIONS = ['tape', 'dentist', '#work', 'lisbon']

function highlight(text: string, q: string): ReactNode {
  if (!q) return text
  const out: ReactNode[] = []
  const lower = text.toLowerCase()
  let i = 0
  let k = 0
  while (i < text.length) {
    const hit = lower.indexOf(q, i)
    if (hit === -1) break
    if (hit > i) out.push(text.slice(i, hit))
    out.push(
      <mark key={k++} className="lp-hit">
        {text.slice(hit, hit + q.length)}
      </mark>,
    )
    i = hit + q.length
  }
  out.push(text.slice(i))
  return out
}

function FindDemo() {
  const [q, setQ] = useState('')
  const [touched, setTouched] = useState(false)
  const [ref, seen] = useInView<HTMLDivElement>(true)
  const reduced = useReducedMotion()

  // Type the first example once, unless the visitor gets there first.
  useEffect(() => {
    if (!seen || touched) return
    const word = SUGGESTIONS[0]
    if (reduced) {
      setQ(word)
      return
    }
    let n = 0
    const t = setInterval(() => {
      n += 1
      setQ(word.slice(0, n))
      if (n >= word.length) clearInterval(t)
    }, 160)
    return () => clearInterval(t)
  }, [seen, touched, reduced])

  const query = q.trim().toLowerCase()
  const isTag = query.startsWith('#')
  const results = FIND_NOTES.filter((n) => {
    if (!query) return true
    if (isTag) return n.tag.toLowerCase().startsWith(query.slice(1))
    return n.text.toLowerCase().includes(query) || n.tag.toLowerCase().includes(query)
  })

  return (
    <div ref={ref} className="rounded-2xl border border-neutral-800 bg-neutral-950 p-3 sm:p-5">
      <label className="relative block">
        <span className="sr-only">Search the example notes</span>
        <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-500" aria-hidden />
        <input
          value={q}
          onChange={(e) => {
            setTouched(true)
            setQ(e.target.value)
          }}
          onFocus={() => setTouched(true)}
          placeholder={`Search your ${APP_NAME}`}
          className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-neutral-800 bg-neutral-900 text-white placeholder-neutral-600 text-sm outline-none focus:border-neutral-600"
        />
        {q && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setTouched(true)
              setQ('')
            }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-neutral-500 hover:text-white"
          >
            <X size={14} />
          </button>
        )}
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-neutral-600">Try</span>
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => {
              setTouched(true)
              setQ(s)
            }}
            className={`text-xs px-2.5 py-1 rounded-full border font-bold transition-colors ${
              query === s ? 'border-neutral-600 text-white bg-neutral-800' : 'border-neutral-800 text-neutral-500 hover:text-neutral-300 hover:border-neutral-600'
            }`}
          >
            {s}
          </button>
        ))}
      </div>
      <p className="mt-4 mb-3 text-xs text-neutral-500" aria-live="polite">
        {query ? `${results.length} ${results.length === 1 ? 'result' : 'results'} for "${q.trim()}"` : `${FIND_NOTES.length} notes`}
      </p>
      <div className="grid sm:grid-cols-2 gap-2.5 min-h-[18rem] content-start">
        {results.map((n) => (
          <div key={n.text} className="lp-result rounded-xl border border-neutral-800 bg-neutral-900 p-3">
            <div className="flex items-center gap-2 mb-1.5">
              <span
                className={`inline-flex items-center text-[10px] px-1.5 py-px rounded border font-bold ${tagClasses(n.color)} ${
                  isTag && query.length > 1 ? 'lp-tag-hit' : ''
                }`}
              >
                #{n.tag}
              </span>
              {n.list && <span className="text-[10px] text-neutral-500 uppercase tracking-wider">List</span>}
            </div>
            <p className="text-[13px] text-neutral-200 leading-relaxed">{isTag ? n.text : highlight(n.text, query)}</p>
          </div>
        ))}
        {results.length === 0 && (
          <p className="sm:col-span-2 text-sm text-neutral-500 py-10 text-center">Nothing matches "{q.trim()}". Try one of the words above.</p>
        )}
      </div>
    </div>
  )
}

function Find() {
  return (
    <Section id="find">
      <div className="grid lg:grid-cols-[4fr_7fr] gap-10 lg:gap-16 items-start">
        <Reveal className="lg:sticky lg:top-24">
          <Eyebrow n="02">Search</Eyebrow>
          <H2>Find anything in a second.</H2>
          <Sub>Every word you've texted is searchable, including the items inside lists. Start with # to jump straight to a tag.</Sub>
          <ul className="mt-8 space-y-3 text-sm text-neutral-300">
            {['Results update as you type', 'Matches show up highlighted', '#tag filters to one topic'].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="w-5 h-5 rounded-full border border-neutral-700 flex items-center justify-center text-neutral-400">
                  <Check size={11} strokeWidth={3} />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal delay={120}>
          <FindDemo />
        </Reveal>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- ways to capture

const CAPTURE: { icon: typeof Mail; title: string; line: string; example?: string; ready: boolean }[] = [
  {
    icon: MessageSquareText,
    title: 'Text message',
    line: `Text your ${APP_NAME} number from any phone. It runs on your own Twilio number.`,
    example: 'oil change at 45k #car',
    ready: true,
  },
  {
    icon: LinkIcon,
    title: 'Capture link',
    line: 'A private web address that turns whatever you send it into a note. Use it from iPhone Shortcuts, a bookmark or curl.',
    example: 'POST …/capture?token=…',
    ready: true,
  },
  {
    icon: Monitor,
    title: 'The dashboard',
    line: 'Type or paste a note straight into your feed from any browser.',
    example: '+ Add note',
    ready: true,
  },
  { icon: MessageCircle, title: 'WhatsApp', line: 'Send notes from a WhatsApp chat, for numbers outside the US and Canada.', ready: false },
  { icon: Mail, title: 'Email forward', line: 'Forward an email to your own inbox address and it becomes a note.', ready: false },
  { icon: Mic, title: 'Voice memo', line: 'Leave a voice memo and get the words back as a note.', ready: false },
  { icon: ImageIcon, title: 'Photo', line: 'Text a photo of a receipt or a whiteboard and keep it next to your notes.', ready: false },
  { icon: Globe, title: 'Browser button', line: 'Save the page you are on in one click. Until then, the capture link works as a bookmarklet.', ready: false },
]

function Capture() {
  return (
    <Section id="capture">
      <Reveal>
        <Eyebrow n="03">Capture</Eyebrow>
        <H2>Ways to get notes in.</H2>
        <Sub>Texting is the main one. Three ways work today. The rest are planned, and marked that way.</Sub>
      </Reveal>
      <div className="mt-10 sm:mt-14 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {CAPTURE.map((c, i) => {
          const Icon = c.icon
          return (
            <Reveal key={c.title} delay={(i % 4) * 70}>
              <div
                className={`h-full rounded-2xl p-5 flex flex-col ${
                  c.ready ? 'border border-neutral-700 bg-neutral-900' : 'border border-dashed border-neutral-800 bg-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-3 mb-5">
                  <span
                    className={`w-10 h-10 rounded-xl flex items-center justify-center ${c.ready ? 'bg-white text-black' : 'bg-neutral-900 text-neutral-500'}`}
                  >
                    <Icon size={18} strokeWidth={2.2} />
                  </span>
                  {c.ready ? (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 px-2 py-1 rounded-full">Works today</span>
                  ) : (
                    <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 border border-neutral-800 px-2 py-1 rounded-full">
                      On the roadmap
                    </span>
                  )}
                </div>
                <h3 className={`text-base font-bold ${c.ready ? 'text-white' : 'text-neutral-300'}`}>{c.title}</h3>
                <p className={`mt-2 text-sm leading-relaxed ${c.ready ? 'text-neutral-400' : 'text-neutral-500'}`}>{c.line}</p>
                {c.example && (
                  <code className="mt-auto pt-5 block">
                    <span className="block rounded-lg bg-black border border-neutral-800 px-3 py-2 text-xs text-neutral-300 truncate">{c.example}</span>
                  </code>
                )}
              </div>
            </Reveal>
          )
        })}
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- looks (style switcher)

const LOOKS: { key: Look; label: string; line: string; swatch: string }[] = [
  { key: 'dark', label: 'Dark', line: 'Black and bold. Easy on the eyes at night.', swatch: '#000' },
  { key: 'ink', label: 'Ink', line: 'Paper, ink and hard edges. One accent color, or keep every tag’s own.', swatch: '#eae8e3' },
  { key: 'light', label: 'Light', line: 'Clean white for daylight and bright rooms.', swatch: '#fff' },
]

function Looks() {
  const [look, setLook] = useState<Look>('ink')
  const current = LOOKS.find((l) => l.key === look)!
  return (
    <Section id="looks">
      <div className="grid lg:grid-cols-[4fr_7fr] gap-10 lg:gap-16 items-center">
        <Reveal>
          <Eyebrow n="04">Looks</Eyebrow>
          <H2>Three looks. Same notes.</H2>
          <Sub>Pick the one you like in Settings. Switch whenever you want; nothing moves.</Sub>
          <div role="radiogroup" aria-label="Preview a look" className="mt-8 flex flex-col gap-2 max-w-sm">
            {LOOKS.map((l) => {
              const on = l.key === look
              return (
                <button
                  key={l.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setLook(l.key)}
                  className={`group flex items-center gap-4 text-left rounded-2xl border px-4 py-3.5 transition-colors ${
                    on ? 'border-white bg-neutral-900' : 'border-neutral-800 hover:border-neutral-600'
                  }`}
                >
                  <span
                    aria-hidden
                    className={`w-7 h-7 shrink-0 rounded-full transition-transform ${on ? 'scale-110' : 'group-hover:scale-105'}`}
                    style={{ background: l.swatch, boxShadow: l.key === 'ink' ? 'inset 0 0 0 2px #111, 0 0 0 1px #3a3a3a' : 'inset 0 0 0 1px #3a3a3a' }}
                  />
                  <span className="min-w-0">
                    <span className={`block text-sm font-bold ${on ? 'text-white' : 'text-neutral-300'}`}>{l.label}</span>
                    <span className="block text-xs text-neutral-500 leading-relaxed">{l.line}</span>
                  </span>
                  <span aria-hidden className={`ml-auto w-2 h-2 rounded-full shrink-0 ${on ? 'bg-white' : 'bg-neutral-800'}`} />
                </button>
              )
            })}
          </div>
        </Reveal>
        <Reveal delay={120}>
          <div className="relative" aria-label={`${current.label} look preview`} role="img">
            <DashMock key={look} look={look} className="lp-look-swap" />
          </div>
        </Reveal>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- how it works

const STEPS = [
  { n: '1', title: 'Make an account', line: 'Sign up on your own server and add your phone number. A 6-digit code confirms it.' },
  { n: '2', title: 'Text the number', line: 'Send a thought, a link or a list. Add #tags, or start with "remind me".' },
  { n: '3', title: 'Open your feed', line: 'It is already sorted by tag and time. Search finds anything in a second.' },
]

function How() {
  return (
    <Section id="how">
      <Reveal>
        <Eyebrow n="05">Setup</Eyebrow>
        <H2>How it works</H2>
      </Reveal>
      <ol className="lp-flow relative mt-12 sm:mt-16 grid md:grid-cols-3 gap-4 md:gap-8">
        {STEPS.map((s, i) => (
          <li key={s.n}>
            <Reveal delay={i * 110}>
              <div className="relative">
                <span className="lp-step-n relative z-10 font-display text-white text-6xl sm:text-7xl leading-none inline-block bg-black pr-4">{s.n}</span>
                <h3 className="mt-6 text-lg font-bold text-white">{s.title}</h3>
                <p className="mt-2 text-sm text-neutral-400 leading-relaxed max-w-xs">{s.line}</p>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </Section>
  )
}

// ---------------------------------------------------------------- privacy

const PRIVACY = [
  'No ads, no trackers, no analytics scripts.',
  'Each account is walled off by the database itself, not just by the app.',
  'Photos and files sit in private storage and open through short-lived links.',
  'Export everything to CSV, Markdown, plain text or JSON whenever you like.',
  'Delete your account and every note, tag and reminder goes with it.',
]

function Privacy() {
  return (
    <Section id="privacy">
      <Reveal>
        <div className="rounded-3xl border border-neutral-800 bg-neutral-950 p-6 sm:p-12 grid lg:grid-cols-[5fr_6fr] gap-10 lg:gap-16">
          <div>
            <span className="w-12 h-12 rounded-2xl bg-white text-black flex items-center justify-center mb-6">
              <ShieldCheck size={22} strokeWidth={2.2} />
            </span>
            <H2 className="sm:text-[44px]">It runs on your own server. Your notes never leave it.</H2>
            <p className="mt-5 text-sm text-neutral-500 leading-relaxed max-w-md">
              One honest exception: a text passes through your phone carrier and your texting provider on its way in, like any text does.
            </p>
          </div>
          <ul className="divide-y divide-neutral-800 border-y border-neutral-800 self-start">
            {PRIVACY.map((p) => (
              <li key={p} className="flex gap-4 py-4 text-sm sm:text-[15px] text-neutral-300 leading-relaxed">
                <Check size={16} strokeWidth={3} className="shrink-0 mt-1 text-emerald-400" />
                {p}
              </li>
            ))}
          </ul>
        </div>
      </Reveal>
    </Section>
  )
}

// ---------------------------------------------------------------- FAQ

const FAQS: { q: string; a: string }[] = [
  {
    q: 'Is it free?',
    a: `Yes. ${APP_NAME} is open and self-hosted: you run your own copy. You pay only for your own hosting and whatever your texting provider charges per message. There are no plans, no ads and no upsells.`,
  },
  {
    q: 'Do I need to install an app?',
    a: "No. You text from your phone's regular messages app and read your notes in any web browser, on your phone or your computer.",
  },
  {
    q: 'How do tags work?',
    a: 'Put a #word anywhere in a text, like "new tires #car". The tag is made the first time you use it. You can also give a tag trigger words, so a note that mentions "tires" lands under #CAR without the #.',
  },
  {
    q: 'Can it make lists and reminders?',
    a: 'Yes. Text "#createlist #groceries" with one item per line to start a list, then "#groceries eggs" to add to it. Start a text with "remind me" and you get a text back at that time. Add "every Monday" to repeat it.',
  },
  {
    q: 'Do I have to set up Twilio first?',
    a: 'No. You can try everything with the dashboard, your personal capture link and the test phone page that comes with the project. Connect a real number when you are ready.',
  },
  {
    q: 'Who can see my notes?',
    a: 'You, and whoever runs the server. If that is you, then only you. Each account is kept apart by the database, and no note is shared unless you share a tag on purpose.',
  },
  {
    q: 'Can I get my notes out?',
    a: 'Any time. Export to CSV, Markdown, plain text or JSON from Settings, filtered by date, tag or keyword. The file is made in your browser.',
  },
]

function Faq() {
  const [open, setOpen] = useState<number | null>(0)
  return (
    <Section id="faq">
      <div className="grid lg:grid-cols-[1fr_2fr] gap-10 lg:gap-16 items-start">
        <Reveal className="lg:sticky lg:top-24">
          <Eyebrow n="06">Questions</Eyebrow>
          <H2>Good questions.</H2>
          <Sub>Short answers. If yours isn't here, the README in the project folder covers setup.</Sub>
        </Reveal>
        <div className="border-t border-neutral-800">
          {FAQS.map((f, i) => {
            const isOpen = open === i
            return (
              <div key={f.q} className="border-b border-neutral-800">
                <h3>
                  <button
                    type="button"
                    id={`faq-q-${i}`}
                    aria-expanded={isOpen}
                    aria-controls={`faq-a-${i}`}
                    onClick={() => setOpen(isOpen ? null : i)}
                    className="w-full flex items-center justify-between gap-6 py-5 sm:py-6 text-left text-base sm:text-lg text-white hover:text-neutral-300 transition-colors"
                  >
                    {f.q}
                    <Plus size={20} strokeWidth={2.4} className={`shrink-0 text-neutral-400 transition-transform duration-300 ${isOpen ? 'rotate-45' : ''}`} />
                  </button>
                </h3>
                <div id={`faq-a-${i}`} role="region" aria-labelledby={`faq-q-${i}`} className={`lp-acc ${isOpen ? 'is-open' : ''}`} inert={!isOpen}>
                  <div>
                    <p className="pb-6 pr-10 text-sm text-neutral-400 leading-relaxed max-w-2xl">{f.a}</p>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------- final CTA

const DRIFT = [
  ['milk, eggs, coffee #groceries', 'call the bank before 5', 'idea: name the boat "Second Thought"', 'remind me friday to water the plants', 'pick up the dry cleaning'],
  ['#createlist #packing', 'the song from the café: ask the barista', 'parking spot B12 level 3', 'remind me every Monday to take the bins out', 'gift idea for Jo: a good pan'],
  ['book the vet for the 9th', 'fix the squeaky hinge #home', 'quote: "done is a feature"', 'renew the car tags in March', '#ideas a map of every bench in town'],
]

function FinalCta() {
  return (
    <section className="relative border-t border-neutral-900 py-24 sm:py-36 overflow-hidden">
      <div className="lp-drift absolute inset-0 flex flex-col justify-center gap-4 opacity-40" aria-hidden>
        {DRIFT.map((row, r) => (
          <div key={r} className="lp-marquee">
            <div className={`lp-track lp-track-slow ${r % 2 ? 'is-rev' : ''}`}>
              {[...row, ...row, ...row, ...row].map((t, i) => (
                <span key={i} className={`lp-drift-bub ${(i + r) % 3 === 0 ? 'is-grey' : ''}`}>
                  {t}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="lp-cta-veil absolute inset-0" aria-hidden />
      <div className="relative max-w-3xl mx-auto px-5 text-center">
        <Reveal>
          <h2 className="font-display text-white text-[36px] sm:text-6xl leading-[1.02] text-balance">Your next good idea is one text away.</h2>
          <p className="mt-5 text-neutral-400 text-sm sm:text-base">Set it up once. Then just text.</p>
          <div className="mt-9">
            <PrimaryCta />
          </div>
        </Reveal>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- header and footer

function Header() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])
  return (
    <header className={`sticky top-0 z-40 bg-black/80 backdrop-blur-md border-b transition-colors ${scrolled ? 'border-neutral-900' : 'border-transparent'}`}>
      <div className="h-14 max-w-7xl mx-auto px-5 sm:px-8 flex items-center justify-between gap-4">
        <Link to="/" className="font-display text-xl text-white" aria-label={`${APP_NAME} home`}>
          {APP_NAME}
        </Link>
        <nav className="flex items-center gap-1 sm:gap-2">
          <a href="#how" className="hidden md:inline-block px-3 py-2 text-sm text-neutral-400 hover:text-white transition-colors">
            How it works
          </a>
          <a href="#faq" className="hidden md:inline-block px-3 py-2 text-sm text-neutral-400 hover:text-white transition-colors">
            FAQ
          </a>
          <Link to="/login" className="px-3 py-2 text-sm text-neutral-300 hover:text-white transition-colors">
            Sign in
          </Link>
          <Link to="/signup" className="bg-white text-black text-sm font-bold px-4 py-2 rounded-xl hover:bg-neutral-200 active:scale-[0.97] transition-all">
            Get started
          </Link>
        </nav>
      </div>
    </header>
  )
}

function Footer() {
  const year = new Date().getFullYear()
  const cols: { title: string; links: { label: string; to: string; hash?: boolean }[] }[] = [
    {
      title: 'Product',
      links: [
        { label: 'How it works', to: '#how', hash: true },
        { label: 'Search', to: '#find', hash: true },
        { label: 'Ways to capture', to: '#capture', hash: true },
        { label: 'Looks', to: '#looks', hash: true },
      ],
    },
    {
      title: 'Help',
      links: [
        { label: 'Questions', to: '#faq', hash: true },
        { label: 'Privacy', to: '#privacy', hash: true },
        { label: 'Sign in', to: '/login' },
        { label: 'Create an account', to: '/signup' },
        { label: 'Reset password', to: '/reset' },
      ],
    },
  ]
  return (
    <footer className="border-t border-neutral-900 pt-16 sm:pt-24">
      <div className="max-w-7xl mx-auto px-5 sm:px-8">
        <p className="font-display text-white text-[40px] sm:text-7xl leading-none text-balance max-w-4xl">
          Text it.
          <br />
          <span className="text-neutral-600">Find it later.</span>
        </p>
        <div className="mt-14 sm:mt-20 grid grid-cols-2 sm:grid-cols-4 gap-8">
          {cols.map((c) => (
            <nav key={c.title} aria-label={c.title}>
              <h3 className="text-[11px] uppercase tracking-[0.2em] text-neutral-500 mb-4">{c.title}</h3>
              <ul className="space-y-2.5">
                {c.links.map((l) => (
                  <li key={l.label}>
                    {l.hash ? (
                      <a href={l.to} className="text-sm text-neutral-300 hover:text-white transition-colors">
                        {l.label}
                      </a>
                    ) : (
                      <Link to={l.to} className="text-sm text-neutral-300 hover:text-white transition-colors">
                        {l.label}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-16 pt-6 border-t border-neutral-900 flex flex-wrap items-center justify-between gap-3 text-xs text-neutral-600">
          <span>
            © {year} {APP_NAME}
          </span>
          <span>Free and self-hosted. Your server, your notes.</span>
        </div>
        <div className="h-20" />
      </div>
    </footer>
  )
}

// ---------------------------------------------------------------- page

export default function Landing() {
  useLandingFonts()

  // A signed-in look from a previous visit can leave classes on <html>. The front page is always dark.
  useEffect(() => {
    document.documentElement.classList.remove('ink-root', 'ink-dark', 'ink-boot', 'light-root', 'ink-tags-multi')
  }, [])

  return (
    <div className="landing min-h-screen bg-black font-mono text-white antialiased">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:bg-white focus:text-black focus:px-3 focus:py-2 focus:rounded-lg">
        Skip to content
      </a>
      <Header />
      <main id="main">
        <Hero />
        <WhoFor />
        <Find />
        <Capture />
        <Looks />
        <How />
        <Privacy />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </div>
  )
}
