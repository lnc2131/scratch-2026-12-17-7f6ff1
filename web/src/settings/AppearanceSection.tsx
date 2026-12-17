// Account › Appearance: every look and display setting (ui-spec §5.4). One save per change.
import { useEffect, useMemo, useState } from 'react'
import {
  Bell,
  CalendarDays,
  Clock,
  Contrast,
  Globe,
  Hand,
  Hash,
  Link,
  ListChecks,
  Minus,
  Palette,
  Plus,
  Sun,
  SwatchBook,
  Tags,
  Type,
  ALargeSmall,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { FONT_STACKS, useProfile } from '../lib/profile'
import { supabase } from '../lib/supabase'
import { INK_ACCENTS } from '../lib/tagColors'
import { dayText } from '../lib/format'
import type { Profile } from '../lib/types'
import { ExpandRow, Group, Notice, Option, Options, PrimaryBtn, SectionSkeleton, StaticRow, Toggle, inputClass } from './ui'
import { browserZone, cityOf, clockIn, guessZone, zoneLabel } from './timezone'

const SCALES = [
  { v: 90, label: 'Small' },
  { v: 100, label: 'Default' },
  { v: 115, label: 'Large' },
  { v: 130, label: 'Larger' },
  { v: 150, label: 'Huge' },
  { v: 175, label: 'Biggest' },
]

const FONTS: { key: Profile['dashboard_font']; label: string }[] = [
  { key: 'courier', label: 'Courier' },
  { key: 'modern', label: 'Modern' },
  { key: 'classic', label: 'Classic' },
]

/** Stored as a percent (90–175); tolerate a fraction (0.9–1.75) too. */
function scaleIndex(raw: number | null | undefined) {
  const v = !raw ? 100 : raw < 5 ? Math.round(raw * 100) : raw
  let best = 1
  SCALES.forEach((s, i) => {
    if (Math.abs(s.v - v) < Math.abs(SCALES[best].v - v)) best = i
  })
  return best
}

export default function AppearanceSection() {
  const { profile, update, timePrefs } = useProfile()
  const { session } = useAuth()
  const meta = session?.user.user_metadata ?? {}
  const [hidePreviews, setHidePreviews] = useState<boolean>(!!meta.hide_link_previews)
  const [holdCard, setHoldCard] = useState<'select' | 'crossoff'>(meta.hold_card === 'crossoff' ? 'crossoff' : 'select')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!error) return
    const t = setTimeout(() => setError(''), 6000)
    return () => clearTimeout(t)
  }, [error])

  if (!profile) return <SectionSkeleton />

  const save = async (patch: Partial<Profile>) => {
    const e = await update(patch)
    if (e) setError(`Couldn't save that change: ${e}`)
  }
  const saveMeta = async (data: Record<string, unknown>, revert: () => void) => {
    const { error: e } = await supabase.auth.updateUser({ data })
    if (e) {
      revert()
      setError(`Couldn't save that change: ${e.message}`)
    }
  }

  const ink = profile.ui_theme === 'ink'
  const accent = profile.ink_tag_style ?? '#111111'
  const accentLabel = accent === 'multi' ? 'Tag colors' : (INK_ACCENTS.find((a) => a.hex.toLowerCase() === accent.toLowerCase())?.label ?? 'Custom')
  const font = FONTS.find((f) => f.key === profile.dashboard_font) ?? FONTS[0]
  const si = scaleIndex(profile.note_text_scale)
  const scale = SCALES[si]
  const now = new Date()

  return (
    <div>
      {error && (
        <div className="mb-5">
          <Notice tone="error">{error}</Notice>
        </div>
      )}

      <Group title="Theme">
        <ExpandRow icon={Palette} title="Look" value={ink ? 'Ink' : 'Default'} defaultOpen>
          <Options label="Look">
            <Option
              selected={!ink}
              onSelect={() => ink && save({ ui_theme: 'default', theme: profile.theme })}
              label="Default"
              sample="Dark or light, rounded"
            >
              <LookTile kind="default" />
            </Option>
            <Option selected={ink} onSelect={() => !ink && save({ ui_theme: 'ink', theme: profile.theme })} label="Ink" sample="Paper, ink and hard edges">
              <LookTile kind="ink" />
            </Option>
          </Options>
        </ExpandRow>

        {ink && (
          <ExpandRow icon={Contrast} title="Ink mode" value={profile.ink_shade === 'dark' ? 'Dark' : 'Light'}>
            <Options label="Ink mode">
              <Option selected={profile.ink_shade !== 'dark'} onSelect={() => save({ ink_shade: 'light' })} label="Light Mode" sample="Black ink on paper" />
              <Option selected={profile.ink_shade === 'dark'} onSelect={() => save({ ink_shade: 'dark' })} label="Dark Mode" sample="Light ink on black" />
            </Options>
          </ExpandRow>
        )}

        {ink && (
          <ExpandRow icon={SwatchBook} title="Tag color" value={accentLabel}>
            <p className="text-xs text-neutral-500 mb-3">In Ink, tags and highlights use one color. Or keep each tag's own color.</p>
            <Options cols={4} label="Ink tag color">
              {INK_ACCENTS.map((a) => (
                <Option
                  key={a.hex}
                  selected={accent.toLowerCase() === a.hex.toLowerCase()}
                  onSelect={() => save({ ink_tag_style: a.hex })}
                  className="px-2! py-2! text-left"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-4 h-4 shrink-0 rounded-full ring-1 ring-black/20" style={{ background: a.hex }} />
                    <span className="text-[11px] font-bold truncate">{a.label}</span>
                  </span>
                </Option>
              ))}
              <Option selected={accent === 'multi'} onSelect={() => save({ ink_tag_style: 'multi' })} className="col-span-3 px-2! py-2! text-left">
                <span className="flex items-center gap-2">
                  <span className="flex gap-0.5 shrink-0" aria-hidden>
                    {['#0ea5e9', '#f59e0b', '#22c55e', '#f43f5e'].map((c) => (
                      <span key={c} className="w-1.5 h-4 rounded-sm" style={{ background: c }} />
                    ))}
                  </span>
                  <span className="text-[11px] font-bold">Each tag's own color</span>
                </span>
              </Option>
            </Options>
          </ExpandRow>
        )}
      </Group>

      <Group title="Display" note={ink ? 'Ink uses its own typeface. Switch the look to Default to pick a font or light mode.' : undefined}>
        {!ink && (
          <StaticRow
            icon={Sun}
            title="Light mode"
            sub="White background with dark text."
            right={<Toggle on={profile.theme === 'light'} onChange={(on) => save({ theme: on ? 'light' : 'dark' })} label="Light mode" />}
          />
        )}
        <ExpandRow icon={Type} title="Dashboard font" value={ink ? 'Ink' : font.label}>
          <Options cols={3} label="Dashboard font">
            {FONTS.map((f) => {
              const stack = FONT_STACKS[f.key]
              return (
                <Option key={f.key} selected={!ink && font.key === f.key} disabled={ink} onSelect={() => save({ dashboard_font: f.key })} className="py-3!">
                  <span className="block text-lg leading-tight text-white" style={{ fontFamily: stack.family, fontWeight: stack.weight }}>
                    Aa Bb 123
                  </span>
                  <span className="opt-sample block mt-1 text-[10px] font-bold uppercase tracking-wider text-neutral-500">{f.label}</span>
                </Option>
              )
            })}
          </Options>
          {ink && <p className="text-xs text-neutral-500 mt-3">Font choice is off while Ink is on.</p>}
        </ExpandRow>
      </Group>

      <Group title="Text">
        <ExpandRow icon={ALargeSmall} title="Text size" value={`${scale.label} · ${scale.v}%`}>
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Smaller text"
              disabled={si === 0}
              onClick={() => save({ note_text_scale: SCALES[si - 1].v })}
              className="w-11 h-11 shrink-0 rounded-xl border border-neutral-800 bg-neutral-900 text-white flex items-center justify-center hover:border-neutral-600 active:scale-95 disabled:opacity-40 transition-all"
            >
              <Minus size={16} strokeWidth={2.6} />
            </button>
            <div className="flex-1 text-center" aria-live="polite">
              <div className="text-sm font-bold text-white">{scale.label}</div>
              <div className="text-[11px] text-neutral-500">{scale.v}%</div>
            </div>
            <button
              type="button"
              aria-label="Bigger text"
              disabled={si === SCALES.length - 1}
              onClick={() => save({ note_text_scale: SCALES[si + 1].v })}
              className="w-11 h-11 shrink-0 rounded-xl border border-neutral-800 bg-neutral-900 text-white flex items-center justify-center hover:border-neutral-600 active:scale-95 disabled:opacity-40 transition-all"
            >
              <Plus size={16} strokeWidth={2.6} />
            </button>
          </div>
          <div className="mt-3 rounded-xl border border-neutral-800 bg-neutral-900 p-3.5">
            <div className="text-[10px] uppercase tracking-wider text-neutral-500 mb-1.5">Preview</div>
            <p
              className="text-white transition-[font-size] duration-200"
              style={{ fontSize: `calc(0.875rem * ${scale.v / 100})`, lineHeight: 1.625, fontFamily: ink ? undefined : 'var(--dashboard-font)' }}
            >
              Pick up the dry cleaning before 6 and ask about the blue jacket. <span className="text-amber-400">#errands</span>
            </p>
          </div>
          {scale.v !== 100 && (
            <button type="button" onClick={() => save({ note_text_scale: 100 })} className="mt-2.5 text-xs font-bold text-neutral-500 hover:text-white">
              Reset to default
            </button>
          )}
        </ExpandRow>
      </Group>

      <Group title="Tags">
        <ExpandRow
          icon={Tags}
          title="Tag order"
          value={profile.tag_order === 'alphabetical' ? 'A–Z' : profile.tag_order === 'custom' ? 'Custom' : 'Oldest first'}
        >
          <Options label="Tag order">
            <Option selected={profile.tag_order === 'created'} onSelect={() => save({ tag_order: 'created' })} label="Oldest first" sample="In the order you made them" />
            <Option selected={profile.tag_order === 'alphabetical'} onSelect={() => save({ tag_order: 'alphabetical' })} label="A–Z" sample="By name" />
          </Options>
          {profile.tag_order === 'custom' && <p className="text-xs text-neutral-500 mt-3">You're using your own drag-and-drop order. Pick one above to switch.</p>}
        </ExpandRow>
        <ExpandRow icon={Hash} title="Tag text in notes" value={profile.strip_tag_text ? 'Hidden' : 'Shown'}>
          <Options label="Tag text in notes">
            <Option selected={!profile.strip_tag_text} onSelect={() => save({ strip_tag_text: false })} label="Shown" sample="#groceries buy milk" />
            <Option selected={profile.strip_tag_text} onSelect={() => save({ strip_tag_text: true })} label="Hidden" sample="buy milk" />
          </Options>
          <p className="text-xs text-neutral-500 mt-3">Only changes how cards look. The note itself keeps the #tag.</p>
        </ExpandRow>
      </Group>

      <Group title="Cards">
        <ExpandRow icon={Hand} title="Hold a card to" value={holdCard === 'crossoff' ? 'Cross off' : 'Select'}>
          <Options label="Hold a card to">
            {(['select', 'crossoff'] as const).map((v) => (
              <Option
                key={v}
                selected={holdCard === v}
                onSelect={() => {
                  if (holdCard === v) return
                  const before = holdCard
                  setHoldCard(v)
                  saveMeta({ hold_card: v }, () => setHoldCard(before))
                }}
                label={v === 'select' ? 'Select' : 'Cross off'}
                sample={v === 'select' ? 'Pick several cards' : 'Mark it done'}
              />
            ))}
          </Options>
          <p className="text-xs text-neutral-500 mt-3">What a long press on a card does on a touch screen.</p>
        </ExpandRow>
      </Group>

      <Group title="Dates & time">
        <ExpandRow icon={Clock} title="Clock" value={profile.time_format === '24h' ? '24-hour' : '12-hour'}>
          <Options label="Clock">
            <Option selected={profile.time_format !== '24h'} onSelect={() => save({ time_format: '12h' })} label="12-hour" sample={clockIn(timePrefs.timezone, '12h', now)} />
            <Option selected={profile.time_format === '24h'} onSelect={() => save({ time_format: '24h' })} label="24-hour" sample={clockIn(timePrefs.timezone, '24h', now)} />
          </Options>
        </ExpandRow>
        <ExpandRow icon={CalendarDays} title="Day of week" value={profile.show_weekday ? 'Shown' : 'Hidden'}>
          <Options label="Day of week">
            <Option
              selected={!profile.show_weekday}
              onSelect={() => save({ show_weekday: false })}
              label="Hidden"
              sample={dayText(now, { ...timePrefs, show_weekday: false }, now)}
            />
            <Option
              selected={profile.show_weekday}
              onSelect={() => save({ show_weekday: true })}
              label="Shown"
              sample={dayText(now, { ...timePrefs, show_weekday: true }, now)}
            />
          </Options>
        </ExpandRow>
      </Group>

      <Group title="Links">
        <ExpandRow icon={Link} title="Link previews" value={hidePreviews ? 'Hidden' : 'Shown'}>
          <Options label="Link previews">
            {[false, true].map((hide) => (
              <Option
                key={String(hide)}
                selected={hidePreviews === hide}
                onSelect={() => {
                  if (hidePreviews === hide) return
                  setHidePreviews(hide)
                  saveMeta({ hide_link_previews: hide }, () => setHidePreviews(!hide))
                }}
                label={hide ? 'Hidden' : 'Shown'}
                sample={hide ? 'Just the link' : 'Title and picture'}
              />
            ))}
          </Options>
          <p className="text-xs text-neutral-500 mt-3">When hidden, links in your notes aren't fetched to build a preview.</p>
        </ExpandRow>
      </Group>

      <Group title="Lists">
        <ExpandRow icon={ListChecks} title="Completed items" value={profile.list_item_behavior === 'delete' ? 'Delete' : 'Cross off'}>
          <Options label="Completed list items">
            {(['cross_off', 'delete'] as const).map((v) => (
              <Option
                key={v}
                selected={(profile.list_item_behavior === 'delete' ? 'delete' : 'cross_off') === v}
                onSelect={() => save({ list_item_behavior: v })}
                label={v === 'delete' ? 'Delete items' : 'Cross off'}
                sample={v === 'delete' ? 'Ticked items go away' : 'Ticked items stay, struck'}
              >
                <ListDemo mode={v} />
              </Option>
            ))}
          </Options>
        </ExpandRow>
      </Group>

      <Group title="Reminders">
        <ExpandRow icon={Bell} title="Sent reminders" value={profile.reminder_after_send === 'delete' ? 'Delete' : 'Cross off'}>
          <Options label="Sent reminders">
            <Option
              selected={profile.reminder_after_send !== 'delete'}
              onSelect={() => save({ reminder_after_send: 'cross_off' })}
              label="Cross off"
              sample="Stays on the board, struck"
            />
            <Option
              selected={profile.reminder_after_send === 'delete'}
              onSelect={() => save({ reminder_after_send: 'delete' })}
              label="Delete"
              sample="Removed once it's sent"
            />
          </Options>
        </ExpandRow>
      </Group>

      <Group title="Region">
        <ExpandRow icon={Globe} title="Time zone" value={cityOf(timePrefs.timezone)}>
          <TimeZonePicker
            saved={profile.timezone}
            current={timePrefs.timezone}
            format={profile.time_format}
            onSave={(tz) => save({ timezone: tz })}
          />
        </ExpandRow>
      </Group>
    </div>
  )
}

