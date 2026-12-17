// Flex mode (ui-spec §4.4): the masonry grid with manual drag-to-arrange.
// Positions are saved per tag context in card_layouts (behavior-spec §1.11) and mirrored to localStorage.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useDash } from './context'
import { useColumnCount, type MasonryItem } from './Masonry'

const GAP = 12
const GUESS = 140
const STEP = 1024

// ------------------------------------------------------------------ pointer drag (shared with the board)

export interface DragHandlers {
  /** The pointer moved past the threshold. Gets the pointer-down position. */
  start: (x: number, y: number) => void
  move: (x: number, y: number) => void
  drop: (x: number, y: number) => void
  cancel: () => void
}

const EDGE_TOP = 96
const EDGE_BOTTOM = 72
const EDGE_X = 56
const clampSpeed = (v: number) => Math.max(-18, Math.min(18, v))

/**
 * A pointer drag that only begins after `threshold` px, so a plain click still opens the card.
 * Listens on window (no pointer capture) so the card's own hold timer sees the first move and stops.
 * While dragging, the page scrolls near the top/bottom edge and `scroller` scrolls near its sides.
 */
export function beginDrag(e: React.PointerEvent, h: DragHandlers, opts: { threshold?: number; scroller?: HTMLElement | null } = {}) {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return
  const id = e.pointerId
  const sx = e.clientX
  const sy = e.clientY
  const threshold = opts.threshold ?? 6
  let started = false
  let x = sx
  let y = sy
  let frame = 0

  const edgeScroll = () => {
    let moved = false
    let vy = 0
    if (y < EDGE_TOP) vy = -(EDGE_TOP - y) / 5
    else if (y > window.innerHeight - EDGE_BOTTOM) vy = (y - (window.innerHeight - EDGE_BOTTOM)) / 5
    if (vy) {
      const before = window.scrollY
      window.scrollBy(0, clampSpeed(vy))
      moved = window.scrollY !== before
    }
    const s = opts.scroller
    if (s && s.scrollWidth > s.clientWidth) {
      const r = s.getBoundingClientRect()
      let vx = 0
      if (x < r.left + EDGE_X) vx = -(r.left + EDGE_X - x) / 4
      else if (x > r.right - EDGE_X) vx = (x - (r.right - EDGE_X)) / 4
      if (vx) {
        const before = s.scrollLeft
        s.scrollLeft += clampSpeed(vx)
        moved = moved || s.scrollLeft !== before
      }
    }
    if (moved) h.move(x, y)
    frame = requestAnimationFrame(edgeScroll)
  }

  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    x = ev.clientX
    y = ev.clientY
    if (!started) {
      if (Math.hypot(x - sx, y - sy) < threshold) return
      started = true
      document.documentElement.classList.add('app-dragging')
      h.start(sx, sy)
      frame = requestAnimationFrame(edgeScroll)
    }
    h.move(x, y)
  }
  const stop = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', onCancel)
    window.removeEventListener('keydown', onKey)
    cancelAnimationFrame(frame)
    if (started) document.documentElement.classList.remove('app-dragging')
  }
  const onUp = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    stop()
    if (started) h.drop(ev.clientX, ev.clientY)
  }
  const onCancel = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    stop()
    if (started) h.cancel()
  }
  const onKey = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !started) return
    ev.preventDefault()
    stop()
    h.cancel()
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
  window.addEventListener('pointercancel', onCancel)
  window.addEventListener('keydown', onKey)
}

/** A click right after a drag must not open the card. */
export function useClickGuard() {
  const armed = useRef(false)
  return {
    arm: () => {
      armed.current = true
      setTimeout(() => (armed.current = false), 0)
    },
    onClickCapture: (e: React.MouseEvent) => {
      if (!armed.current) return
      e.preventDefault()
      e.stopPropagation()
    },
  }
}

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// ------------------------------------------------------------------ saved layout

interface Spot {
  col: number
  key: number
}
type Spots = Map<string, Spot>
interface LayoutRow {
  message_id: string
  column_index: number
  sort_key: number
}

const isReminder = (key: string) => key.startsWith('r-')
const storeKey = (uid: string, ctx: string) => `app:cardLayout:${uid}:${ctx}`

function readCache(k: string): Spots {
  try {
    const raw = localStorage.getItem(k)
    if (!raw) return new Map()
    const obj = JSON.parse(raw) as Record<string, [number, number]>
    return new Map(Object.entries(obj).map(([id, [col, key]]) => [id, { col, key }]))
  } catch {
    return new Map()
  }
}

