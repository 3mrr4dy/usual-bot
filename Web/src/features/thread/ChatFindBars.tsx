/**
 * Port of UsualUI/Thread/ChatFindBars.swift and ChatFinder.swift's `FindMark`: what sits under the
 * chat's name: the find bar, the way back from a quote, or a note that a jump couldn't happen, one
 * at a time. The conversation starts and fades below it (`--chat-bars`, chatHeader.css), so it
 * covers no words. Chats and rooms alike; the pinned messages are in the bar (PinnedMessages.tsx).
 */
import { ChevronDown, ChevronUp, CornerLeftDown, Search, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { IconButton } from '@/components/IconButton'
import { type ChatFinder, useChatFinder } from '@/features/thread/chatFinder'
import { textDirection } from '@/lib/bidi'
import { useModel } from '@/model/observable'
import '@/components/stateMotion.css'

/** A bar in the margin beside a message Find matched: solid for the one shown, paler for the rest. Its own component, so a new query redraws these and not the messages. */
export function FindMarkBar({ item }: { item: number }) {
  const finder = useChatFinder()
  const mark = useSyncExternalStore(finder?.subscribe ?? noSubscribe, () => finder?.mark(item) ?? null)
  if (!mark) return null
  return (
    <span
      aria-hidden="true"
      className={mark === 'current' ? 'pointer-events-none absolute top-1 bottom-1 -left-2.5 w-1 rounded-full bg-found-border max-[699.98px]:-left-2' : 'pointer-events-none absolute top-1 bottom-1 -left-2.5 w-[3px] rounded-full bg-found-border/45 max-[699.98px]:-left-2'}
    />
  )
}

const noSubscribe = () => () => undefined

export function ChatFindingBars({ isRoom }: { isRoom: boolean }) {
  const finder = useModel(useChatFinder())
  const anchor = useRef<HTMLSpanElement>(null)
  const partial = !!finder?.isFinding && !finder.hasAll()
  const lines = !finder ? 0 : partial ? 2 : finder.isFinding || finder.notice || finder.back !== null ? 1 : 0
  const room = useRef(0)

  // The conversation gets that much more room above it: what you were reading stays where it is.
  useLayoutEffect(() => {
    const log = anchor.current?.parentElement?.querySelector('[role="log"]')
    if (!log) return
    const now = parseFloat(getComputedStyle(log).scrollPaddingTop) || 0
    if (room.current && log.scrollTop > 0) log.scrollTop += now - room.current
    room.current = now
  }, [lines])

  return (
    <>
      <span ref={anchor} hidden />
      {finder && lines > 0 && (
        <div data-chat-bars={lines} className="pointer-events-none absolute inset-x-0 top-1 z-10 flex justify-center px-5 max-[699.98px]:px-3">
          <div className="flex w-full max-w-[480px] flex-col items-center">
            {finder.isFinding ? (
              <FindBar finder={finder} isRoom={isRoom} partial={partial} />
            ) : finder.notice ? (
              <p role="status" className="state-in pointer-events-auto max-w-full truncate rounded-full bg-floating px-3 py-1.5 text-[12.5px] text-secondary-ink shadow-float">
                {finder.notice}
              </p>
            ) : (
              <BackFromQuote finder={finder} />
            )}
          </div>
        </div>
      )}
    </>
  )
}

/** Find in the open chat: the words, how many messages hold them, and the way through them. Return goes further back, ⇧Return forward; Escape or Done closes it. */
function FindBar({ finder, isRoom, partial }: { finder: ChatFinder; isRoom: boolean; partial: boolean }) {
  const field = useRef<HTMLInputElement>(null)
  const title = isRoom ? 'Find in this room' : 'Find in this chat'
  const requests = finder.focusRequests
  useEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [requests])
  // Closed with the keyboard in it, the field gives it back to what had it, or to the conversation.
  useLayoutEffect(() => {
    const opener = document.activeElement
    const bar = field.current?.closest('[role="search"]')
    const log = bar?.closest('.chat-frame')?.querySelector<HTMLElement>('[role="log"]')
    return () => {
      if (!bar?.contains(document.activeElement)) return
      const back = opener instanceof HTMLElement && opener !== document.body && opener.isConnected ? opener : log
      back?.focus({ preventScroll: true })
    }
  }, [])
  const count = finder.countText
  const none = finder.matches.length === 0
  return (
    <div role="search" aria-label={title} className="state-in pointer-events-auto flex w-full flex-col items-center gap-1">
      <div className="flex h-[34px] w-full items-center gap-1 rounded-full bg-floating pr-2 pl-3 text-[13px] text-ink shadow-float">
        <Search className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
        <input
          ref={field}
          dir={textDirection(finder.query)}
          value={finder.query}
          placeholder={title}
          aria-label={title}
          aria-description={count || undefined}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="search"
          onChange={(event) => finder.setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              finder.close()
            } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault()
              finder.step(event.shiftKey ? -1 : 1)
            } else if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'g') {
              // ⌘G and ⇧⌘G while the field has the keyboard, as in a find bar.
              event.preventDefault()
              finder.step(event.shiftKey ? -1 : 1)
            }
          }}
          className="h-full min-w-0 flex-1 bg-transparent outline-none placeholder:text-secondary-ink"
        />
        <span aria-hidden="true" className="shrink-0 text-[12px] text-secondary-ink tabular-nums">
          {count}
        </span>
        <span role="status" className="sr-only">
          {count}
        </span>
        <IconButton label="Earlier Match" icon={ChevronUp} size={26} look="plain" disabled={none} onClick={() => finder.step(1)} />
        <IconButton label="Later Match" icon={ChevronDown} size={26} look="plain" disabled={none} onClick={() => finder.step(-1)} />
        <button type="button" onClick={() => finder.close()} className="ml-1 cursor-pointer rounded-full px-1.5 text-[13px] font-medium text-ink outline-none hover:text-secondary-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
          Done
        </button>
      </div>
      {partial && <p className="text-[11.5px] leading-[18px] text-secondary-ink">{finder.notice ?? 'Finds only the messages loaded in this browser.'}</p>}
    </div>
  )
}

/** After following a quote: back to your message that quoted it, or × to stay. */
function BackFromQuote({ finder }: { finder: ChatFinder }) {
  return (
    <div role="group" aria-label={finder.backLabel} className="state-in pointer-events-auto flex h-[30px] items-center rounded-full bg-floating text-ink shadow-float">
      <button type="button" onClick={() => finder.goBack()} className="flex h-full cursor-pointer items-center gap-1.5 rounded-l-full pr-1 pl-3 text-[12.5px] font-medium outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <CornerLeftDown className="size-3.5" aria-hidden="true" />
        {finder.backLabel}
      </button>
      <button type="button" aria-label="Stay here" title="Stay here" onClick={() => finder.dropBack()} className="flex h-full cursor-pointer items-center rounded-r-full pr-2.5 pl-1.5 outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50">
        <X className="size-3 stroke-[3]" aria-hidden="true" />
      </button>
    </div>
  )
}
