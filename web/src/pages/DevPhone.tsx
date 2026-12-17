// Fake phone: test texting without Twilio. Messages go through the exact same
// code path a real text would. Only shown when VITE_DEV_PHONE=true.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUp } from 'lucide-react'
import { APP_NAME } from '../lib/brand'
import { FUNCTIONS_URL, SUPABASE_KEY } from '../lib/supabase'

interface Bubble {
  dir: 'in' | 'out'
  body: string
  at: string
}

const pretty = (p: string) => {
  const m = p.match(/^\+1(\d{3})(\d{3})(\d{4})$/)
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : p
}

export default function DevPhone() {
  const [phone, setPhone] = useState(() => localStorage.getItem('app:devPhone') ?? '+15551234567')
  const [appNumber, setAppNumber] = useState('')
  const [thread, setThread] = useState<Bubble[]>([])
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [channel, setChannel] = useState<'sms' | 'whatsapp'>('sms')
  const bottom = useRef<HTMLDivElement>(null)

  async function load() {
    const res = await fetch(`${FUNCTIONS_URL}/dev-phone?phone=${encodeURIComponent(phone)}`, {
      headers: { apikey: SUPABASE_KEY },
    })
    if (!res.ok) return
    const data = await res.json()
    setAppNumber(data.appNumber)
    setThread(data.thread)
  }

  useEffect(() => {
    localStorage.setItem('app:devPhone', phone)
    load()
    const t = setInterval(load, 2000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone])

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [thread.length])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (!text.trim() || sending) return
    setSending(true)
    const body = text
    setText('')
    setThread((t) => [...t, { dir: 'in', body, at: new Date().toISOString() }])
    await fetch(`${FUNCTIONS_URL}/dev-phone`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: phone, body, channel }),
    })
    setSending(false)
    load()
  }

  return (
    <div className="min-h-screen bg-neutral-950 text-white flex flex-col items-center py-8 px-4" style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", Helvetica, Arial, sans-serif', fontWeight: 400 }}>
      <div className="w-full max-w-sm mb-4 text-center space-y-2">
        <p className="text-xs uppercase tracking-[0.2em] text-amber-400">Fake phone · testing only</p>
        <p className="text-sm text-neutral-400">
          Sends texts through the same path Twilio will use. Open your <Link to="/" className="underline text-white">dashboard</Link> in another tab to watch notes arrive.
        </p>
        <label className="flex items-center justify-center gap-2 text-sm">
          <span className="text-neutral-500">This phone is</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/[^\d+]/g, ''))}
            className="w-40 px-2 py-1 rounded-lg border border-neutral-700 bg-neutral-900 text-white text-center outline-none focus:border-neutral-500"
          />
        </label>
        <div className="flex justify-center gap-2 text-xs">
          {(['sms', 'whatsapp'] as const).map((c) => (
            <button
              key={c}
              onClick={() => setChannel(c)}
              className={`px-3 py-1 rounded-full border ${channel === c ? 'border-white text-white' : 'border-neutral-700 text-neutral-500'}`}
            >
              {c === 'sms' ? 'SMS' : 'WhatsApp'}
            </button>
          ))}
        </div>
      </div>

      <div className="w-full max-w-sm h-[640px] rounded-[44px] border-[10px] border-neutral-800 bg-black flex flex-col overflow-hidden shadow-2xl">
        <div className="pt-5 pb-3 border-b border-neutral-900 text-center">
          <div className="mx-auto w-10 h-10 rounded-full bg-neutral-700 flex items-center justify-center text-lg">#</div>
          <p className="mt-1 text-xs text-neutral-300">{APP_NAME}</p>
          <p className="text-[11px] text-neutral-500">{appNumber ? pretty(appNumber) : '…'}</p>
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1.5">
          {thread.length === 0 && (
            <p className="text-center text-xs text-neutral-600 mt-10 px-6">
              Connect this number in your dashboard (Account › Phone numbers), then text anything. Try “call the vet tomorrow #home”.
            </p>
          )}
          {thread.map((m, i) => (
            <div key={i} className={`flex ${m.dir === 'in' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[78%] px-3.5 py-2 rounded-[18px] text-[15px] leading-snug whitespace-pre-wrap break-words ${
                  m.dir === 'in' ? (channel === 'whatsapp' ? 'bg-green-600' : 'bg-blue-500') + ' text-white' : 'bg-neutral-800 text-neutral-100'
                }`}
              >
                {m.body}
              </div>
            </div>
          ))}
          <div ref={bottom} />
        </div>
        <form onSubmit={send} className="p-2.5 border-t border-neutral-900 flex items-end gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) send(e)
            }}
            rows={1}
            placeholder="Text Message"
            className="flex-1 resize-none max-h-32 px-3.5 py-2 rounded-[20px] border border-neutral-700 bg-black text-[15px] text-white placeholder-neutral-600 outline-none"
          />
          <button
            disabled={!text.trim() || sending}
            aria-label="Send"
            className="w-8 h-8 mb-0.5 rounded-full bg-blue-500 text-white flex items-center justify-center disabled:opacity-40"
          >
            <ArrowUp size={18} strokeWidth={2.5} />
          </button>
        </form>
      </div>
      <p className="mt-3 text-xs text-neutral-600">Shift+Enter for a new line (lists use one item per line).</p>
    </div>
  )
}
