// Masonry grid (ui-spec §4): each card goes into the shortest column.
import { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react'

const GAP = 12
const GUESS = 140

export function columnsFor(width: number) {
  if (width >= 1536) return 6
  if (width >= 1280) return 5
  if (width >= 1024) return 4
  if (width >= 640) return 3
  return 2
}

export function useColumnCount() {
  const [cols, setCols] = useState(() => columnsFor(window.innerWidth))
  useEffect(() => {
    const on = () => setCols(columnsFor(window.innerWidth))
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return cols
}

export interface MasonryItem {
  key: string
  node: ReactNode
}

export function Masonry({ items, columns }: { items: MasonryItem[]; columns?: number }) {
  const auto = useColumnCount()
  const cols = columns ?? auto
  const heights = useRef(new Map<string, number>())
  const [version, bump] = useReducer((x: number) => x + 1, 0)
  const observer = useRef<ResizeObserver | null>(null)
  const frame = useRef(0)

  // Created on first use: child refs attach before this component's effects run.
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

  const placed = useMemo(() => {
    const out: MasonryItem[][] = Array.from({ length: cols }, () => [])
    const sums = new Array(cols).fill(0)
    for (const item of items) {
      let best = 0
      for (let c = 1; c < cols; c++) if (sums[c] < sums[best] - 0.5) best = c
      out[best].push(item)
      sums[best] += (heights.current.get(item.key) ?? GUESS) + GAP
    }
    return out
    // version re-runs placement after cards are measured
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, cols, version])

  const attach = (el: HTMLDivElement | null) => {
    if (!el) return
    const ro = getObserver()
    ro.observe(el)
    return () => ro.unobserve(el)
  }

  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {placed.map((col, c) => (
        <div key={c} className="flex flex-col gap-3 min-w-0">
          {col.map((item) => (
            <div key={item.key} data-key={item.key} ref={attach}>
              {item.node}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
