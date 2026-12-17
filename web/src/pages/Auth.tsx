import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { AuthShell, ErrorText, Field, PrimaryButton } from '../components/AuthShell'
import { supabase } from '../lib/supabase'

export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) setError(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message)
  }
  return (
    <AuthShell title="Sign in" footer={<>New here? <Link to="/signup" className="text-white underline">Create an account</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <Field label="Password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</PrimaryButton>
        <Link to="/reset" className="block text-center text-sm text-neutral-500 hover:text-white">Forgot password?</Link>
      </form>
    </AuthShell>
  )
}

export function Signup() {
  const [form, setForm] = useState({ first: '', last: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [checkEmail, setCheckEmail] = useState(false)
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value })
  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: {
        data: { first_name: form.first.trim(), last_name: form.last.trim() },
        emailRedirectTo: window.location.origin,
      },
    })
    setBusy(false)
    if (error) return setError(error.message)
    if (!data.session) setCheckEmail(true)
  }
  if (checkEmail)
    return (
      <AuthShell title="Check your email">
        <p className="text-sm text-neutral-300">We sent a link to {form.email}. Open it to finish creating your account.</p>
      </AuthShell>
    )
  return (
    <AuthShell title="Create your account" footer={<>Already have one? <Link to="/login" className="text-white underline">Sign in</Link></>}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name" autoComplete="given-name" value={form.first} onChange={set('first')} placeholder="First" />
          <Field label="Last name" autoComplete="family-name" value={form.last} onChange={set('last')} placeholder="Last" />
        </div>
        <Field label="Email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} placeholder="you@example.com" />
        <Field label="Create password" type="password" autoComplete="new-password" minLength={8} required value={form.password} onChange={set('password')} placeholder="At least 8 characters" />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton disabled={busy}>{busy ? 'Creating…' : 'Create account'}</PrimaryButton>
      </form>
    </AuthShell>
  )
}

export function ResetPassword() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/update-password`,
    })
    if (error) setError(error.message)
    else setSent(true)
  }
  return (
    <AuthShell title="Reset password">
      {sent ? (
        <p className="text-sm text-neutral-300">If {email} has an account, a reset link is on its way.</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          <ErrorText>{error}</ErrorText>
          <PrimaryButton>Send reset link</PrimaryButton>
        </form>
      )}
    </AuthShell>
  )
}

export function UpdatePassword() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const navigate = useNavigate()
  async function submit(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.updateUser({ password })
    if (error) setError(error.message)
    else navigate('/')
  }
  return (
    <AuthShell title="Choose a new password">
      <form onSubmit={submit} className="space-y-4">
        <Field label="New password" type="password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton>Save password</PrimaryButton>
      </form>
    </AuthShell>
  )
}