function writeCache(k: string, spots: Spots) {
  try {
    localStorage.setItem(k, JSON.stringify(Object.fromEntries([...spots].map(([id, s]) => [id, [s.col, s.key]]))))
  } catch {
    /* storage full or blocked: the server copy still holds the layout */
  }
}

/** Saved cards go to their column in sort_key order; the rest fill the shortest column after them. */
function placeColumns(keys: string[], spots: Spots, cols: number, size: (key: string) => number) {
  const out: string[][] = Array.from({ length: cols }, () => [])
  const sums = new Array<number>(cols).fill(0)
  const fixed: { key: string; col: number; sort: number }[] = []
  const loose: string[] = []
  for (const k of keys) {
    const s = isReminder(k) ? undefined : spots.get(k)
    if (s) fixed.push({ key: k, col: Math.min(Math.max(0, s.col), cols - 1), sort: s.key })
    else loose.push(k)
  }
  fixed.sort((a, b) => a.sort - b.sort)
  for (const f of fixed) {
    out[f.col].push(f.key)
    sums[f.col] += size(f.key)
  }
  for (const k of loose) {
    let best = 0
    for (let c = 1; c < cols; c++) if (sums[c] < sums[best] - 0.5) best = c
    out[best].push(k)
    sums[best] += size(k)
  }
  return out
}

/**
 * New spots after dropping `dragKey` at `target` in the columns as shown. Cards that only had an
 * automatic spot are pinned where they are, so the drop moves just the one card. Returns null when
 * the card lands where it started.
 */
function planDrop(columns: string[][], before: Spots, dragKey: string, target: Target, cols: number) {
  const src = columns.findIndex((c) => c.includes(dragKey))
  if (src === -1 || !columns[target.col]) return null
  if (src === target.col && columns[src].indexOf(dragKey) === target.index) return null

  const next: Spots = new Map(before)
  const changed = new Set<string>()
  columns.forEach((column, c) => {
    let last: number | null = null
    for (const k of column) {
      if (k === dragKey || isReminder(k)) continue
      const s = next.get(k)
      if (s && Math.min(Math.max(0, s.col), cols - 1) === c) {
        last = s.key
        continue
      }
      const key: number = (last ?? 0) + STEP
      next.set(k, { col: c, key })
      changed.add(k)
      last = key
    }
  })

  const column = columns[target.col].filter((k) => k !== dragKey)
  const prev = column
    .slice(0, target.index)
    .reverse()
    .find((k) => !isReminder(k))
  const after = column.slice(target.index).find((k) => !isReminder(k))
  const a = prev ? (next.get(prev)?.key ?? null) : null
  const b = after ? (next.get(after)?.key ?? null) : null
  const key = a === null && b === null ? 0 : a === null ? b! - STEP : b === null ? a + STEP : (a + b) / 2
  if (a !== null && b !== null && !(key > a && key < b)) {
    // The gap between neighbours ran out of precision: respace this column.
    const order = [...column.slice(0, target.index), dragKey, ...column.slice(target.index)].filter((k) => !isReminder(k))
    order.forEach((k, i) => {
      next.set(k, { col: target.col, key: (i + 1) * STEP })
      changed.add(k)
    })
  } else {
    next.set(dragKey, { col: target.col, key })
    changed.add(dragKey)
  }
  return { next, changed }
}

interface Drag {
  key: string
  left: number
  top: number
  width: number
  px: number
  py: number
  /** Column keys frozen at drag start, so nothing reflows under the pointer. */
  columns: string[][]
}
interface Target {
  col: number
  /** Position among the column's cards, not counting the dragged one. */
  index: number
}

