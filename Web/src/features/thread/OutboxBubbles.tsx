/**
 * Port of UsualUI/Thread/OutboxBubbles.swift.
 *
 * The messages you wrote while the chat couldn't reach the gateway, at the end of the chat in the
 * order they'll go. Each says whether it waits, is on its way, or wasn't sent. One that wasn't has
 * Retry under it, with Edit and Delete behind ⋯; one still waiting has them in its menu (right-click,
 * or a long press on a phone).
 */
import { ArrowUp, CircleAlert, CirclePause, Clock, Ellipsis, LoaderCircle, Pencil, RotateCw, Trash2 } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { DropdownMenuEntries, type MenuEntry } from '@/components/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ChatContextMenu } from '@/features/sidebar/ChatMenu'
import { LongWords } from '@/features/thread/LongWords'
import { PlainText } from '@/features/thread/MessageText'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { canChangeUnsent, type OutboxStatus } from '@/model/chat/threadOutbox'
import { cn } from '@/lib/utils'
import '@/components/stateMotion.css'

/** What a message's status line says, and a screen reader with it. */
export function outboxWords(status: OutboxStatus | null): string {
  switch (status?.kind) {
    case 'waitingForGateway':
      return 'Waiting to send. It goes once you’re connected.'
    case 'waitingBehind':
      return 'Waiting for the message above to send'
    case 'heldByStop':
      return 'Held because you stopped the reply. It goes with your next message.'
    case 'notSent':
      return `Not sent. ${status.reason}`
    default:
      return 'Sending…'
  }
}

export function OutboxBubbles({ thread, messages }: { thread: ChatThread; messages: readonly QueuedMessage[] }) {
  return (
    <div className="flex flex-col items-end gap-1.5">
      {messages.map((message) => (
        <OutboxBubble key={message.id} thread={thread} message={message} />
      ))}
    </div>
  )
}

function OutboxBubble({ thread, message }: { thread: ChatThread; message: QueuedMessage }) {
  const status = thread.outboxStatus(message)
  const notSent = status?.kind === 'notSent'
  const menu = (): MenuEntry[] => {
    if (!canChangeUnsent(message)) return []
    const entries: MenuEntry[] = []
    if (notSent) entries.push({ kind: 'item', label: 'Retry', icon: RotateCw, onSelect: () => thread.retryUnsent(message) })
    else if (thread.canRetryUnsent(message)) entries.push({ kind: 'item', label: 'Send', icon: ArrowUp, onSelect: () => thread.retryUnsent(message) })
    entries.push({ kind: 'item', label: 'Edit', icon: Pencil, onSelect: () => thread.editUnsent(message) })
    entries.push({ kind: 'item', label: 'Delete', icon: Trash2, destructive: true, onSelect: () => thread.deleteUnsent(message) })
    return entries
  }
  return (
    <div data-outbox-row className="flex max-w-(--bubble-max) min-w-0 flex-col items-end gap-1">
      <ChatContextMenu entries={menu}>
        <div
          role="article"
          aria-label={`Your message: ${message.text}`}
          aria-description={outboxWords(status)}
          // Not sent yet: paler than what has gone.
          className={cn('message-text rounded-(--radius-bubble-mine) bg-user-bubble px-3.5 py-2 text-user-bubble-ink select-text transition-opacity duration-150 motion-reduce:transition-none', !notSent && 'opacity-60')}
          style={{ overflowWrap: 'anywhere' }}
        >
          <LongWords>
            <PlainText text={message.text} />
          </LongWords>
        </div>
      </ChatContextMenu>
      <StatusLine thread={thread} message={message} status={status} menu={menu} />
    </div>
  )
}

function StatusLine({ thread, message, status, menu }: { thread: ChatThread; message: QueuedMessage; status: OutboxStatus | null; menu: () => MenuEntry[] }) {
  if (status?.kind === 'notSent') {
    return (
      // One line and one thing to press; Edit and Delete are behind ⋯, as in the message's own menu.
      <div className="state-in flex max-w-full items-center gap-1 text-[12px] leading-normal">
        <CircleAlert className="size-3 shrink-0 text-danger" aria-hidden="true" />
        <span className="shrink-0 whitespace-nowrap text-danger">Not sent</span>
        <span dir="auto" title={status.reason} className="ms-0.5 min-w-0 truncate text-secondary-ink">{status.reason}</span>
        <Action label="Retry" hint="Sends it again, before the messages after it" onClick={() => thread.retryUnsent(message)} />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton label="Unsent message actions" icon={Ellipsis} look="plain" size={24} className="relative -mr-1 pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuEntries entries={[{ kind: 'note', label: status.reason }, ...menu().filter((entry) => entry.kind !== 'item' || entry.label !== 'Retry')]} />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    )
  }
  if (status?.kind === 'heldByStop') {
    return (
      <div className="flex flex-col items-end gap-0.5">
        <p aria-hidden="true" className="flex items-baseline gap-1 text-right text-[12px] leading-normal text-secondary-ink">
          <CirclePause className="size-3 shrink-0 translate-y-0.5" />
          {outboxWords(status)}
        </p>
        {thread.canRetryUnsent(message) && <Action label="Send" hint="Sends the waiting messages now, in order" onClick={() => thread.retryUnsent(message)} />}
      </div>
    )
  }
  return (
    <p aria-hidden="true" className="flex items-baseline gap-1 text-right text-[12px] leading-normal text-secondary-ink">
      {status?.kind === 'sending' ? <LoaderCircle className="size-3 shrink-0 self-center motion-safe:animate-spin" /> : <Clock className="size-3 shrink-0 translate-y-0.5" />}
      {outboxWords(status)}
    </p>
  )
}

function Action({ label, hint, onClick }: { label: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-description={hint}
      className="relative min-h-6 cursor-pointer rounded-md px-1.5 text-[12px] font-medium whitespace-nowrap text-ink transition-colors duration-150 outline-none hover:bg-selection motion-reduce:transition-none pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-2.5 focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {label}
    </button>
  )
}
