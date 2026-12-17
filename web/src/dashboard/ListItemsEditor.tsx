// Editable list rows (ui-spec §3.16 list body): drag handle, checkbox, text.
import { useEffect, useRef, useState } from 'react'
import { Check, GripVertical, Plus, X } from 'lucide-react'
import { newItemId } from '../lib/data'
import type { TodoItem } from '../lib/types'

export function ListItemsEditor({ items, onChange, autoFocusNew }: { items: TodoItem[]; onChange: (items: TodoItem[]) => void; autoFocusNew?: boolean }) {
  const refs = useRef(new Map<string, HTMLInputElement>())
  const [focusId, setFocusId] = useState<string | null>(null)
  const dragFrom = useRef<number | null>(null)
  const [over, setOver] = useState<number | null>(null)

  useEffect(() => {
    if (focusId) {
      const el = refs.current.get(focusId)
      if (el) {
        el.focus()
        el.setSelectionRange(el.value.length, el.value.length)
      }
      setFocusId(null)
    }
  }, [focusId, items])

  const set = (id: string, patch: Partial<TodoItem>) => onChange(items.map((i) => (i.id === id ? { ...i, ...patch } : i)))
  const insertAfter = (idx: number) => {
    const item = { id: newItemId(), text: '', checked: false }
    onChange([...items.slice(0, idx + 1), item, ...items.slice(idx + 1)])
    setFocusId(item.id)
  }

  return (
    <div className="space-y-1">
      {items.map((item, idx) => (
        <div
          key={item.id}
          className={`flex items-center gap-2 rounded-lg ${over === idx ? 'bg-neutral-800' : ''} ${item.indent ? 'pl-6' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setOver(idx)
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(e) => {
            e.preventDefault()
            const from = dragFrom.current
            setOver(null)
            if (from === null || from === idx) return
            const next = [...items]
            const [moved] = next.splice(from, 1)
            next.splice(idx, 0, moved)
            onChange(next)
          }}
        >
          <span
            draggable
            onDragStart={() => (dragFrom.current = idx)}
            className="cursor-grab text-neutral-600 hover:text-neutral-400 p-1"
            aria-label="Drag to reorder"
          >
            <GripVertical size={14} />
          </span>
          <button
            className={`w-5 h-5 rounded border shrink-0 flex items-center justify-center ${item.checked ? 'bg-white border-white' : 'border-neutral-600'}`}
            onClick={() => set(item.id, { checked: !item.checked })}
            aria-label={item.checked ? 'Uncheck' : 'Check'}
          >
            {item.checked && <Check size={11} strokeWidth={4} className="text-black" />}
          </button>
          <input
            ref={(el) => {
              if (el) refs.current.set(item.id, el)
              else refs.current.delete(item.id)
            }}
            value={item.text}
            autoFocus={autoFocusNew && idx === items.length - 1 && !item.text}
            onChange={(e) => set(item.id, { text: e.target.value.slice(0, 1000) })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                e.preventDefault()
                insertAfter(idx)
              } else if (e.key === 'Backspace' && !item.text) {
                e.preventDefault()
                if (items.length > 1) {
                  onChange(items.filter((i) => i.id !== item.id))
                  setFocusId(idx > 0 ? items[idx - 1].id : (items[idx + 1]?.id ?? null))
                }
              } else if (e.key === 'Tab') {
                e.preventDefault()
                set(item.id, { indent: e.shiftKey ? undefined : 1 })
              }
            }}
            placeholder="Item text…"
            className={`flex-1 min-w-0 bg-transparent py-2 text-[16px] outline-none placeholder-neutral-600 ${item.checked ? 'line-through text-neutral-500' : 'text-white'}`}
          />
          <button className="p-1 text-neutral-600 hover:text-neutral-300" aria-label="Remove item" onClick={() => onChange(items.filter((i) => i.id !== item.id))}>
            <X size={14} />
          </button>
        </div>
      ))}
      <button className="flex items-center gap-2 px-1 py-2 text-sm font-semibold text-neutral-400 hover:text-white" onClick={() => insertAfter(items.length - 1)}>
        <Plus size={15} /> Add item
      </button>
    </div>
  )
}

export function KeywordChips({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState('')
  const add = () => {
    const k = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 30)
    if (k && !value.some((v) => v.toUpperCase() === k)) onChange([...value, k])
    setText('')
  }
  return (
    <div>
      <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-2">SMS keywords</div>
      <div className="flex flex-wrap items-center gap-2">
        {value.map((k) => (
          <span key={k} className="font-mono text-xs px-2 py-1 rounded-md bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center gap-1">
            {k.toUpperCase()}
            <button aria-label={`Remove ${k}`} onClick={() => onChange(value.filter((v) => v !== k))}>
              <X size={11} />
            </button>
          </span>
        ))}
        <input
          value={text}
          onChange={(e) => setText(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 30))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault()
              add()
            }
          }}
          onBlur={add}
          placeholder="e.g. GROCERY"
          className="font-mono text-xs px-2 py-1 w-32 rounded-md bg-neutral-900 border border-neutral-700 text-white outline-none focus:border-neutral-500 placeholder-neutral-600"
        />
      </div>
      <p className="mt-2 text-xs text-neutral-500">Text a keyword followed by items (one per line) and they are added to this list.</p>
    </div>
  )
}
