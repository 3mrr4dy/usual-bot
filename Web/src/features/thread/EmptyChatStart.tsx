/**
 * Port of UsualUI/Thread/EmptyChatStart.swift: a Bot's chat with nothing in it yet, its picture,
 * name and role, and three things to try for that role (`starterSuggestions`), fixed text rather
 * than a model's welcome, which would cost a call. Clicking one sends it. It sits in the
 * transcript and goes once anything is in the chat. Rooms keep their own line: their Bots have
 * different roles.
 */
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { starterSuggestions } from '@/model/bots/botStarters'
import type { Contact } from '@/model/contact'
import '@/components/stateMotion.css'

export function EmptyChatStart({ contact, send, disabled = false }: { contact: Contact; send: (text: string) => void; disabled?: boolean }) {
  const role = contact.details?.description?.trim()
  return (
    <div className="mx-auto state-in flex w-full max-w-[560px] flex-col gap-8 px-4 pt-10 pb-4">
      <div className="flex min-w-0 flex-col items-center text-center">
        <AgentAvatar contact={contact} size={74} showsStatus={false} />
        <span dir="auto" className="mt-3 max-w-full text-center text-[20px] leading-snug font-semibold text-balance text-ink [overflow-wrap:anywhere]">{contact.name}</span>
        {role && <span dir="auto" className="mt-1 line-clamp-3 max-w-[420px] text-center text-[14px] leading-normal text-pretty text-secondary-ink">{role}</span>}
      </div>
      <section aria-label="Try one" className="flex flex-col items-center gap-2">
        <h3 className="mb-0.5 text-[13px] font-medium text-secondary-ink">Try one</h3>
        {starterSuggestions(contact.details?.description).map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            dir="auto"
            disabled={disabled}
            aria-description={`Sends it to ${contact.name}`}
            onClick={() => send(suggestion)}
            className="min-h-10 max-w-full cursor-pointer rounded-[20px] border border-border bg-pane px-4 py-2 text-center text-[15px] leading-snug text-ink transition-colors duration-150 outline-none [overflow-wrap:anywhere] pointer-coarse:min-h-11 hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 active:bg-selection disabled:cursor-default disabled:bg-pane disabled:opacity-60 motion-reduce:transition-none"
          >
            {suggestion}
          </button>
        ))}
      </section>
    </div>
  )
}
