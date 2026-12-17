// Add Tag stepper, Edit Tags picker and tag editor (ui-spec §5.9).
import { useMemo, useState } from 'react'
import { HelpCircle, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { createTag, withParents } from '../lib/data'
import { useProfile } from '../lib/profile'
import { TAG_COLORS, nextTagColor, tagClasses, tagColor } from '../lib/tagColors'
import { keywordTagIds, matchKey, normalizeTagName } from '../lib/text'
import type { Tag } from '../lib/types'
import { useDash } from './context'
import { sortTags } from './TagBar'

const CHIP = 'inline-flex items-center text-xs px-2.5 py-1 rounded-full border font-bold'

/** Apply a tag's name/trigger words to every existing note (behavior-spec §4.2 retro-tagging). */
async function retag(tag: Tag, all: Tag[]): Promise<number> {
  let added = 0
  for (let from = 0; ; from += 250) {
    const { data } = await supabase.from('messages').select('id, body, title, email_subject, todo_items').order('sent_at').range(from, from + 249)
    const rows = (data ?? []) as { id: string; body: string; title: string | null; email_subject: string | null; todo_items: { text: string }[] | null }[]
    const hits = rows.filter((r) => {
      const text = [r.email_subject, r.title, r.body, ...(r.todo_items ?? []).map((i) => i.text)].filter(Boolean).join(' ')
      return keywordTagIds(text, [tag]).includes(tag.id)
    })
    if (hits.length) {
      const ids = withParents([tag.id], all)
      const { error } = await supabase
        .from('message_tags')
        .upsert(hits.flatMap((h) => ids.map((tag_id) => ({ message_id: h.id, tag_id }))), { onConflict: 'message_id,tag_id', ignoreDuplicates: true })
      if (!error) added += hits.length
    }
    if (rows.length < 250) break
  }
  return added
}

function WordsInput({ words, onChange }: { words: string[]; onChange: (w: string[]) => void }) {
  const [t, setT] = useState('')
  const add = () => {
    const w = t.trim().toLowerCase().slice(0, 40)
    if (w && !words.some((x) => matchKey(x) === matchKey(w))) onChange([...words, w])
    setT('')
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {words.map((w) => (
        <span key={w} className="text-xs px-2 py-1 rounded-md bg-neutral-800 border border-neutral-700 text-neutral-200 flex items-center gap-1">
          {w}
          <button aria-label={`Remove ${w}`} onClick={() => onChange(words.filter((x) => x !== w))}>
            <X size={11} />
          </button>
        </span>
      ))}
      <input
        value={t}
        onChange={(e) => setT(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            add()
          }
        }}
        onBlur={add}
        placeholder="Add a word"
        className="text-xs px-2 py-1 w-32 rounded-md bg-neutral-900 border border-neutral-700 text-white outline-none focus:border-neutral-500 placeholder-neutral-600"
      />
    </div>
  )
}

function Swatches({ value, onChange }: { value: string; onChange: (k: string) => void }) {
  return (
    <div className="grid grid-cols-8 w-fit gap-x-2 gap-y-1">
      {TAG_COLORS.map((c) => (
        <button
          key={c.key}
          title={c.label}
          aria-label={c.label}
          onClick={() => onChange(c.key)}
          className={`w-7 h-7 sm:w-5 sm:h-5 rounded-full border-2 transition-all ${value === c.key ? 'scale-110 border-white' : 'border-transparent opacity-50 hover:opacity-100'}`}
          style={{ background: c.swatch }}
        />
      ))}
    </div>
  )
}

