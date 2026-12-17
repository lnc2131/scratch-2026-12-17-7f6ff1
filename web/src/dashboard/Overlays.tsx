// Image lightbox, link viewer and video player (ui-spec §5.14).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react'
import { videoKind } from '../lib/data'
import { domainOf } from '../lib/text'
import type { LinkPreview } from '../lib/types'
import { Sheet } from '../components/Sheet'

function useEscape(onClose: () => void) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [onClose])
}

export function Lightbox({ urls, index, onClose }: { urls: string[]; index: number; onClose: () => void }) {
  const [i, setI] = useState(index)
  const [zoom, setZoom] = useState(1)
  const startX = useRef<number | null>(null)
  useEscape(onClose)
  const go = (d: number) => {
    setZoom(1)
    setI((x) => (x + d + urls.length) % urls.length)
  }
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })
  return createPortal(
    <div
      className="fixed inset-0 z-[80] bg-black flex items-center justify-center"
      onClick={onClose}
      onPointerDown={(e) => (startX.current = e.clientX)}
      onPointerUp={(e) => {
        if (startX.current === null) return
        const dx = e.clientX - startX.current
        startX.current = null
        if (Math.abs(dx) > 40 && urls.length > 1) go(dx < 0 ? 1 : -1)
      }}
    >
      <img
        src={urls[i]}
        alt=""
        className="max-w-full max-h-full object-contain transition-transform duration-200 select-none"
        style={{ transform: `scale(${zoom})`, cursor: zoom > 1 ? 'zoom-out' : 'zoom-in' }}
        draggable={false}
        onClick={(e) => {
          e.stopPropagation()
          setZoom((z) => (z > 1 ? 1 : 2))
        }}
      />
      <button className="absolute top-4 right-4 w-10 h-10 rounded-full bg-neutral-800/80 border border-neutral-700 text-white flex items-center justify-center" onClick={onClose} aria-label="Close">
        <X size={18} />
      </button>
      {urls.length > 1 && (
        <>
          <button
            className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-neutral-800/80 border border-neutral-700 text-white flex items-center justify-center"
            onClick={(e) => {
              e.stopPropagation()
              go(-1)
            }}
            aria-label="Previous"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-neutral-800/80 border border-neutral-700 text-white flex items-center justify-center"
            onClick={(e) => {
              e.stopPropagation()
              go(1)
            }}
            aria-label="Next"
          >
            <ChevronRight size={18} />
          </button>
        </>
      )}
      <div className="absolute bottom-5 left-1/2 -translate-x-1/2 text-xs text-neutral-400 flex gap-3">
        {urls.length > 1 && (
          <span>
            {i + 1} / {urls.length}
          </span>
        )}
        <span>{Math.round(zoom * 100)}%</span>
      </div>
    </div>,
    document.body,
  )
}

export function LinkViewer({ url, preview, onClose }: { url: string; preview?: LinkPreview; onClose: () => void }) {
  const domain = domainOf(url)
  const lead = (
    <div className="min-w-0">
      <div className="text-base font-bold truncate" style={{ color: 'var(--n-fg)' }}>
        {preview?.title || domain}
      </div>
      <div className="text-xs truncate" style={{ color: 'var(--n-dim)' }}>
        {preview?.site_name || domain}
      </div>
    </div>
  )
  const actions = (
    <a href={url} target="_blank" rel="noreferrer noopener" className="top-btn">
      <ExternalLink size={15} /> Open site
    </a>
  )
  return (
    <Sheet open onClose={onClose} label="Link" height={0.9} headerLead={lead} headerActions={actions}>
      <div className="space-y-4 pb-4">
        {preview?.image && <img src={preview.image} alt="" className="w-full max-h-72 object-cover rounded-xl" referrerPolicy="no-referrer" />}
        {preview?.description && <p className="text-sm leading-relaxed text-neutral-300">{preview.description}</p>}
        <iframe src={url} title={preview?.title || domain} className="w-full h-[60vh] rounded-xl border border-neutral-800 bg-white" sandbox="allow-scripts allow-same-origin allow-popups" referrerPolicy="no-referrer" />
        <p className="text-xs text-neutral-500">Some sites refuse to show inside other pages. If it stays blank, use Open site.</p>
      </div>
    </Sheet>
  )
}

function embedUrl(url: string): { src: string; tall: boolean } | null {
  const kind = videoKind(url)
  try {
    const u = new URL(url)
    if (kind === 'youtube') {
      const id = u.hostname.includes('youtu.be') ? u.pathname.slice(1) : (u.searchParams.get('v') ?? u.pathname.split('/shorts/')[1]?.split('/')[0])
      if (id) return { src: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`, tall: u.pathname.includes('/shorts/') }
    }
    if (kind === 'vimeo') {
      const id = u.pathname.split('/').find((p) => /^\d+$/.test(p))
      if (id) return { src: `https://player.vimeo.com/video/${id}?autoplay=1`, tall: false }
    }
    if (kind === 'tiktok') {
      const id = u.pathname.match(/video\/(\d+)/)?.[1]
      if (id) return { src: `https://www.tiktok.com/embed/v2/${id}`, tall: true }
    }
    if (kind === 'instagram') {
      const code = u.pathname.match(/\/(reel|reels|p)\/([^/]+)/)?.[2]
      if (code) return { src: `https://www.instagram.com/reel/${code}/embed`, tall: true }
    }
  } catch {
    return null
  }
  return null
}

export function VideoPlayer({ url, onClose }: { url: string; onClose: () => void }) {
  useEscape(onClose)
  const e = embedUrl(url)
  return createPortal(
    <div className="fixed inset-0 z-[80] bg-black/90 flex items-center justify-center p-4" onClick={onClose}>
      <div className={`relative w-full ${e?.tall ? 'max-w-sm aspect-[9/16]' : 'max-w-4xl aspect-video'}`} onClick={(ev) => ev.stopPropagation()}>
        {e ? (
          <iframe src={e.src} title="Video" className="w-full h-full rounded-xl bg-black" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
        ) : (
          <div className="w-full h-full rounded-xl bg-neutral-900 flex flex-col items-center justify-center gap-3 text-neutral-300">
            <p>This video can't play here.</p>
            <a href={url} target="_blank" rel="noreferrer" className="underline">
              Open it on {domainOf(url)}
            </a>
          </div>
        )}
        <button className="absolute -top-12 right-0 w-10 h-10 rounded-full bg-neutral-800/80 border border-neutral-700 text-white flex items-center justify-center" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>
    </div>,
    document.body,
  )
}
