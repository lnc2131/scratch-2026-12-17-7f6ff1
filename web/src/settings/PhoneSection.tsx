// Account › Phone Numbers (ui-spec §5.5, behavior-spec §5.8–§5.9).
// Verification goes through the `phone-verify` Edge Function: send → check (or remove).
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { MessageSquareText, Plus, Smartphone, UserRound, X } from 'lucide-react'
import { APP_NAME } from '../lib/brand'
import { useProfile } from '../lib/profile'
import { DEV_PHONE, callFunction, supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'
import { CopyButton, GhostBtn, Group, Notice, PrimaryBtn, SectionSkeleton, SmallBtn, StaticRow, TextInput, inputClass, prettyPhone } from './ui'

interface ExtraPhone {
  id: string
  phone: string
  name: string | null
  verified: boolean
}

type Kind = 'primary' | 'additional'

const INBOUND = (import.meta.env.VITE_INBOUND_NUMBER as string | undefined)?.trim() ?? ''

function phoneError(code: string | undefined, status: number): string {
  switch (code) {
    case 'invalid_phone':
      return 'That number doesn\'t look complete. Include the area code, or start with + and the country code.'
    case 'phone_taken':
      return 'That number is already connected to another account.'
    case 'wait_30s':
      return 'A code was just sent. Wait 30 seconds before asking for another.'
    case 'code_expired':
      return 'That code has expired. Send a new one.'
    case 'too_many_attempts':
      return 'Too many wrong tries. Send a new code and try again.'
    case 'wrong_code':
      return 'That code isn\'t right. Check the text and try again.'
    case 'unauthorized':
      return 'You were signed out. Sign in again to continue.'
    case 'save_failed':
      return 'The code was right, but the number couldn\'t be saved. Try again.'
  }
  if (status === 404) return 'Phone verification isn\'t set up on this server yet.'
  return 'Something went wrong. Try again in a moment.'
}

type Res = { sent?: boolean; verified?: boolean; removed?: boolean; phone?: string; error?: string }

async function verifyCall(body: Record<string, unknown>): Promise<{ ok: true; data: Res } | { ok: false; message: string }> {
  try {
    const r = await callFunction<Res>('phone-verify', body)
    if (!r.ok || r.data?.error) return { ok: false, message: phoneError(r.data?.error, r.status) }
    return { ok: true, data: r.data }
  } catch {
    return { ok: false, message: 'Couldn\'t reach the server. Check your connection and try again.' }
  }
}

/** Number → 6-digit code → connected. */
function VerifyFlow({ kind, onDone, onCancel }: { kind: Kind; onDone: (phone: string) => void; onCancel: () => void }) {
  const [step, setStep] = useState<'number' | 'code' | 'done'>('number')
  const [raw, setRaw] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [wait, setWait] = useState(0)
  const codeRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (wait <= 0) return
    const t = setTimeout(() => setWait((w) => w - 1), 1000)
    return () => clearTimeout(t)
  }, [wait])

  useEffect(() => {
    if (step === 'code') codeRef.current?.focus()
  }, [step])

  async function send(e?: FormEvent) {
    e?.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const r = await verifyCall({ action: 'send', phone: step === 'code' ? phone : raw.trim(), kind, name: name.trim() || undefined })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    setPhone(r.data.phone ?? raw.trim())
    setCode('')
    setStep('code')
    setWait(30)
  }

  async function check(value: string) {
    if (busy || value.length !== 6) return
    setBusy(true)
    setError('')
    const r = await verifyCall({ action: 'check', phone, code: value, kind, name: name.trim() || undefined })
    setBusy(false)
    if (!r.ok) {
      setError(r.message)
      setCode('')
      codeRef.current?.focus()
      return
    }
    setStep('done')
    onDone(phone)
  }

  if (step === 'done')
    return (
      <div className="px-4 pb-4 pt-1 space-y-3 account-enter">
        <Notice tone="ok">
          Connected. Texts from {prettyPhone(phone)} now land in your notes{kind === 'additional' && name.trim() ? `, marked "${name.trim()}"` : ''}.
        </Notice>
        {INBOUND && (
          <p className="text-xs text-neutral-500 leading-relaxed">
            Save {prettyPhone(INBOUND)} in your contacts as "{APP_NAME}" so it's one tap away.
          </p>
        )}
        <PrimaryBtn type="button" onClick={onCancel}>
          Done
        </PrimaryBtn>
      </div>
    )

  if (step === 'code')
    return (
      <div className="px-4 pb-4 pt-1 space-y-3 account-enter">
        <p className="text-sm text-neutral-300 leading-relaxed">
          We texted a 6-digit code to <span className="text-white font-bold">{prettyPhone(phone)}</span>. Type it here.
        </p>
        <input
          ref={codeRef}
          value={code}
          onChange={(e) => {
            const v = e.target.value.replace(/\D/g, '').slice(0, 6)
            setCode(v)
            if (v.length === 6) check(v)
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          placeholder="000000"
          aria-label="6-digit code"
          disabled={busy}
          className={`${inputClass} text-center text-lg tracking-[0.25em] font-mono py-3`}
        />
        <Notice tone="error">{error}</Notice>
        <div className="flex flex-wrap items-center gap-2">
          <PrimaryBtn type="button" disabled={busy || code.length !== 6} onClick={() => check(code)}>
            {busy ? 'Checking…' : 'Verify'}
          </PrimaryBtn>
          <GhostBtn type="button" disabled={busy || wait > 0} onClick={() => send()}>
            {wait > 0 ? `Send again in ${wait}s` : 'Send a new code'}
          </GhostBtn>
          <button
            type="button"
            onClick={() => {
              setStep('number')
              setError('')
            }}
            className="ml-auto text-xs font-bold text-neutral-500 hover:text-white"
          >
            Use a different number
          </button>
        </div>
        {DEV_PHONE && (
          <p className="text-[11px] text-neutral-500 leading-relaxed border-t border-neutral-800 pt-3">
            Testing without Twilio? Open the fake phone at{' '}
            <a href="/dev/phone" target="_blank" rel="noreferrer" className="text-neutral-300 underline underline-offset-2 hover:text-white">
              /dev/phone
            </a>{' '}
            — the code arrives there.
          </p>
        )}
      </div>
    )

  return (
    <form onSubmit={send} className="px-4 pb-4 pt-1 space-y-3 account-enter">
      {kind === 'additional' && (
        <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Whose phone? e.g. Sam" maxLength={40} autoComplete="off" />
      )}
      <TextInput
        label="Phone number"
        type="tel"
        autoComplete="tel"
        inputMode="tel"
        required
        autoFocus
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        placeholder="(555) 123-4567 or +44 7700 900123"
      />
      <Notice tone="error">{error}</Notice>
      <div className="flex items-center gap-2">
        <PrimaryBtn type="submit" disabled={busy || raw.replace(/\D/g, '').length < 7}>
          {busy ? 'Sending…' : 'Text me a code'}
        </PrimaryBtn>
        <GhostBtn type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </GhostBtn>
      </div>
      <p className="text-[11px] text-neutral-500">US and Canada numbers can skip the +1.</p>
    </form>
  )
}

export default function PhoneSection() {
  const { profile, reload } = useProfile()
  const [extra, setExtra] = useState<ExtraPhone[] | null>(null)
  const [extraError, setExtraError] = useState('')
  const [flow, setFlow] = useState<Kind | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)

  const loadExtra = useCallback(async () => {
    const { data, error } = await supabase.from('additional_phones').select('id, phone, name, verified').order('created_at')
    if (error) setExtraError(error.message)
    else {
      setExtraError('')
      setExtra((data ?? []) as ExtraPhone[])
    }
  }, [])

  useEffect(() => {
    loadExtra()
  }, [loadExtra])

  if (!profile) return <SectionSkeleton />

  // The schema may expose either a boolean or a timestamp for the primary phone.
  const p = profile as Profile & { phone_verified_at?: string | null }
  const verified = !!profile.phone && (profile.phone_verified || !!p.phone_verified_at)

  async function remove(row: ExtraPhone) {
    setRemoving(true)
    const r = await verifyCall({ action: 'remove', phone: row.phone })
    setRemoving(false)
    setConfirmRemove(null)
    if (!r.ok) setExtraError(r.message)
    else setExtra((list) => (list ?? []).filter((x) => x.id !== row.id))
  }

  return (
    <div>
      <Group title="Your number">
        <StaticRow
          icon={Smartphone}
          title={profile.phone ? <span className="font-mono tracking-tight">{prettyPhone(profile.phone)}</span> : 'No phone connected'}
          sub={profile.phone ? 'Texts from this phone become notes. Reminders are texted here.' : 'Connect your phone to start texting notes.'}
          right={
            <div className="flex items-center gap-2">
              {verified && <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">Verified</span>}
              {flow !== 'primary' && (
                <SmallBtn onClick={() => setFlow('primary')}>{profile.phone ? 'Change' : 'Connect'}</SmallBtn>
              )}
            </div>
          }
        />
        {flow === 'primary' && (
          <VerifyFlow
            kind="primary"
            onDone={() => reload()}
            onCancel={() => setFlow(null)}
          />
        )}
      </Group>

      <Group title={`${APP_NAME} number`}>
        {INBOUND ? (
          <StaticRow
            icon={MessageSquareText}
            title={<span className="font-mono text-base tracking-tight">{prettyPhone(INBOUND)}</span>}
            sub="Text this number from your phone"
            right={<CopyButton text={INBOUND} />}
          />
        ) : (
          <StaticRow
            icon={MessageSquareText}
            title="Not set up yet"
            sub={
              <>
                Whoever runs this server sets the number in <code className="font-mono">VITE_INBOUND_NUMBER</code>.
              </>
            }
          />
        )}
      </Group>

      <section className="mb-7">
        <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-2 px-1">Additional numbers</h3>
        <p className="text-xs text-neutral-500 mb-3 px-1 leading-relaxed">
          Let a partner, a work phone or a family member text into the same notes. Their notes show the name you give them.
        </p>
        {extraError && (
          <div className="mb-3">
            <Notice tone="error">{extraError}</Notice>
          </div>
        )}
        {extra === null && !extraError && <div className="h-14 rounded-2xl border border-neutral-800 bg-neutral-950 animate-pulse mb-3" />}
        {extra && extra.length > 0 && (
          <div className="set-group rounded-2xl border border-neutral-800 bg-neutral-950 overflow-hidden divide-y divide-neutral-800 mb-3">
            {extra.map((row) => (
              <div key={row.id} className="flex items-center gap-3.5 px-4 py-3">
                <span className="w-9 h-9 shrink-0 rounded-xl bg-neutral-800 text-neutral-300 flex items-center justify-center">
                  <UserRound size={16} strokeWidth={2.2} />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-white truncate">{row.name || 'No name'}</div>
                  <div className="text-xs text-neutral-500 font-mono">{prettyPhone(row.phone)}</div>
                </div>
                {row.verified ? (
                  <span className="text-[11px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full">Verified</span>
                ) : (
                  <span className="text-[11px] font-bold text-neutral-400 bg-neutral-800 px-2 py-0.5 rounded-full">Not verified</span>
                )}
                {confirmRemove === row.id ? (
                  <span className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={removing}
                      onClick={() => remove(row)}
                      className="text-xs font-bold text-red-400 text-danger border border-red-500/30 rounded-lg px-2.5 py-1.5 disabled:opacity-50"
                    >
                      {removing ? 'Removing…' : 'Remove'}
                    </button>
                    <button type="button" onClick={() => setConfirmRemove(null)} className="text-xs font-bold text-neutral-500 hover:text-white px-1.5 py-1.5">
                      Keep
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    aria-label={`Remove ${row.name || prettyPhone(row.phone)}`}
                    onClick={() => setConfirmRemove(row.id)}
                    className="w-8 h-8 shrink-0 rounded-full flex items-center justify-center text-neutral-500 hover:text-white hover:bg-neutral-800 transition-colors"
                  >
                    <X size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {flow === 'additional' ? (
          <div className="set-group rounded-2xl border border-neutral-800 bg-neutral-950 overflow-hidden pt-3">
            <div className="px-4 pb-2 text-sm font-semibold text-white">Add a number</div>
            <VerifyFlow kind="additional" onDone={() => loadExtra()} onCancel={() => setFlow(null)} />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setFlow('additional')}
            className="w-full flex items-center justify-center gap-2 border border-dashed border-neutral-700 rounded-xl py-3 text-sm font-bold text-neutral-400 hover:text-white hover:border-neutral-500 transition-colors"
          >
            <Plus size={15} strokeWidth={2.4} /> Add a number
          </button>
        )}
      </section>
    </div>
  )
}
