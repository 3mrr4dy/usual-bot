/** What helps when a push doesn't show: how far a test got, choices the gateway hasn't taken, and the usual reasons. */
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SettingsActions, SettingsNote } from '@/features/settings/parts'
import type { TestProgress } from '@/model/notifications/PushDevice'

const testWords: Record<TestProgress, string> = {
  sending: 'Asking your gateway to send it…',
  sent: 'Your gateway sent it. Waiting for this browser to get it…',
  arrived: 'It reached this browser. If you didn’t see it, your system’s notification settings or Focus is hiding it.',
  late: 'Your gateway sent it, but this browser hasn’t confirmed it yet. Check this device’s connection, reload this page and try again. A VPN or firewall can also block the browser’s push service.'
}

export function TestResult({ progress }: { progress: TestProgress | null }) {
  // Always there, so a screen reader hears each step.
  return (
    <div role="status">
      {progress && <SettingsNote tone={progress === 'late' ? 'ink' : 'secondary'}>{testWords[progress]}</SettingsNote>}
    </div>
  )
}

export function ChoicesWaiting({ offline, busy, onRetry }: { offline: boolean; busy: boolean; onRetry: () => void }) {
  return (
    <>
      <SettingsNote tone="ink" role="status">
        {`Your gateway doesn’t have your latest choices yet. Until it does, notifications follow the earlier ones, previews included.${offline ? ' They’re sent once it’s back.' : ''}`}
      </SettingsNote>
      {!offline && (
        <SettingsActions>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onRetry}>
            Try Again
          </Button>
        </SettingsActions>
      )}
    </>
  )
}

/** `routesSessions`: the gateway's plugin says which Session a push is about. */
export function Troubleshooting({ routesSessions }: { routesSessions: boolean }) {
  return (
    <details className="group/help overflow-hidden rounded-b-xl">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3.5 py-2 text-[14px] text-ink outline-none hover:bg-selection focus-visible:bg-selection [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">Not getting them?</span>
        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink group-open/help:rotate-90 rtl:-scale-x-100" />
      </summary>
      <ul className="flex list-disc flex-col gap-1.5 ps-8 pe-3.5 pb-3 text-[13px] leading-snug text-secondary-ink">
        <li>On a computer, the browser itself has to be running, even with no Usual Bot tab. What it misses waits up to a day.</li>
        <li>Your gateway’s computer has to be on and online.</li>
        <li>Your system has to allow notifications from this browser, and Focus can hold them back.</li>
        <li>A Bot or room that’s muted below stays quiet.</li>
        {!routesSessions && <li>Your gateway’s plugin can’t say which Session a reply is from. While Usual Bot is closed, it comes under the Bot’s name and opens that Bot’s chat.</li>}
      </ul>
    </details>
  )
}