function LookTile({ kind }: { kind: 'default' | 'ink' }) {
  if (kind === 'ink')
    return (
      <span
        aria-hidden
        className="block h-11 mb-2 rounded-md p-1.5 space-y-1"
        style={{ background: '#eae8e3', boxShadow: 'inset 0 0 0 2px #111' }}
      >
        <span className="block h-1.5 w-3/4 rounded-[2px]" style={{ background: '#111' }} />
        <span className="block h-1.5 w-1/2 rounded-[2px]" style={{ background: '#111' }} />
        <span className="block h-1.5 w-2/3 rounded-[2px]" style={{ background: '#8a8a8a' }} />
      </span>
    )
  return (
    <span aria-hidden className="flex h-11 mb-2 rounded-md overflow-hidden" style={{ boxShadow: 'inset 0 0 0 1px #3a3a3a' }}>
      <span className="flex-1 p-1.5 space-y-1" style={{ background: '#000' }}>
        <span className="block h-1.5 w-3/4 rounded-full" style={{ background: '#fff' }} />
        <span className="block h-1.5 w-1/2 rounded-full" style={{ background: '#525252' }} />
      </span>
      <span className="flex-1 p-1.5 space-y-1" style={{ background: '#fff' }}>
        <span className="block h-1.5 w-3/4 rounded-full" style={{ background: '#0a0a0a' }} />
        <span className="block h-1.5 w-1/2 rounded-full" style={{ background: '#d4d4d4' }} />
      </span>
    </span>
  )
}

