// Account › Integrations: the personal capture link and text-back replies.
import { useState } from 'react'
import { Bookmark, MessageSquareReply, RefreshCw, Smartphone, SquareTerminal } from 'lucide-react'
import { useProfile } from '../lib/profile'
import { FUNCTIONS_URL, SUPABASE_KEY, supabase } from '../lib/supabase'
import { CopyButton, GhostBtn, Group, Notice, SectionSkeleton, StaticRow, Toggle } from './ui'

function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900 overflow-hidden">
      <div className="flex items-center justify-between gap-2 pl-3.5 pr-2 py-1.5 border-b border-neutral-800">
        <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">{label}</span>
        <CopyButton text={code} />
      </div>
      <pre className="px-3.5 py-3 text-[11px] leading-relaxed font-mono text-neutral-300 whitespace-pre-wrap break-all">{code}</pre>
    </div>
  )
}

export default function IntegrationsSection() {
  const { profile, update, reload } = useProfile()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  if (!profile) return <SectionSkeleton />

  const token = profile.capture_token || ''
  const url = `${FUNCTIONS_URL}/capture?token=${token}`
  const curl = `curl -X POST "${url}" \\\n  -H "apikey: ${SUPABASE_KEY}" \\\n  -H "Content-Type: text/plain" \\\n  -d "your note #tag"`
  const bookmarklet =
    `javascript:(()=>{fetch(${JSON.stringify(url)},{method:"POST",headers:{apikey:${JSON.stringify(SUPABASE_KEY)},"Content-Type":"text/plain"},` +
    `body:document.title+"\\n"+location.href}).then(r=>alert(r.ok?"Saved to your notes":"Couldn't save")).catch(()=>alert("Couldn't save"))})()`

  async function rotate() {
    setBusy(true)
    setNotice(null)
    const { error } = await supabase.rpc('rotate_capture_token')
    if (error) {
      setBusy(false)
      setNotice({ tone: 'error', text: `Couldn't make a new link: ${error.message}` })
      return
    }
    await reload()
    setBusy(false)
    setConfirm(false)
    setNotice({ tone: 'ok', text: 'New link ready. The old one no longer works, so update any shortcuts that used it.' })
  }

  async function setReply(on: boolean) {
    const e = await update({ reply_on_save: on })
    if (e) setNotice({ tone: 'error', text: `Couldn't save that change: ${e}` })
  }

  return (
    <div>
      <Group title="Capture link">
        <div className="p-4 space-y-4">
          <p className="text-sm text-neutral-300 leading-relaxed">
            Anything sent to this private link becomes a note, the same as a text. #tags, lists and "remind me" all work.
          </p>
          {token ? (
            <div className="rounded-xl border border-neutral-800 bg-neutral-900 p-3 flex items-start gap-3">
              <code className="flex-1 min-w-0 text-xs font-mono text-white break-all leading-relaxed">{url}</code>
              <CopyButton text={url} />
            </div>
          ) : (
            <Notice tone="info">You don't have a capture link yet. Use "Make a new link" below to create one.</Notice>
          )}
          <p className="text-xs text-neutral-500 leading-relaxed">
            Anyone who has this link can add notes to your account. Keep it to yourself. If it leaks, make a new one below.
          </p>
        </div>
        <StaticRow
          icon={Smartphone}
          title="iPhone Shortcuts"
          sub={'Add "Get Contents of URL" with this link, set Method to POST, and put the text in the Request Body as a "text" field. Then say "Hey Siri" plus the shortcut name.'}
        />
        {token && (
          <>
            <StaticRow
              icon={Bookmark}
              title="Browser bookmarklet"
              sub="Make a new bookmark and paste the code below as its address. Click it on any page to save the page title and link."
            />
            <div className="p-4 space-y-3">
              <CodeBlock label="Bookmarklet" code={bookmarklet} />
            </div>
            <StaticRow icon={SquareTerminal} title="curl and scripts" sub="Send plain text in the body. Handy for cron jobs, scripts and home automations." />
            <div className="p-4 space-y-3">
              <CodeBlock label="curl" code={curl} />
            </div>
          </>
        )}
        <div className="p-4 space-y-3">
          {confirm ? (
            <div className="space-y-3 account-enter">
              <p className="text-sm text-neutral-300 leading-relaxed">The current link stops working right away. Anything using it will need the new one.</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={rotate}
                  className="px-4 py-2.5 rounded-lg bg-white text-black text-sm font-bold active:scale-[0.98] disabled:opacity-50 transition-all"
                >
                  {busy ? 'Making a new link…' : 'Make a new link'}
                </button>
                <GhostBtn type="button" onClick={() => setConfirm(false)} disabled={busy}>
                  Keep this one
                </GhostBtn>
              </div>
            </div>
          ) : (
            <GhostBtn
              type="button"
              onClick={() => {
                setConfirm(true)
                setNotice(null)
              }}
              className="inline-flex items-center gap-2"
            >
              <RefreshCw size={14} strokeWidth={2.4} /> Make a new link
            </GhostBtn>
          )}
          {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
        </div>
      </Group>

      <Group title="Texting">
        <StaticRow
          icon={MessageSquareReply}
          title="Reply when I save a note"
          sub="Get a short text back each time a note is saved, so you know it arrived."
          right={<Toggle on={!!profile.reply_on_save} onChange={setReply} label="Reply when I save a note" />}
        />
      </Group>
    </div>
  )
}
