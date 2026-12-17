import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { APP_NAME } from '../lib/brand'

export function AuthShell({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="min-h-screen bg-black text-white flex flex-col">
      <header className="flex items-center justify-between px-6 py-5">
        <Link to="/" className="text-sm text-neutral-400 hover:text-white">Back</Link>
        <Link to="/" className="font-display text-xl">{APP_NAME}</Link>
        <span className="w-10" />
      </header>
      <main className="flex-1 flex items-start sm:items-center justify-center px-5 pb-16">
        <div className="w-full max-w-md rounded-2xl border border-neutral-800 bg-neutral-950 p-6 sm:p-8">
          <h1 className="text-[11px] uppercase tracking-[0.2em] text-neutral-400 mb-6">{title}</h1>
          {children}
        </div>
      </main>
      {footer && <div className="pb-10 text-center text-sm text-neutral-500">{footer}</div>}
    </div>
  )
}

export function Field(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const { label, ...rest } = props
  return (
    <label className="block">
      <span className="block text-[11px] uppercase tracking-[0.18em] text-neutral-500 mb-1.5">{label}</span>
      <input
        {...rest}
        className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-800 bg-neutral-900 text-white placeholder-neutral-600 text-sm outline-none focus:border-neutral-600"
      />
    </label>
  )
}

export function PrimaryButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`w-full py-3 rounded-xl bg-white text-black text-sm font-bold hover:bg-neutral-200 active:scale-[0.98] disabled:opacity-50 transition-all ${props.className ?? ''}`}
    />
  )
}

export const ErrorText = ({ children }: { children: ReactNode }) =>
  children ? <p className="text-sm text-red-400">{children}</p> : null