/** A tiny looping list that shows what ticking an item does. */
function ListDemo({ mode }: { mode: 'cross_off' | 'delete' }) {
  return (
    <span aria-hidden className={`set-demo ${mode === 'delete' ? 'is-delete' : 'is-cross'} block mx-auto mb-2 w-full max-w-[8.5rem] text-left`}>
      <span className="set-demo-row">
        <span className="set-demo-box" />
        <span className="set-demo-txt">eggs</span>
      </span>
      <span className="set-demo-row is-target">
        <span className="set-demo-box" />
        <span className="set-demo-txt">milk</span>
      </span>
      <span className="set-demo-row">
        <span className="set-demo-box" />
        <span className="set-demo-txt">bread</span>
      </span>
    </span>
  )
}

function TimeZonePicker({
  saved,
  current,
  format,
  onSave,
}: {
  saved: string | null
  current: string
  format: '12h' | '24h'
  onSave: (tz: string) => Promise<void>
}) {
  const [typed, setTyped] = useState('')
  const [pick, setPick] = useState('')
  const [justSaved, setJustSaved] = useState('')
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(t)
  }, [])

  const guess = useMemo(() => (typed.trim() ? guessZone(typed, saved, now) : null), [typed, saved, now])
  useEffect(() => {
    setPick(guess?.zone ?? '')
  }, [guess?.zone])
  const chosen = guess && guess.matches.includes(pick) ? pick : guess?.zone

  const browser = browserZone()

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-neutral-800 bg-neutral-900 px-3.5 py-2.5 text-xs text-neutral-400 leading-relaxed">
        Now using <span className="text-white font-bold">{current}</span> ({zoneLabel(current, now)}). It's{' '}
        <span className="text-white font-bold">{clockIn(current, format, now)}</span> there.
      </div>
      <label className="block">
        <span className="block text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-1.5">What time is it right now?</span>
        <input
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value)
            setJustSaved('')
          }}
          placeholder="e.g. 3:45 PM or 15:45"
          inputMode="text"
          autoComplete="off"
          className={inputClass}
        />
      </label>

      {typed.trim() && !guess && (
        <p className="text-xs text-neutral-500">No time zone shows that time right now. Check the minutes, and add AM or PM.</p>
      )}

      {guess && chosen && (
        <div className="rounded-xl border border-neutral-800 bg-neutral-950 p-3.5 space-y-3">
          <div className="text-sm text-neutral-300 leading-relaxed">
            That's <span className="text-white font-bold">{cityOf(chosen)}</span> time{' '}
            <span className="text-neutral-500">
              ({chosen}, {zoneLabel(chosen, now)})
            </span>
          </div>
          {guess.matches.length > 1 && (
            <label className="block">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-1.5">
                Same time in {guess.matches.length} zones. Pick yours
              </span>
              <select value={chosen} onChange={(e) => setPick(e.target.value)} className={inputClass}>
                {guess.matches.map((z) => (
                  <option key={z} value={z}>
                    {z.replace(/_/g, ' ')}
                    {z === browser ? ' (this device)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <PrimaryBtn
            type="button"
            disabled={chosen === saved}
            onClick={async () => {
              await onSave(chosen)
              setJustSaved(chosen)
              setTyped('')
            }}
          >
            {chosen === saved ? 'Already using this zone' : `Use ${cityOf(chosen)} time`}
          </PrimaryBtn>
        </div>
      )}

      {justSaved && <Notice tone="ok">Saved. Reminders and note times now follow {cityOf(justSaved)} time.</Notice>}
    </div>
  )
}