export function FlexGrid({ context, items }: { context: string; items: MasonryItem[] }) {
  const { userId, toast } = useDash()
  const cols = useColumnCount()
  const cacheKey = storeKey(userId, context)

  // ---------------------------------------------------------------- positions
  const [layout, setLayout] = useState(() => ({ ctx: cacheKey, spots: readCache(cacheKey) }))
  if (layout.ctx !== cacheKey) setLayout({ ctx: cacheKey, spots: readCache(cacheKey) })
  const spots = layout.ctx === cacheKey ? layout.spots : readCache(cacheKey)
  const edits = useRef(0)

  useEffect(() => {
    let live = true
    const seen = edits.current
    supabase
      .from('card_layouts')
      .select('message_id, column_index, sort_key')
      .eq('user_id', userId)
      .eq('tag_context', context)
      .then(({ data, error }) => {
        // A drop made while this was loading is newer than what the server sent.
        if (!live || error || !data || edits.current !== seen) return
        const fresh: Spots = new Map((data as LayoutRow[]).map((r) => [r.message_id, { col: r.column_index, key: Number(r.sort_key) }]))
        writeCache(cacheKey, fresh)
        setLayout({ ctx: cacheKey, spots: fresh })
      })
    return () => {
      live = false
    }
  }, [userId, context, cacheKey])

  // ---------------------------------------------------------------- measuring (same rules as Masonry)
  const heights = useRef(new Map<string, number>())
  const els = useRef(new Map<string, HTMLDivElement>())
  const [measured, bump] = useReducer((n: number) => n + 1, 0)
  const observer = useRef<ResizeObserver | null>(null)
  const frame = useRef(0)
  const refFns = useRef(new Map<string, (el: HTMLDivElement | null) => (() => void) | undefined>())

  const getObserver = () => {
    if (!observer.current)
      observer.current = new ResizeObserver((entries) => {
        let changed = false
        for (const e of entries) {
          const key = (e.target as HTMLElement).dataset.key
          if (!key) continue
          const h = Math.round(e.contentRect.height)
          if (Math.abs((heights.current.get(key) ?? -1) - h) > 1) {
            heights.current.set(key, h)
            changed = true
          }
        }
        if (changed) {
          cancelAnimationFrame(frame.current)
          frame.current = requestAnimationFrame(bump)
        }
      })
    return observer.current
  }

  useEffect(
    () => () => {
      observer.current?.disconnect()
      observer.current = null
      cancelAnimationFrame(frame.current)
    },
    [],
  )

  const refFor = (key: string) => {
    let fn = refFns.current.get(key)
    if (!fn) {
      fn = (el) => {
        if (!el) return undefined
        els.current.set(key, el)
        const ro = getObserver()
        ro.observe(el)
        return () => {
          ro.unobserve(el)
          if (els.current.get(key) === el) els.current.delete(key)
        }
      }
      refFns.current.set(key, fn)
    }
    return fn
  }

  // ---------------------------------------------------------------- placement
  const byKey = useMemo(() => new Map(items.map((it) => [it.key, it])), [items])

  const placed = useMemo(
    () =>
      placeColumns(
        items.map((it) => it.key),
        spots,
        cols,
        (k) => (heights.current.get(k) ?? GUESS) + GAP,
      ),
    // `measured` re-runs placement after cards are measured
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, cols, spots, measured],
  )

  // ---------------------------------------------------------------- dragging
  const [drag, setDrag] = useState<Drag | null>(null)
  const [target, setTarget] = useState<Target | null>(null)
  const dragRef = useRef<Drag | null>(null)
  const targetRef = useRef<Target | null>(null)
  const colEls = useRef<(HTMLDivElement | null)[]>([])
  const landing = useRef<{ key: string; rect: DOMRect } | null>(null)
  const latest = useRef({ spots, byKey, cols })
  latest.current = { spots, byKey, cols }
  const guard = useClickGuard()

  const display = drag ? drag.columns.map((c) => c.filter((k) => byKey.has(k))) : placed

  const locate = (x: number, y: number, d: Drag): Target => {
    let col = 0
    let best = Infinity
    colEls.current.forEach((el, c) => {
      if (!el || c >= d.columns.length) return
      const r = el.getBoundingClientRect()
      const dist = x < r.left ? r.left - x : x > r.right ? x - r.right : 0
      if (dist < best) {
        best = dist
        col = c
      }
    })
    const keys = d.columns[col].filter((k) => k !== d.key && latest.current.byKey.has(k))
    let index = keys.length
    for (let i = 0; i < keys.length; i++) {
      const el = els.current.get(keys[i])
      if (!el) continue
      const r = el.getBoundingClientRect()
      if (y < r.top + r.height / 2) {
        index = i
        break
      }
    }
    return { col, index }
  }

  const save = (d: Drag, t: Target) => {
    const { spots: before, byKey: present, cols: n } = latest.current
    const columns = d.columns.map((c) => c.filter((k) => present.has(k)))
    const plan = planDrop(columns, before, d.key, t, n)
    if (!plan) return
    const { next, changed } = plan

    edits.current++
    setLayout({ ctx: cacheKey, spots: next })
    writeCache(cacheKey, next)
    const now = new Date().toISOString()
    const rows = [...changed].map((id) => {
      const s = next.get(id)!
      return { user_id: userId, message_id: id, tag_context: context, column_index: s.col, sort_key: s.key, updated_at: now }
    })
    supabase
      .from('card_layouts')
      .upsert(rows, { onConflict: 'user_id,message_id,tag_context' })
      .then(({ error }) => {
        if (!error) return
        setLayout((l) => (l.ctx === cacheKey ? { ctx: cacheKey, spots: before } : l))
        writeCache(cacheKey, before)
        toast("Couldn't save the layout. Try again.")
      })
  }

  const finish = (commit: boolean) => {
    const d = dragRef.current
    const t = targetRef.current
    dragRef.current = null
    targetRef.current = null
    if (!d) return
    const el = els.current.get(d.key)
    if (el) {
      landing.current = { key: d.key, rect: el.getBoundingClientRect() }
      el.style.transform = ''
    }
    guard.arm()
    setDrag(null)
    setTarget(null)
    if (commit && t) save(d, t)
  }

  const onPointerDown = (key: string) => (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    beginDrag(e, {
      start: (x, y) => {
        const r = el.getBoundingClientRect()
        const columns = placed.map((c) => [...c])
        const src = columns.findIndex((c) => c.includes(key))
        if (src === -1) return
        const d: Drag = { key, left: r.left, top: r.top, width: r.width, px: x, py: y, columns }
        const t: Target = { col: src, index: columns[src].indexOf(key) }
        dragRef.current = d
        targetRef.current = t
        setDrag(d)
        setTarget(t)
      },
      move: (x, y) => {
        const d = dragRef.current
        if (!d) return
        const cell = els.current.get(d.key)
        if (cell) cell.style.transform = `translate3d(${x - d.px}px, ${y - d.py}px, 0)`
        const t = locate(x, y, d)
        const cur = targetRef.current
        if (!cur || cur.col !== t.col || cur.index !== t.index) {
          targetRef.current = t
          setTarget(t)
        }
      },
      drop: () => finish(true),
      cancel: () => finish(false),
    })
  }

  // Glide the dropped card from where it was let go into its slot.
  useLayoutEffect(() => {
    const l = landing.current
    if (!l || drag) return
    landing.current = null
    const el = els.current.get(l.key)
    if (!el || prefersReducedMotion()) return
    const r = el.getBoundingClientRect()
    const dx = l.rect.left - r.left
    const dy = l.rect.top - r.top
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    el.style.transition = 'none'
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`
    void el.offsetWidth
    el.style.transition = 'transform .3s cubic-bezier(.2,.8,.2,1)'
    el.style.transform = ''
    const clear = (e: TransitionEvent) => {
      if (e.target !== el) return
      el.style.transition = ''
      el.removeEventListener('transitionend', clear)
    }
    el.addEventListener('transitionend', clear)
  })

  // ---------------------------------------------------------------- render
  const placeholder = <div key="__drop" className="flex-placeholder rounded-lg border border-dashed border-neutral-600 bg-neutral-800/30 h-16" aria-hidden />

  return (
    <div className="feed-view flex-grid grid gap-3" style={{ gridTemplateColumns: `repeat(${display.length}, minmax(0, 1fr))` }}>
      {display.map((column, c) => {
        const cells: React.ReactNode[] = []
        let n = 0
        for (const k of column) {
          const item = byKey.get(k)
          if (!item) continue
          const dragged = drag?.key === k
          if (!dragged) {
            if (target?.col === c && target.index === n) cells.push(placeholder)
            n++
          }
          const movable = !isReminder(k)
          cells.push(
            <div
              key={k}
              data-key={k}
              ref={refFor(k)}
              className={movable ? 'flex-cell' : undefined}
              style={
                dragged && drag
                  ? { position: 'fixed', left: drag.left, top: drag.top, width: drag.width, zIndex: 60, pointerEvents: 'none', margin: 0 }
                  : undefined
              }
              onPointerDown={movable ? onPointerDown(k) : undefined}
              onClickCapture={guard.onClickCapture}
              onDragStart={movable ? (e) => e.preventDefault() : undefined}
            >
              <div className={dragged ? 'flex-lifted' : undefined}>{item.node}</div>
            </div>,
          )
        }
        if (target?.col === c && target.index === n) cells.push(placeholder)
        return (
          <div
            key={c}
            ref={(el) => {
              colEls.current[c] = el
            }}
            className={`flex-zone flex flex-col gap-3 min-w-0 min-h-24 -m-1.5 p-1.5 rounded-xl transition-[background-color,box-shadow] duration-150 ${
              drag && target?.col === c ? 'bg-neutral-900/60 ring-1 ring-neutral-600 rounded-xl' : ''
            }`}
          >
            {cells}
          </div>
        )
      })}
    </div>
  )
}
