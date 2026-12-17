// Account › Support: a short guide to what you can text.
import { Bell, Hash, ListChecks, MessageSquareText, Pin, Search } from 'lucide-react'
import { APP_NAME } from '../lib/brand'
import { Group, StaticRow, prettyPhone } from './ui'

const INBOUND = (import.meta.env.VITE_INBOUND_NUMBER as string | undefined)?.trim() ?? ''

const Ex = ({ children }: { children: string }) => (
  <code className="font-mono text-[11px] text-neutral-200 bg-neutral-800 rounded px-1.5 py-0.5 whitespace-nowrap">{children}</code>
)

export default function SupportSection() {
  return (
    <div>
      <Group title="How it works">
        <StaticRow
          icon={MessageSquareText}
          title="Text a note"
          sub={
            <>
              Text anything to {INBOUND ? <span className="text-neutral-300 font-bold">{prettyPhone(INBOUND)}</span> : `your ${APP_NAME} number`}. It shows up
              in your notes a moment later. Links and long texts work too.
            </>
          }
        />
        <StaticRow
          icon={Hash}
          title="#tags"
          sub={
            <>
              Put a #word anywhere, like <Ex>new tires #car</Ex>. The tag is made the first time you use it, and the note is filed under it.
            </>
          }
        />
        <StaticRow
          icon={ListChecks}
          title="Lists"
          sub={
            <>
              Text <Ex>#createlist #groceries</Ex> with one item per line to start a list. Later, <Ex>#groceries eggs</Ex> adds an item to it.
            </>
          }
        />
        <StaticRow
          icon={Bell}
          title="Reminders"
          sub={
            <>
              Start with "remind me": <Ex>remind me tomorrow at 9am to call the bank</Ex>. You get a text at that time. Add{' '}
              <Ex>every Monday</Ex> to repeat it.
            </>
          }
        />
        <StaticRow
          icon={Pin}
          title="#pin"
          sub={
            <>
              Add <Ex>#pin</Ex> to a text to keep that note at the top of your feed.
            </>
          }
        />
        <StaticRow
          icon={Search}
          title="Find it later"
          sub="Search any word, or tap a tag on the dashboard. Every note stays until you archive or delete it."
        />
      </Group>
      <p className="text-xs text-neutral-500 leading-relaxed px-1">
        This copy of {APP_NAME} runs on a server you or someone you know set up. If texts stop arriving, that person can check the server's function
        logs.
      </p>
    </div>
  )
}
