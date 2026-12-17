// Bottom sheet (ui-spec §5.1). Slides up on phones; centered, max 720px, from 700px wide.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useProfile } from '../lib/profile'

interface SheetProps {
  open: boolean
  onClose: () => void
  label: string
  /** Fraction of the viewport height (default: fit content, max 92vh). */
  height?: number
  headerLead?: ReactNode
  headerActions?: ReactNode
  children: ReactNode
  footer?: ReactNode
}

export function Sheet({ open, onClose, label, height, headerLead, headerActions, children, footer }: SheetProps) {
  const { lookClass, profile } = useProfile()
  const [mounted, setMounted] = useState(open)
  const [leaving, setLeaving] = useState(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (open) {
      setMounted(true)
      setLeaving(false)
    } else if (mounted) {
      setLeaving(true)
      const t = setTimeout(() => setMounted(false), 260)
      return () => clearTimeout(t)
    }
  }, [open, mounted])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) closeRef.current()
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) closeRef.current()
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [open])

  if (!mounted) return null
  const look = profile?.ui_theme === 'ink' ? (profile.ink_shade === 'dark' ? 'ink-dark' : 'ink') : profile?.theme === 'light' ? 'light' : 'dark'

  return createPortal(
    <div className={`sheet-root ${lookClass} ${leaving ? 'is-leaving' : ''}`} data-look={look} role="dialog" aria-modal="true" aria-label={label}>
      <div className="sheet-backdrop-el" onClick={() => closeRef.current()} />
      <div className="sheet-panel-el" style={height ? { height: `${Math.round(height * 100)}vh` } : undefined}>
        <div className="sheet-grip" aria-hidden />
        <div className="sheet-head">
          <div className="flex items-start gap-3">
            <div className="flex-1 min-w-0">{headerLead}</div>
            <div className="flex items-center gap-2 shrink-0">
              {headerActions}
              <button className="sheet-x" onClick={() => closeRef.current()} aria-label="Close">
                <X size={18} strokeWidth={2.4} />
              </button>
            </div>
          </div>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  )
}
