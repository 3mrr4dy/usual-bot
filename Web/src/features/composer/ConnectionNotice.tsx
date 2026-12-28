/**
 * Port of `ConnectionNotice` in UsualUI/Thread/LinkNotes.swift: above the message box, once the
 * gateway has been out of reach for 10 seconds, a line says so with Retry while there's a network
 * (`connectionChip`); its panel, here, adds that what's shown is the chat as last loaded. The draft
 * stays in the box meanwhile.
 */
import { LoaderCircle, Wifi, WifiOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NoticePanel } from '@/features/composer/ActivityPanel'
import { errorWords } from '@/gateway/errors'
import { type LinkState, linkStripDelayMs } from '@/gateway/linkStatus'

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

/** Whether it shows: the gateway has been out of reach for 10 seconds. */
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
  const connecting = state.hasNetwork && state.kind === 'connecting'
  return (
    <NoticePanel
      icon={connecting ? LoaderCircle : state.hasNetwork ? Wifi : WifiOff}
      spins={connecting}
      tone={connecting ? 'plain' : 'attention'}
      title={connecting ? 'Reconnecting' : 'Offline'}
      note={connectionNextText(state)}
      action={state.hasNetwork ? { label: 'Retry', run: onRetry } : undefined}
    >
      {connectionNoticeText(state, subject, asOf)}
    </NoticePanel>
  )
}
