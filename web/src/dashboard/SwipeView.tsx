// Swipe view (ui-spec §2.11): one card at a time. Left archives a note, right keeps it.
// Reminders are never archived from here: both directions just move past them.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Check, Layers, RotateCcw } from 'lucide-react'
import { archivePatch } from '../lib/data'
import type { FeedItem } from '../lib/types'
import { useDash } from './context'
import { prefersReducedMotion, useClickGuard } from './FlexGrid'
import { NoteCard } from './NoteCard'
import { ReminderCard } from './ReminderCard'

/** Drag distance that commits a swipe. */
const COMMIT = 110
/** Release speed (px/ms) that counts as a flick. */
const FLICK = 0.55

type Verdict = 'archive' | 'keep'

const keyOf = (it: FeedItem) => (it.kind === 'note' ? it.note.id : `r-${it.reminder.id}`)
const leftVerdict = (it: FeedItem): Verdict => (it.kind === 'note' ? 'archive' : 'keep')

interface Leaving {
  id: number
  item: FeedItem
  dir: -1 | 1
  from: number
}

export function SwipeView({ items }: { items: FeedItem[] }) {
  const dash = useDash()
  const { patchNote } = dash
  const [decisions, setDecisions] = useState<{ key: string; verdict: Verdict }[]>([])
  const decided = useRef(new Set<string>())
  const queue = useMemo(() => {
    const done = new Set(decisions.map((d) => d.key))
    return items.filter((it) => !done.has(keyOf(it)))
  }, [items, decisions])
  const itemsRef = useRef(items)
  itemsRef.current = items

  const [leaving, setLeaving] = useState<Leaving[]>([])
  const seq = useRef(0)
  const stack = useRef<HTMLDivElement>(null)
  const guard = useClickGuard()

  const current = queue[0]
  const deck = queue
    .slice(0, 3)
    .map((it, depth) => ({ it, depth }))
    .reverse()
  const total = decisions.length + queue.length
  const archived = decisions.filter((d) => d.verdict === 'archive').length

  /** Drag progress: -1 … 1 at the commit distance. Written straight to CSS, no re-render per frame. */
  const setProgress = (p: number) => {
    const el = stack.current
    if (!el) return
    el.style.setProperty('--p', p.toFixed(4))
    el.style.setProperty('--q', Math.min(1, Math.abs(p)).toFixed(4))
  }

  const decide = useCallback(
    (dir: -1 | 1, from = 0) => {
      const it = itemsRef.current.find((x) => !decided.current.has(keyOf(x)))
      if (!it) return
      const key = keyOf(it)
      const verdict: Verdict = dir < 0 ? leftVerdict(it) : 'keep'
      decided.current.add(key)
      setDecisions((d) => [...d, { key, verdict }])
      if (!prefersReducedMotion()) setLeaving((l) => [...l, { id: ++seq.current, item: it, dir, from }])
      setProgress(0)
      if (verdict === 'archive' && it.kind === 'note') patchNote(it.note.id, archivePatch(true))
    },
    [patchNote],
  )

  const restart = () => {
    decided.current = new Set()
    setDecisions([])
  }

  // Leaving cards clear themselves on animationend; this is the backstop.
  useEffect(() => {
    if (!leaving.length) return
    const t = setTimeout(() => setLeaving([]), 600)
    return () => clearTimeout(t)
  }, [leaving])

  // Arrow keys, unless the user is typing or a sheet/overlay is open.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
      const t = e.target as HTMLElement | null
      if (t?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return
      if (document.querySelector('.sheet-root, [aria-modal="true"], .z-\\[80\\]')) return
      e.preventDefault()
      decide(e.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [decide])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const id = e.pointerId
    const sx = e.clientX
    const sy = e.clientY
    let started = false
    let lastX = sx
    let lastT = e.timeStamp
    let v = 0

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      const dx = ev.clientX - sx
      const dy = ev.clientY - sy
      if (!started) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) return stop()
        if (Math.abs(dx) < 6) return
        started = true
        stack.current?.classList.add('is-dragging')
      }
      const dt = ev.timeStamp - lastT
      if (dt > 0) v = 0.75 * ((ev.clientX - lastX) / dt) + 0.25 * v
      lastX = ev.clientX
      lastT = ev.timeStamp
      setProgress(dx / COMMIT)
    }
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      stop()
      if (!started) return
      guard.arm()
      const dx = ev.clientX - sx
      const dir: -1 | 1 = dx < 0 ? -1 : 1
      const speed = ev.timeStamp - lastT > 90 ? 0 : v
      const flick = Math.abs(speed) > FLICK && Math.sign(speed) === dir && Math.abs(dx) > 24
      if (Math.abs(dx) >= COMMIT || flick) decide(dir, dx / COMMIT)
      else setProgress(0)
    }
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      stop()
      if (started) setProgress(0)
    }
    function stop() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      stack.current?.classList.remove('is-dragging')
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }

  const render = (it: FeedItem) => (it.kind === 'note' ? <NoteCard note={it.note} /> : <ReminderCard reminder={it.reminder} onChanged={dash.reloadReminders} />)

  if (!current && !leaving.length) {
    const none = decisions.length === 0
    return (
      <div className="feed-view swipe-view mx-auto max-w-md py-20 text-center">
        {none ? <Layers size={32} className="mx-auto mb-3 text-neutral-600" /> : <Check size={32} className="mx-auto mb-3 text-neutral-500" />}
        <p className="text-base font-bold text-white">{none ? 'No cards' : 'All caught up'}</p>
        {!none && (
          <p className="mt-2 text-sm text-neutral-500 tabular-nums">
            {archived} archived · {decisions.length - archived} kept
          </p>
        )}
        {!none && items.length > 0 && (
          <button
            className="mt-5 inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full border border-neutral-700 text-neutral-400 hover:text-white hover:border-neutral-500"
            onClick={restart}
          >
            <RotateCcw size={12} />
            Go through again
          </button>
        )}
      </div>
    )
  }

  const leftLabel = current && current.kind === 'reminder' ? 'Skip' : 'Archive'

  return (
    <div className="feed-view swipe-view mx-auto max-w-md">
      <div className="flex items-center justify-between mb-3 text-xs text-neutral-500">
        <span className="tabular-nums" aria-live="polite">
          {current ? `${decisions.length + 1} of ${total}` : `${total} of ${total}`}
        </span>
        <span className="hidden sm:inline text-neutral-600">← {leftLabel.toLowerCase()} · keep →</span>
      </div>

      <div ref={stack} className="swipe-stack relative mb-9">
        {/* One keyed list, back to front, so the card behind is reused (and animates) when it comes forward. */}
        {deck.map(({ it, depth }) =>
          depth > 0 ? (
            <div
              key={keyOf(it)}
              className="swipe-card swipe-back absolute inset-0 pointer-events-none [&>.note-card]:h-full"
              style={{ ['--depth' as string]: depth }}
              aria-hidden
            >
              {render(it)}
            </div>
          ) : (
            <div
              key={keyOf(it)}
              className="swipe-card swipe-top relative z-10 touch-pan-y"
              style={{ ['--depth' as string]: 0 }}
              onPointerDown={onPointerDown}
              onClickCapture={guard.onClickCapture}
              onDragStart={(e) => e.preventDefault()}
            >
              {render(it)}
              <span className="swipe-stamp swipe-stamp-left absolute top-4 right-4 z-10 pointer-events-none px-2.5 py-1 rounded-md border-2 border-amber-500 bg-neutral-950 text-amber-400 text-xs font-bold uppercase tracking-widest">
                {leftLabel}
              </span>
              <span className="swipe-stamp swipe-stamp-right absolute top-4 left-4 z-10 pointer-events-none px-2.5 py-1 rounded-md border-2 border-green-500 bg-neutral-950 text-green-400 text-xs font-bold uppercase tracking-widest">
                Keep
              </span>
            </div>
          ),
        )}
        {!current && <div className="h-40" />}
        {leaving.map((l) => (
          <div
            key={l.id}
            className="swipe-card swipe-leave absolute inset-x-0 top-0 z-20 pointer-events-none"
            style={{ ['--from' as string]: l.from, ['--dir' as string]: l.dir }}
            onAnimationEnd={(e) => e.target === e.currentTarget && setLeaving((list) => list.filter((x) => x.id !== l.id))}
            aria-hidden
          >
            <span
              className={`swipe-stamp-on absolute top-4 z-10 px-2.5 py-1 rounded-md border-2 bg-neutral-950 text-xs font-bold uppercase tracking-widest ${
                l.dir < 0 ? 'right-4 border-amber-500 text-amber-400 rotate-[10deg]' : 'left-4 border-green-500 text-green-400 -rotate-[10deg]'
              }`}
            >
              {l.dir < 0 ? (leftVerdict(l.item) === 'archive' ? 'Archive' : 'Skip') : 'Keep'}
            </span>
            {render(l.item)}
          </div>
        ))}
      </div>

      <div className="flex items-start justify-center gap-10">
        <div className="flex flex-col items-center gap-2">
          <button
            className="w-14 h-14 rounded-full border border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-white hover:border-neutral-500 active:scale-95 transition-transform flex items-center justify-center disabled:opacity-50"
            aria-label={current?.kind === 'reminder' ? 'Skip this reminder' : 'Archive this note'}
            disabled={!current}
            onClick={() => decide(-1)}
          >
            <Archive size={20} />
          </button>
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">{leftLabel}</span>
        </div>
        <div className="flex flex-col items-center gap-2">
          <button
            className="w-14 h-14 rounded-full border border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-white hover:border-neutral-500 active:scale-95 transition-transform flex items-center justify-center disabled:opacity-50"
            aria-label="Keep and go to the next card"
            disabled={!current}
            onClick={() => decide(1)}
          >
            <Check size={20} />
          </button>
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">Keep</span>
        </div>
      </div>
    </div>
  )
}
