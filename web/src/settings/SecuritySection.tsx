// Account › Security (ui-spec §5.7, behavior-spec §3.3, §5.6): change password, delete account.
import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Lock, TriangleAlert, UserX } from 'lucide-react'
import { callFunction, supabase } from '../lib/supabase'
import { DangerBtn, ExpandRow, GhostBtn, Group, Notice, PrimaryBtn, TextInput } from './ui'

function ChangePassword() {
  const [pw, setPw] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ok, setOk] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    setOk(false)
    if (pw.length < 6) return setError('Use at least 6 characters.')
    if (pw !== again) return setError('The two passwords don\'t match.')
    setBusy(true)
    setError('')
    const { error: err } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (err) return setError(err.message)
    setPw('')
    setAgain('')
    setOk(true)
  }

  return (
    <form onSubmit={save} className="space-y-3">
      <TextInput label="New Password" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} />
      <TextInput label="Confirm Password" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      <p className="text-[11px] text-neutral-500">At least 6 characters</p>
      <Notice tone="error">{error}</Notice>
      {ok && <Notice tone="ok">Password saved. Use it next time you sign in.</Notice>}
      <PrimaryBtn type="submit" disabled={busy || !pw || !again}>
        {busy ? 'Saving…' : 'Save Password'}
      </PrimaryBtn>
    </form>
  )
}

interface Counts {
  notes: number
  reminders: number
  tags: number
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`

function DeleteAccount() {
  const navigate = useNavigate()
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [counts, setCounts] = useState<Counts | null>(null)
  const [countError, setCountError] = useState(false)
  const [typed, setTyped] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function openWarning() {
    setStep(2)
    setCountError(false)
    const head = { count: 'exact' as const, head: true }
    const [n, r, t] = await Promise.all([
      supabase.from('messages').select('id', head),
      supabase.from('reminders').select('id', head),
      supabase.from('tags').select('id', head),
    ])
    if (n.error || r.error || t.error) setCountError(true)
    else setCounts({ notes: n.count ?? 0, reminders: r.count ?? 0, tags: t.count ?? 0 })
  }

  async function destroy(e: FormEvent) {
    e.preventDefault()
    if (typed !== 'DELETE' || !password || busy) return
    setBusy(true)
    setError('')
    try {
      const res = await callFunction<{ ok?: boolean; error?: string }>('delete-account', { confirm: 'DELETE', password })
      if (res.ok && res.data?.ok !== false && !res.data?.error) {
        try {
          for (const k of Object.keys(localStorage)) if (k.startsWith('app:') || k.startsWith('app.')) localStorage.removeItem(k)
        } catch {
          /* storage blocked: nothing to clear */
        }
        await supabase.auth.signOut({ scope: 'local' })
        navigate('/', { replace: true })
        return
      }
      const code = res.data?.error
      setError(
        code === 'wrong_password'
          ? 'That password isn\'t right.'
          : code === 'rate_limited'
            ? 'Too many tries. Wait a few minutes, then try again.'
            : res.status === 404
              ? 'Account deletion isn\'t set up on this server yet.'
              : code && code !== 'internal server error'
                ? `Couldn't delete the account: ${code}`
                : 'Couldn\'t delete the account right now. Try again later.',
      )
    } catch {
      setError('Couldn\'t reach the server. Check your connection and try again.')
    }
    setBusy(false)
  }

  return (
    <div className="danger-card rounded-2xl border border-red-500/30 bg-red-500/[0.06] p-4">
      {step === 1 && (
        <div className="flex items-center gap-3.5">
          <span className="w-9 h-9 shrink-0 rounded-xl bg-red-500/10 text-red-400 text-danger flex items-center justify-center">
            <UserX size={16} strokeWidth={2.2} />
          </span>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold text-white">Delete Account</div>
            <div className="text-xs text-neutral-500 mt-0.5">Erase your account and everything in it from this server.</div>
          </div>
          <button
            type="button"
            onClick={openWarning}
            className="text-danger shrink-0 text-xs font-bold text-red-400 border border-red-500/30 rounded-lg px-3 py-2 hover:bg-red-500/10 transition-colors"
          >
            Delete Account
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-4 account-enter">
          <div className="flex items-start gap-3">
            <TriangleAlert size={18} className="text-red-400 text-danger shrink-0 mt-0.5" />
            <div className="text-sm text-neutral-300 leading-relaxed">
              {counts ? (
                <>
                  This erases <span className="text-white font-bold">{plural(counts.notes, 'note', 'notes')}</span>,{' '}
                  <span className="text-white font-bold">{plural(counts.reminders, 'reminder', 'reminders')}</span> and{' '}
                  <span className="text-white font-bold">{plural(counts.tags, 'tag', 'tags')}</span>, plus your phone numbers and photos. It can't be undone.
                </>
              ) : countError ? (
                'This erases every note, reminder and tag in your account, plus your phone numbers and photos. It can\'t be undone.'
              ) : (
                'Counting what will be erased…'
              )}
            </div>
          </div>
          <button type="button" onClick={() => navigate('/account/data')} className="text-xs font-bold text-white underline underline-offset-2">
            Export my notes first
          </button>
          <div className="flex flex-wrap gap-2">
            <GhostBtn type="button" onClick={() => setStep(1)}>
              Keep my account
            </GhostBtn>
            <DangerBtn type="button" onClick={() => setStep(3)}>
              Delete Account
            </DangerBtn>
          </div>
        </div>
      )}

      {step === 3 && (
        <form onSubmit={destroy} className="space-y-3 account-enter">
          <p className="text-sm text-neutral-300 leading-relaxed">To confirm, type DELETE and enter your password.</p>
          <TextInput
            label="Type DELETE"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="DELETE"
            className="font-mono tracking-widest"
          />
          <TextInput label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <Notice tone="error">{error}</Notice>
          <div className="flex flex-wrap gap-2">
            <GhostBtn type="button" onClick={() => setStep(1)} disabled={busy}>
              Cancel
            </GhostBtn>
            <DangerBtn type="submit" disabled={typed !== 'DELETE' || !password || busy}>
              {busy ? 'Deleting…' : 'Delete my account forever'}
            </DangerBtn>
          </div>
        </form>
      )}
    </div>
  )
}

export default function SecuritySection() {
  return (
    <div>
      <Group title="Password">
        <ExpandRow icon={Lock} title="Change Password">
          <ChangePassword />
        </ExpandRow>
      </Group>
      <section className="mb-7">
        <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2 px-1">Danger zone</h3>
        <DeleteAccount />
      </section>
    </div>
  )
}
