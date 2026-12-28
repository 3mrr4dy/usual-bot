/**
 * Port of UsualUI/Thread/EmptyChatStart.swift: a Bot's chat with nothing in it yet, its picture,
 * name and role, and three things to try for that role (`starterSuggestions`), fixed text rather
 * than a model's welcome, which would cost a call. Clicking one sends it. It sits in the
 * transcript and goes once anything is in the chat. Rooms keep their own line: their Bots have
 * different roles.
 */
import { ArrowUp, MessageSquareText } from 'lucide-react'
import { AgentAvatar } from '@/components/avatar/AgentAvatar'
import { starterSuggestions } from '@/model/bots/botStarters'
import { moveThroughList } from '@/features/thread/cards/Card'
import { textDirection } from '@/lib/bidi'
import type { Contact } from '@/model/contact'
import '@/components/stateMotion.css'

export function EmptyChatStart({ contact, send, disabled = false }: { contact: Contact; send: (text: string) => void; disabled?: boolean }) {
  if (contact.id.startsWith('session:')) {
    return (
      <div className="state-in mx-auto flex flex-col items-center gap-2 pt-[clamp(32px,22vh,240px)] text-center">
        <MessageSquareText className="mb-1 size-7 text-secondary-ink" strokeWidth={1.6} aria-hidden="true" />
        <h2 className="text-[21px] font-medium tracking-tight">New session</h2>
        <p className="text-[14px] text-secondary-ink">Start a conversation with its own history.</p>
      </div>
    )
  }
  const role = contact.details?.description?.trim()
  return (
    <div className="mx-auto state-in flex w-full max-w-[420px] flex-col gap-6 pt-[clamp(24px,12vh,112px)] pb-4">
      <div className="flex min-w-0 flex-col items-center px-4 text-center">
        <AgentAvatar contact={contact} size={64} showsStatus={false} />
        <h2 dir="auto" className="mt-3 max-w-full text-[18px] leading-snug font-medium text-balance text-ink [overflow-wrap:anywhere]">
          {contact.name}
        </h2>
        {role && (
          <p dir="auto" className="mt-0.5 line-clamp-3 max-w-[360px] text-[14px] leading-5 text-pretty text-secondary-ink">
            {role}
          </p>
        )}
      </div>
      <section aria-label="Try one" className="card-surface bubble-incoming rounded-bubble bg-bubble">
        <h3 className="px-3.5 pt-2.5 pb-1.5 text-[13px] leading-5 text-secondary-ink">Try one</h3>
        <div onKeyDown={moveThroughList}>
          {starterSuggestions(contact.details?.description).map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={disabled}
              aria-description={`Sends it to ${contact.name}`}
              onClick={() => send(suggestion)}
              className="card-part card-row group/start message-text flex min-h-10 w-full cursor-pointer items-center gap-2 px-3.5 py-2 text-left text-ink outline-none disabled:cursor-default disabled:opacity-50 pointer-coarse:min-h-11"
            >
              <span dir={textDirection(suggestion)} className="min-w-0 flex-1 text-start">
                {suggestion}
              </span>
              <ArrowUp className="size-4 shrink-0 text-secondary-ink transition-opacity duration-100 motion-reduce:transition-none [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/start:opacity-100 [@media(hover:hover)]:group-focus-visible/start:opacity-100" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
