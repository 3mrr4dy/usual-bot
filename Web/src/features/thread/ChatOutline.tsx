/**
 * Port of `ChatOutlineSheet` in UsualUI/Thread/ChatRail.swift: Go To, each day of the loaded
 * conversation with your messages in it, and here the replies' headings too. Picking one closes it
 * and shows that place. The web adds a search field and the keyboard, for wide windows. Bot Chats
 * only: a room has no `ChatThread`.
 */
import { Command as CommandPrimitive } from 'cmdk'
import { CalendarDays, Heading, MessageCircle, Search, X } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { Command, CommandGroup, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { ShellUI } from '@/features/shell/ShellContext'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import { chatOutline, filterOutline, goToMark, type OutlineMark } from '@/features/thread/outline'
import { textDirection } from '@/lib/bidi'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export function showChatOutline(shell: ShellUI, _gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  shell.showDialog((close) => <ChatOutline contact={contact} thread={thread} close={close} />)
}

function ChatOutline({ contact, thread, close }: { contact: Contact; thread: ChatThread; close: () => void }) {
  useModel(thread)
  const finder = useLoadedFinder(contact.id)
  const [query, setQuery] = useState('')
  const searched = useDeferredValue(query)
  // Made again when the transcript is appended to, cut or reloaded (which renumbers its items).
  const items = thread.state.items
  const key = `${thread.transcriptLoad}:${items.length}:${items[0]?.id ?? ''}:${items[items.length - 1]?.id ?? ''}`
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const outline = useMemo(() => chatOutline(items), [items, key])
  const shown = useMemo(() => filterOutline(outline, searched), [outline, searched])

  const empty = finder === null ? 'This chat isn’t loaded yet. Its messages show here once it is.' : outline.length === 0 ? 'Nothing to go to yet.' : 'No matches. Try fewer or different words.'

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        className="top-[88px] w-[574px] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden rounded-[20px] border-0 bg-floating p-0 shadow-float max-[699.98px]:top-4 sm:max-w-[574px]"
      >
        <DialogTitle className="sr-only">Go To</DialogTitle>
        <DialogDescription className="sr-only">Go to a day, one of your messages or a heading in your chat with {contact.name}</DialogDescription>
        <Command shouldFilter={false} loop label="Go To" className="rounded-none bg-transparent">
          <div className="flex h-[52px] items-center gap-2.5 border-b border-border ps-[18px] pe-2">
            <Search className="size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
            <CommandPrimitive.Input
              autoFocus
              value={query}
              dir={textDirection(query)}
              onValueChange={setQuery}
              placeholder="Go to a message, heading or day"
              className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-secondary-ink max-[699.98px]:text-[16px]"
            />
            <DialogClose
              aria-label="Close"
              className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <X className="size-4" aria-hidden="true" />
            </DialogClose>
          </div>
          {finder !== null && !thread.hasFullHistory && (
            <p className="px-[18px] pt-3 text-[13px] text-secondary-ink">Earlier days aren’t listed: only recent messages are loaded here.</p>
          )}
          <CommandList label="Places in this chat" className="max-h-[min(480px,calc(100dvh-180px))] p-2">
            {finder !== null &&
              shown.map((section) => (
                <CommandGroup key={section.id} value={section.id} heading={section.title} className="p-0">
                  {[...(section.day ? [section.day] : []), ...section.marks].map((mark) => (
                    <MarkRow
                      key={mark.id}
                      mark={mark}
                      onSelect={() => {
                        close()
                        goToMark(finder, mark)
                      }}
                    />
                  ))}
                </CommandGroup>
              ))}
            {(finder === null || shown.length === 0) && (
              <p role="status" className="px-2.5 py-6 text-center text-[13px] text-secondary-ink">
                {empty}
              </p>
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  )
}

const icons = { day: CalendarDays, yours: MessageCircle, heading: Heading }
const spoken = { day: '', yours: 'Your message: ', heading: 'Heading: ' }

function MarkRow({ mark, onSelect }: { mark: OutlineMark; onSelect: () => void }) {
  const Icon = icons[mark.kind]
  return (
    <CommandItem value={mark.id} onSelect={onSelect} className="min-h-11 gap-3 rounded-[12px] px-2.5 py-2">
      <Icon className="size-4 text-secondary-ink" aria-hidden="true" />
      {spoken[mark.kind] && <span className="sr-only">{spoken[mark.kind]}</span>}
      <span dir={mark.kind === 'day' ? undefined : textDirection(mark.title)} className="line-clamp-2 min-w-0 flex-1 text-start text-[14px] break-words text-ink">
        {mark.kind === 'day' ? 'Start of the day' : mark.title}
      </span>
    </CommandItem>
  )
}