function AddTag({ onCreated, onFinish }: { onCreated: () => void; onFinish: () => void }) {
  const { tags, userId } = useDash()
  const [step, setStep] = useState(0)
  const [name, setName] = useState('')
  const [color, setColor] = useState(nextTagColor(tags.length))
  const [parent, setParent] = useState<string | null>(null)
  const [words, setWords] = useState<string[]>([])
  const [error, setError] = useState('')
  const [created, setCreated] = useState<Tag | null>(null)
  const mains = sortTags(
    tags.filter((t) => !t.parent_tag_id),
    'alphabetical',
  )

  async function create() {
    setError('')
    if (tags.some((t) => matchKey(t.name) === matchKey(name))) return setError(`#${name} already exists.`)
    try {
      const t = await createTag(userId, name, color, parent)
      if (words.length) await supabase.from('tags').update({ keywords: words }).eq('id', t.id)
      const full = { ...t, keywords: words }
      if (words.length) await retag(full, [...tags, full])
      setCreated(full)
      onCreated()
    } catch {
      setError("Couldn't create the tag. Try again.")
    }
  }

  if (created) {
    const c = tagColor(created.color)
    return (
      <div className="tag-step-fwd py-6 flex flex-col items-center gap-3 text-center">
        <span className={`text-sm px-3.5 py-1.5 rounded-full border font-bold ${c.border} ${c.text} ${c.fill}`}>#{created.name}</span>
        <div className="text-sm font-semibold text-white">#{created.name} is ready</div>
        <p className="text-xs text-neutral-500 max-w-xs">Text a note with #{created.name} in it and it files here.</p>
        <div className="flex gap-2 w-full max-w-xs">
          <button
            className="flex-1 py-2.5 rounded-lg border border-neutral-700 text-sm text-neutral-300"
            onClick={() => {
              setCreated(null)
              setName('')
              setWords([])
              setParent(null)
              setStep(0)
              setColor(nextTagColor(tags.length + 1))
            }}
          >
            Add another
          </button>
          <button className="flex-1 py-2.5 rounded-lg bg-white text-black text-sm font-bold" onClick={onFinish}>
            Done
          </button>
        </div>
      </div>
    )
  }

  const c = tagColor(color)
  const next = () => (step < 3 ? setStep(step + 1) : create())
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <span className={`${CHIP} ${c.border} ${c.text} ${c.fill}`}>{name ? `#${name}` : <span className="opacity-40">#TAG</span>}</span>
        {parent && <span className="text-[11px] text-neutral-500">under #{tags.find((t) => t.id === parent)?.name}</span>}
        {words.length > 0 && <span className="text-[11px] text-neutral-500">+{words.length} words</span>}
        <span className="ml-auto flex gap-1">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className={`w-1.5 h-1.5 rounded-full ${i === step ? 'bg-white' : 'bg-neutral-700'}`} />
          ))}
        </span>
      </div>
      <div key={step} className="tag-step-fwd space-y-3">
        {step === 0 && (
          <label className="block">
            <span className="block text-xs text-neutral-400 mb-2">Name it. Texts with this #word land here.</span>
            <span className="flex items-center rounded-xl border border-neutral-700 bg-neutral-900 px-3 focus-within:border-neutral-500">
              <span className="text-neutral-500">#</span>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(normalizeTagName(e.target.value.replace(/^#/, '')))}
                onKeyDown={(e) => e.key === 'Enter' && name && next()}
                placeholder="GROCERIES"
                className="flex-1 bg-transparent py-2.5 pl-1 text-sm text-white outline-none uppercase placeholder-neutral-600"
              />
            </span>
          </label>
        )}
        {step === 1 && (
          <div>
            <span className="block text-xs text-neutral-400 mb-2">Pick a color.</span>
            <Swatches value={color} onChange={setColor} />
          </div>
        )}
        {step === 2 && (
          <label className="block">
            <span className="block text-xs text-neutral-400 mb-2">Put it under another tag? (optional)</span>
            <select
              value={parent ?? ''}
              onChange={(e) => setParent(e.target.value || null)}
              className="w-full rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2.5 text-sm text-white outline-none"
            >
              <option value="">Nothing (a main tag)</option>
              {mains.map((t) => (
                <option key={t.id} value={t.id}>
                  #{t.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {step === 3 && (
          <div>
            <span className="block text-xs text-neutral-400 mb-2">Trigger words (optional). Notes with these words file here too.</span>
            <WordsInput words={words} onChange={setWords} />
          </div>
        )}
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>
      <div className="flex gap-2">
        {step > 0 && (
          <button className="px-4 py-2 rounded-lg border border-neutral-700 text-sm text-neutral-300" onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        <button className="px-4 py-2 rounded-lg bg-white text-black text-sm font-bold disabled:opacity-50" disabled={!name} onClick={next}>
          {step < 3 ? 'Next' : 'Create tag'}
        </button>
      </div>
    </div>
  )
}

function TagEditor({ tag, onBack, onChanged }: { tag: Tag; onBack: () => void; onChanged: () => void }) {
  const { tags, toast } = useDash()
  const [name, setName] = useState(tag.name)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [running, setRunning] = useState(false)
  const hasChildren = tags.some((t) => t.parent_tag_id === tag.id)
  const mains = sortTags(
    tags.filter((t) => !t.parent_tag_id && t.id !== tag.id),
    'alphabetical',
  )
  const childCount = tags.filter((t) => t.parent_tag_id === tag.id).length

  async function save(patch: Partial<Tag>) {
    setError('')
    const { error } = await supabase.from('tags').update(patch).eq('id', tag.id)
    if (error) {
      setError(error.message.includes('unique') || error.code === '23505' ? 'That name is taken.' : "Couldn't save.")
      return false
    }
    onChanged()
    return true
  }

  async function moveUnder(parentId: string | null) {
    if (!(await save({ parent_tag_id: parentId }))) return
    if (parentId) {
      // Notes with the child also get the new parent (behavior-spec §1.2).
      const { data } = await supabase.from('message_tags').select('message_id').eq('tag_id', tag.id)
      const rows = (data ?? []).map((r) => ({ message_id: r.message_id, tag_id: parentId }))
      for (let i = 0; i < rows.length; i += 500)
        await supabase.from('message_tags').upsert(rows.slice(i, i + 500), { onConflict: 'message_id,tag_id', ignoreDuplicates: true })
    }
  }

  return (
    <div className="space-y-5">
      <button className="text-xs text-neutral-500 hover:text-white" onClick={onBack}>
        ← All tags
      </button>
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-2">Name</div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center rounded-xl border border-neutral-700 bg-neutral-900 px-3 focus-within:border-neutral-500">
            <span className="text-neutral-500">#</span>
            <input value={name} onChange={(e) => setName(normalizeTagName(e.target.value))} className="w-44 bg-transparent py-2 pl-1 text-sm text-white outline-none uppercase" />
          </span>
          {name !== tag.name && (
            <>
              <button className="text-xs px-3 py-2 rounded-lg border border-neutral-700 text-neutral-300" onClick={() => setName(tag.name)}>
                Cancel
              </button>
              <button className="text-xs px-3 py-2 rounded-lg bg-white text-black font-bold disabled:opacity-50" disabled={!name} onClick={() => save({ name })}>
                Save name
              </button>
            </>
          )}
        </div>
        {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
      </div>
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-2">Lives under</div>
        <select
          value={tag.parent_tag_id ?? ''}
          disabled={hasChildren}
          onChange={(e) => moveUnder(e.target.value || null)}
          className="rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-white outline-none disabled:opacity-50"
        >
          <option value="">Nothing (a main tag)</option>
          {mains.map((t) => (
            <option key={t.id} value={t.id}>
              #{t.name}
            </option>
          ))}
        </select>
        {hasChildren && <p className="mt-1.5 text-xs text-neutral-500">This tag has subtags, so it stays a main tag.</p>}
      </div>
      <div>
        <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 mb-2">Color</div>
        <Swatches value={tag.color} onChange={(color) => save({ color })} />
      </div>
      <div>
        <div className="flex items-center gap-2 mb-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">Trigger words</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-neutral-800 text-neutral-400">Optional</span>
        </div>
        <WordsInput words={tag.keywords} onChange={(keywords) => save({ keywords })} />
        <p className="mt-2 text-xs text-neutral-500">Notes with #{tag.name} or these words file here.</p>
        <button
          className="mt-2 text-xs font-bold px-3 py-1.5 rounded-lg border border-neutral-700 text-neutral-300 disabled:opacity-50"
          disabled={running}
          onClick={async () => {
            setRunning(true)
            const n = await retag(tag, tags)
            setRunning(false)
            toast(n ? `Tagged ${n} older note${n === 1 ? '' : 's'}.` : 'No older notes matched.')
            onChanged()
          }}
        >
          {running ? 'Checking old notes…' : 'Re-run on old notes'}
        </button>
      </div>
      <div className="pt-1">
        {confirm ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-neutral-400">Delete #{tag.name}? Notes stay; only the tag goes.</span>
            <button className="text-xs px-3 py-2 rounded-lg border border-neutral-700 text-neutral-300" onClick={() => setConfirm(false)}>
              Keep it
            </button>
            <button
              className="text-xs font-bold text-red-400 border border-red-500/30 rounded-lg px-3 py-2"
              onClick={async () => {
                await supabase.from('tags').delete().eq('id', tag.id)
                onChanged()
                onBack()
              }}
            >
              Delete #{tag.name}
            </button>
          </div>
        ) : (
          <button className="text-xs font-bold text-red-400 border border-red-500/30 rounded-lg px-3 py-2" onClick={() => setConfirm(true)}>
            Delete #{tag.name}
          </button>
        )}
      </div>
      <div className="text-xs text-neutral-600">
        {tag.keywords.length} word{tag.keywords.length === 1 ? '' : 's'} · {childCount} subtag{childCount === 1 ? '' : 's'}
      </div>
    </div>
  )
}

export function TagPanel({ mode, onClose, onChanged }: { mode: 'add' | 'edit'; onClose: () => void; onChanged: () => void }) {
  const { tags } = useDash()
  const { profile } = useProfile()
  const [pick, setPick] = useState<string | null>(null)
  const [help, setHelp] = useState(false)
  const [banner, setBanner] = useState('')
  const picked = useMemo(() => tags.find((t) => t.id === pick) ?? null, [tags, pick])
  const ordered = sortTags(tags, profile?.tag_order ?? 'created')

  return (
    <div className="rounded-2xl border border-neutral-800 bg-neutral-950 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-neutral-300">{mode === 'add' ? 'Add Tag' : picked ? `Edit #${picked.name}` : 'Select tag to edit'}</span>
          <button className="w-5 h-5 rounded-full border border-neutral-700 text-neutral-400 flex items-center justify-center" onClick={() => setHelp(!help)} aria-label="How tags work">
            <HelpCircle size={11} />
          </button>
        </div>
        <button
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-neutral-700 text-neutral-400 hover:text-white hover:border-neutral-500 text-xs"
          onClick={onClose}
        >
          <X size={12} /> Close
        </button>
      </div>
      {help && (
        <div className="px-4 py-3 text-xs text-neutral-400 border-b border-neutral-800 space-y-1">
          <p>Put #anything in a text and the note is filed under that tag. New #words make new tags.</p>
          <p>Trigger words file notes without the #: add "milk" to #GROCERIES and "buy milk" lands there.</p>
          <p>Subtags sit under a main tag. Picking the main tag shows both.</p>
        </div>
      )}
      {banner && (
        <div className="px-4 py-2 bg-emerald-500/10 border-b border-emerald-500/20">
          <span className="text-xs font-semibold text-emerald-400">{banner}</span>
        </div>
      )}
      <div className="px-4 sm:px-5 py-4">
        {mode === 'add' ? (
          <AddTag
            onCreated={() => {
              onChanged()
              setBanner('Tag saved.')
              setTimeout(() => setBanner(''), 2000)
            }}
            onFinish={onClose}
          />
        ) : picked ? (
          <TagEditor tag={picked} onBack={() => setPick(null)} onChanged={onChanged} />
        ) : (
          <div className="flex flex-wrap gap-2">
            {ordered.map((t) => (
              <button key={t.id} className={`${CHIP} ${tagClasses(t.color)} hover:opacity-80`} onClick={() => setPick(t.id)}>
                {t.parent_tag_id ? '↳ ' : ''}#{t.name}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
