// Account › Email Addresses (ui-spec §5.6). Changing the email is confirmed from the inbox.
import { useState, type FormEvent } from 'react'
import { Mail } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { GhostBtn, Group, Notice, PrimaryBtn, SmallBtn, StaticRow, TextInput } from './ui'

export default function EmailSection() {
  const { session } = useAuth()
  const user = session?.user
  const current = user?.email ?? ''
  const pending = user?.new_email ?? ''
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sentTo, setSentTo] = useState('')

  async function save(e: FormEvent) {
    e.preventDefault()
    const next = value.trim().toLowerCase()
    if (!next) return
    if (next === current.toLowerCase()) return setError('That is already your email.')
    setBusy(true)
    setError('')
    const { error: err } = await supabase.auth.updateUser({ email: next }, { emailRedirectTo: `${window.location.origin}/account/email` })
    setBusy(false)
    if (err) return setError(err.message)
    setSentTo(next)
    setEditing(false)
    setValue('')
  }

  return (
    <div>
      <Group title="Your email">
        <StaticRow
          icon={Mail}
          title={<span className="break-all">{current || 'No email on file'}</span>}
          sub="You sign in with this address. Password resets go here."
          right={
            !editing && (
              <SmallBtn
                onClick={() => {
                  setEditing(true)
                  setError('')
                  setSentTo('')
                }}
              >
                Change
              </SmallBtn>
            )
          }
        />
        {editing && (
          <form onSubmit={save} className="px-4 pb-4 pt-1 space-y-3 account-enter">
            <TextInput
              label="New Email"
              type="email"
              autoComplete="email"
              autoFocus
              required
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="you@example.com"
            />
            <Notice tone="error">{error}</Notice>
            <div className="flex items-center gap-2">
              <PrimaryBtn type="submit" disabled={busy || !value.trim()}>
                {busy ? 'Saving…' : 'Save Email'}
              </PrimaryBtn>
              <GhostBtn type="button" onClick={() => setEditing(false)} disabled={busy}>
                Cancel
              </GhostBtn>
            </div>
          </form>
        )}
      </Group>

      {sentTo ? (
        <Notice tone="ok">
          Almost done. Open the link we sent to {sentTo} to confirm. If a link also arrives at {current}, open that one too. Until then, keep signing in
          with {current}.
        </Notice>
      ) : (
        pending && (
          <Notice tone="info">
            Waiting for you to confirm {pending}. Open the link in that inbox to finish the change.
          </Notice>
        )
      )}
    </div>
  )
}
