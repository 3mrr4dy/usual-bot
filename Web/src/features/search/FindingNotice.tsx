/**
 * Port of `FindingNotice` in UsualUI/Contacts/MessageResults.swift: over the chat while search
 * opens a message the gateway found, finding it or why it can't. The shell mounts it over each open
 * chat; opening another chat stops the search, as the Mac's does.
 */
import { LoaderCircle, X } from 'lucide-react'
import { useEffect } from 'react'
import { IconButton } from '@/components/IconButton'
import { useModel } from '@/model/observable'
import { useGateway } from '@/model/react'
import { messageSearcher } from '@/model/search/MessageSearcher'

export function FindingNotice({ gatewayId, contactId }: { gatewayId: string; contactId: string }) {
  const gateway = useGateway(gatewayId)
  const finder = gateway ? messageSearcher(gateway).finder : null
  useModel(finder)

  // Another chat opened, or this one closed: stop looking for a message in it.
  useEffect(
    () => () => {
      if (finder?.contactId === contactId) finder.stop()
    },
    [finder, contactId]
  )

  if (!finder || finder.contactId !== contactId || !finder.state) return null
  const state = finder.state
  return (
    <div data-finding-notice="" className="pointer-events-none relative z-20 flex shrink-0 justify-center px-5 pt-2">
      <div
        role="status"
        className="overlay-in pointer-events-auto flex min-h-10 max-w-full items-center gap-2 rounded-[20px] bg-floating py-1.5 pr-1.5 pl-3.5 text-[13px] leading-snug text-ink shadow-float"
      >
        {state.kind === 'finding' ? (
          <>
            <LoaderCircle className="size-3.5 shrink-0 motion-safe:animate-spin text-secondary-ink" aria-hidden="true" />
            <span className="min-w-0 pr-2">Loading the chat to find the message…</span>
          </>
        ) : (
          <>
            <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">{state.reason}</span>
            <IconButton label="Dismiss" icon={X} size={28} look="plain" onClick={() => finder.stop()} />
          </>
        )}
      </div>
    </div>
  )
}
