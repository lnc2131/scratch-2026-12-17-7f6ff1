// Settings building blocks (ui-spec §5.3). Written once in dark Tailwind classes;
// themes.css plus the `/* settings */` block in index.css remap them for Light and Ink.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Copy, type LucideIcon } from 'lucide-react'

export function Group({ title, note, children }: { title?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-7">
      {title && <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2 px-1">{title}</h3>}
      <div className="set-group rounded-2xl border border-neutral-800 bg-neutral-950 overflow-hidden shadow-lg shadow-black/20 divide-y divide-neutral-800">
        {children}
      </div>
      {note && <p className="mt-2 px-1 text-xs text-neutral-500 leading-relaxed">{note}</p>}
    </section>
  )
}

export function IconTile({ icon: Icon, tone }: { icon: LucideIcon; tone?: 'danger' }) {
  return (
    <span
      className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center ${
        tone === 'danger' ? 'bg-red-500/10 text-red-400 text-danger' : 'bg-neutral-800 text-neutral-300'
      }`}
    >
      <Icon size={16} strokeWidth={2.2} />
    </span>
  )
}

/** A row that opens a panel under it (grid-rows 0fr → 1fr). */
export function ExpandRow({
  icon,
  title,
  value,
  children,
  defaultOpen = false,
}: {
  icon: LucideIcon
  title: string
  value?: ReactNode
  children: ReactNode
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-neutral-900 transition-colors"
      >
        <IconTile icon={icon} />
        <span className="flex-1 min-w-0 text-sm font-semibold text-white">{title}</span>
        {value !== undefined && (
          <span className="text-xs font-bold text-neutral-400 max-w-[5.5rem] sm:max-w-[8rem] truncate">{value}</span>
        )}
        <ChevronDown size={14} className={`set-chev shrink-0 text-neutral-500 ${open ? 'rotate-180' : ''}`} />
      </button>
      <div className={`set-panel ${open ? 'is-open' : ''}`} inert={!open}>
        <div>
          <div className="px-4 pb-4 pt-0.5">{children}</div>
        </div>
      </div>
    </div>
  )
}

/** A plain row with an icon, a title, an optional line under it and something on the right. */
export function StaticRow({
  icon,
  title,
  sub,
  right,
  tone,
}: {
  icon: LucideIcon
  title: ReactNode
  sub?: ReactNode
  right?: ReactNode
  tone?: 'danger'
}) {
  return (
    <div className="flex items-center gap-3.5 px-4 py-3.5">
      <IconTile icon={icon} tone={tone} />
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-white">{title}</div>
        {sub && <div className="text-xs text-neutral-500 mt-0.5 leading-relaxed">{sub}</div>}
      </div>
      {right}
    </div>
  )
}

export function Options({ cols = 2, label, children }: { cols?: 2 | 3 | 4; label: string; children: ReactNode }) {
  const grid = cols === 4 ? 'grid-cols-4' : cols === 3 ? 'grid-cols-3' : 'grid-cols-2'
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    const radios = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')]
    const i = radios.indexOf(document.activeElement as HTMLButtonElement)
    if (i === -1) return
    e.preventDefault()
    const next = radios[(i + step + radios.length) % radios.length]
    next.focus()
    next.click()
  }
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={`grid ${grid} gap-2`}>
      {children}
    </div>
  )
}

export function Option({
  selected,
  onSelect,
  label,
  sample,
  disabled,
  children,
  className = '',
}: {
  selected: boolean
  onSelect: () => void
  label?: ReactNode
  sample?: ReactNode
  disabled?: boolean
  children?: ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={`px-3 py-2.5 rounded-xl border text-center transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
        selected ? 'opt-on border-white bg-white/10' : 'border-neutral-800 bg-neutral-900/40 hover:border-neutral-600'
      } ${className}`}
    >
      {children}
      {label && <div className="text-xs font-bold">{label}</div>}
      {sample && <div className="opt-sample text-[10px] text-neutral-500 mt-0.5 truncate">{sample}</div>}
    </button>
  )
}

export function Pill({
  on,
  onClick,
  children,
  className = '',
  onClass,
  disabled,
}: {
  on: boolean
  onClick: () => void
  children: ReactNode
  className?: string
  /** Classes when on (defaults to the white fill). */
  onClass?: string
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      disabled={disabled}
      className={`text-xs font-bold px-3 py-1.5 rounded-full border transition-colors disabled:opacity-40 ${
        on ? (onClass ?? 'bg-white text-black border-white') : 'border-neutral-700 text-neutral-400 hover:border-neutral-500 hover:text-white'
      } ${className}`}
    >
      {children}
    </button>
  )
}

export function Toggle({
  on,
  onChange,
  label,
  size = 'md',
  disabled,
}: {
  on: boolean
  onChange: (on: boolean) => void
  label: string
  size?: 'md' | 'sm'
  disabled?: boolean
}) {
  const track = size === 'sm' ? 'w-9 h-5' : 'w-11 h-6'
  const knob = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'
  const shift = size === 'sm' ? 'translate-x-4' : 'translate-x-5'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`set-toggle relative shrink-0 ${track} rounded-full transition-colors disabled:opacity-50 ${on ? 'is-on bg-white' : 'bg-neutral-700'}`}
    >
      <span
        className={`set-knob absolute top-0.5 left-0.5 ${knob} rounded-full transition-transform ${on ? `${shift} bg-black` : 'bg-neutral-400'}`}
      />
    </button>
  )
}

export const inputClass =
  'w-full px-3.5 py-2.5 rounded-lg border border-neutral-800 bg-neutral-900 text-sm text-white placeholder-neutral-600 outline-none focus:border-neutral-600 transition-colors'

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement> & { label?: string }) {
  const { label, className, ...rest } = props
  const input = <input {...rest} className={`${inputClass} ${className ?? ''}`} />
  if (!label) return input
  return (
    <label className="block">
      <span className="block text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-1.5">{label}</span>
      {input}
    </label>
  )
}

export function PrimaryBtn({ className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`px-4 py-2.5 rounded-lg bg-white text-black text-sm font-bold active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100 transition-all ${className}`}
    />
  )
}

export function GhostBtn({ className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`px-4 py-2.5 rounded-lg border border-neutral-700 text-neutral-300 text-sm font-bold hover:border-neutral-500 hover:text-white disabled:opacity-50 transition-colors ${className}`}
    />
  )
}

export function DangerBtn({ className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`set-danger-btn px-4 py-2.5 rounded-lg bg-red-500 text-white text-sm font-bold active:scale-[0.98] disabled:opacity-40 disabled:active:scale-100 transition-all ${className}`}
    />
  )
}

export const SmallBtn = ({ className = '', ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    type="button"
    {...props}
    className={`shrink-0 text-xs font-bold bg-neutral-800 text-white px-3 py-1.5 rounded-lg hover:bg-neutral-700 disabled:opacity-50 transition-colors ${className}`}
  />
)

export function Notice({ tone, children }: { tone: 'error' | 'ok' | 'info'; children: ReactNode }) {
  if (!children) return null
  const cls =
    tone === 'error'
      ? 'text-red-400 bg-red-400/10 border-red-400/20 text-danger'
      : tone === 'ok'
        ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20'
        : 'text-neutral-300 bg-neutral-900 border-neutral-800'
  return (
    <p role={tone === 'error' ? 'alert' : 'status'} className={`text-xs border rounded-lg px-3 py-2 leading-relaxed ${cls}`}>
      {children}
    </p>
  )
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  }
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <SmallBtn
      onClick={async () => {
        if (await copyText(text)) {
          setDone(true)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setDone(false), 1600)
        }
      }}
      aria-label={done ? 'Copied' : label}
      className="inline-flex items-center gap-1.5"
    >
      {done ? <Check size={12} strokeWidth={3} /> : <Copy size={12} strokeWidth={2.4} />}
      {done ? 'Copied' : label}
    </SmallBtn>
  )
}

export const SectionSkeleton = () => (
  <div className="space-y-3" aria-hidden>
    {[96, 64, 140].map((h, i) => (
      <div key={i} className="rounded-2xl border border-neutral-800 bg-neutral-950 animate-pulse" style={{ height: h }} />
    ))}
  </div>
)

/** "+15550100000" → "+1 (555) 010-0000". Other countries stay as typed. */
export const prettyPhone = (e164: string | null | undefined) => {
  if (!e164) return ''
  const m = e164.match(/^\+1(\d{3})(\d{3})(\d{4})$/)
  return m ? `+1 (${m[1]}) ${m[2]}-${m[3]}` : e164
}
