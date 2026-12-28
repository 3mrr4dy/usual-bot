/**
 * Port of `ConnectionNotice` in UsualUI/Thread/LinkNotes.swift: above the message box, once the
 * gateway has been out of reach for 10 seconds, a strip says why and that what's shown is the chat as
 * last loaded, with Retry while there's a network. The draft stays in the box meanwhile.
 */
import { LoaderCircle, Wifi, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { errorWords } from '@/gateway/errors'
import { type LinkState, linkStripDelayMs } from '@/gateway/linkStatus'
import { cn } from '@/lib/utils'
import '@/components/stateMotion.css'

/** "Can't reach your gateway. This is Forge's chat as of 14:05." */
export function connectionNoticeText(state: Pick<LinkState, 'hasNetwork' | 'problem'>, subject: string, asOf: number | null, now = Date.now()): string {
  // The page reaches the gateway through our server: when the server is what's gone, say so.
  const problem = !state.hasNetwork ? 'No network.' : state.problem === errorWords.serverUnreachable ? 'Can’t reach the Usual Bot server.' : 'Can’t reach your gateway.'
  if (asOf === null) return `${problem} This is ${subject} as last loaded.`
  const date = new Date(asOf)
  const today = date.toDateString() === new Date(now).toDateString()
  const time = today ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return `${problem} This is ${subject} as of ${time}.`
}

/** What happens next: the link retries by itself, except once the gateway wants you signed in again. */
export function connectionNextText(state: Pick<LinkState, 'hasNetwork' | 'kind' | 'problem'>): string {
  if (!state.hasNetwork) return 'It reconnects once your network is back.'
  if (state.problem === errorWords.signInRequired) return errorWords.signInRequired
  return state.kind === 'connecting' ? 'Reconnecting now…' : 'It keeps trying by itself.'
}

/** Whether the strip shows: the gateway has been out of reach for 10 seconds. */
export function useConnectionNoticed(state: LinkState): boolean {
  const [shown, setShown] = useState(false)
  const since = state.offlineSince
  useEffect(() => {
    if (since === null) return setShown(false)
    const waited = Date.now() - since
    if (waited >= linkStripDelayMs) return setShown(true)
    setShown(false)
    const timer = setTimeout(() => setShown(true), linkStripDelayMs - waited)
    return () => clearTimeout(timer)
  }, [since])
  return shown && state.applies && !state.isOnline
}

export function ConnectionNotice({ state, subject, asOf, onRetry }: { state: LinkState; subject: string; asOf: number | null; onRetry: () => void }) {
  if (!useConnectionNoticed(state)) return null
  const connecting = state.hasNetwork && state.kind === 'connecting'
  const Icon = connecting ? LoaderCircle : state.hasNetwork ? Wifi : WifiOff
  return (
    <div role="status" className="state-in flex items-start gap-2.5 rounded-[18px] border border-border bg-floating py-2 pr-3 pl-3.5 shadow-float">
      <Icon className={cn('mt-0.5 size-3.5 shrink-0', connecting ? 'text-secondary-ink motion-safe:animate-spin' : 'text-needs-you-ink')} aria-hidden="true" />
      <div className="min-w-0 flex-1 text-[12.5px] leading-[1.45] [overflow-wrap:anywhere]">
        <p className="text-ink">{connectionNoticeText(state, subject, asOf)}</p>
        <p className="text-secondary-ink">{connectionNextText(state)}</p>
      </div>
      {state.hasNetwork && (
        <button
          type="button"
          onClick={onRetry}
          aria-description="Tries your gateway again now"
          className="relative -my-0.5 min-h-6 shrink-0 cursor-pointer rounded-md px-2 text-[12.5px] font-semibold text-ink transition-colors duration-150 outline-none hover:bg-selection motion-reduce:transition-none pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2.5 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          Retry
        </button>
      )}
    </div>
  )
}
