/**
 * Port of UsualUI/Thread/QueuedMessages.swift.
 *
 * The messages waiting to go, in their order, in their strip above the message box, or in the panel
 * the strip opens when there's no room for them (`ActivityRow`), which brings the surface: held ones first (Stop took
 * them back, or the gateway holds them for it, and they wait for Resume), then the ones the gateway
 * sends when the reply ends. Each can be edited (back into the box, files too), sent now or removed.
 * Files can't steer a reply, so a message with files is sent now only when nothing runs.
 */
import { prefersStillness } from '@/lib/motion'
import { ArrowUp, LoaderCircle, Paperclip, Pencil, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { type RefObject, useContext, useLayoutEffect, useRef, useState } from 'react'
import { ActivityPlace, useCloseActivity } from '@/features/composer/ActivityPanel'
import { shownDirection } from '@/features/composer/composerBidi'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import { refName } from '@/model/chat/attachment'
import { shownFileName } from '@/model/chat/pastedText'
import { canEditQueued, isSendingQueued, queuedFiles, type QueuedMessage } from '@/model/chat/queuedMessage'

const andList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

/** What each row's buttons can do now, and what they say about it. Kept apart so it can be tested. */
export function queuedRowState(
  thread: { canSend: boolean; state: { isRunning: boolean }; canSendNow(message: QueuedMessage): boolean; isHeldByStop(message: QueuedMessage): boolean },
  message: QueuedMessage
) {
  // A held message stays yours offline; one on the gateway needs the gateway.
  const ready = !isSendingQueued(message) && (message.isHeld || thread.canSend)
  const files = queuedFiles(message)
  return {
    ready,
    canEdit: ready && canEditQueued(message),
    canSendNow: ready && thread.canSendNow(message),
    canRemove: ready,
    editHint: canEditQueued(message) ? 'Takes it out of the queue and puts it in the message box' : 'Unavailable: its files were picked before this page last opened',
    sendNowHint: thread.isHeldByStop(message)
      ? 'Unavailable while held: Resume sends them in order'
      : !thread.state.isRunning
        ? 'Sends it as your next message'
        : files.length === 0
          ? 'Steers the reply that’s running'
          : 'Unavailable: a running reply can’t take files'
  }
}

/** The queued message as a screen reader says it. */
export function queuedLabel(message: QueuedMessage, heldByStop = false): string {
  const files = andList.format(queuedFiles(message).map((ref) => shownFileName(refName(ref))))
  const text = message.text === '' ? files : files === '' ? message.text : `${message.text}, with ${files}`
  return message.isHeld || heldByStop ? `Held message: ${text}` : `Queued message: ${text}`
}

const offlineHint = 'Unavailable until this chat reconnects'

export function QueuedMessages({ thread }: { thread: ChatThread }) {
  const section = useRef<HTMLElement>(null)
  const inStrip = useContext(ActivityPlace) === 'strip'
  // What you wrote offline shows in the chat instead (`OutboxBubbles`).
  const queued = thread.queuedOnGateway
  const keepFocus = useFocusInQueue(section)
  if (queued.length === 0) return null
  const held = queued.filter((item) => item.isHeld)
  // Hermes 1.0 holds its own queue on Stop; your next message lets it go, behind them.
  const heldByStop = queued.filter((item) => thread.isHeldByStop(item))
  const waiting = queued.filter((item) => !item.isHeld && !thread.isHeldByStop(item))
  const groups = [
    { key: 'heldByStop', title: 'Held after Stop', detail: 'Your next message sends these first.', messages: heldByStop, resumes: true },
    // One Resume sends both lists.
    { key: 'held', title: 'Held', detail: 'These aren’t sent until you resume.', messages: held, resumes: heldByStop.length === 0 },
    thread.isAttached
      ? { key: 'waiting', title: 'Queued', detail: 'Each is sent when the reply before it ends.', messages: waiting, resumes: false }
      : { key: 'waiting', title: 'Queued', detail: 'Your gateway sends each when the reply before it ends.', messages: waiting, resumes: false }
  ].filter((group) => group.messages.length > 0)
  return (
    <section ref={section} tabIndex={-1} aria-label="Queued messages" className={cn('flex min-w-0 flex-col text-ink outline-none', inStrip ? 'py-1' : 'py-1.5')} {...keepFocus}>
      {groups.map((group, index) => (
        <div key={group.key} className={cn('flex min-w-0 flex-col', index > 0 && (inStrip ? 'mt-1' : 'mt-1.5 border-t border-border pt-1.5'))}>
          <div className={cn('flex items-center gap-3 px-4', inStrip ? 'min-h-7 pe-2' : 'py-2')}>
            {inStrip ? (
              <h3 aria-label={`${group.title}. ${group.detail}`} className="min-w-0 flex-1 truncate text-[12.5px] leading-5 text-secondary-ink">
                <span className="font-semibold">{group.title}.</span> {group.detail}
              </h3>
            ) : (
              <div className="min-w-0 flex-1">
                {/* Its name is the whole sentence, so the line under it isn't read twice. */}
                <h3 aria-label={`${group.title}. ${group.detail}`} className="flex items-baseline gap-1.5 text-[13.5px] leading-5 font-semibold">
                  {group.title}
                  <span className="text-[12.5px] font-medium text-secondary-ink tabular-nums">{group.messages.length}</span>
                </h3>
                <p aria-hidden="true" className="text-[12px] leading-4 text-secondary-ink">
                  {group.detail}
                </p>
              </div>
            )}
            {group.resumes && <Resume thread={thread} />}
          </div>
          <Rows thread={thread} messages={group.messages} shares={groups.length > 1} />
        </div>
      ))}
    </section>
  )
}

function Resume({ thread }: { thread: ChatThread }) {
  const disabled = !thread.canSend
  const hint = disabled ? offlineHint : 'Sends them one after another, in this order'
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-disabled={disabled}
          onClick={() => !disabled && thread.resumeQueue()}
          aria-label="Resume the held messages"
          aria-description={hint}
          className="ui-press relative h-7 shrink-0 cursor-pointer rounded-full bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground transition-[opacity,scale] duration-100 outline-none hover:opacity-85 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:cursor-default aria-disabled:opacity-40 after:absolute after:inset-x-0 after:-inset-y-1 pointer-coarse:h-9 pointer-coarse:px-4 max-[500px]:h-9 max-[500px]:px-4"
        >
          Resume
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{hint}</TooltipContent>
    </Tooltip>
  )
}

/** A long queue scrolls under its heading, so Resume stays in reach and the popover fits a phone. */
function Rows({ thread, messages, shares }: { thread: ChatThread; messages: QueuedMessage[]; shares: boolean }) {
  const inStrip = useContext(ActivityPlace) === 'strip'
  const list = useRef<HTMLUListElement>(null)
  useRowMotion(list)
  return (
    <ul ref={list} className={cn('thin-scroll relative flex flex-col overflow-x-hidden overflow-y-auto overscroll-contain', inStrip ? (shares ? 'max-h-[88px]' : 'max-h-[136px]') : shares ? 'max-h-[min(200px,24dvh)]' : 'max-h-[min(300px,40dvh)]')}>
      {messages.map((message) => (
        <Row key={message.id} thread={thread} message={message} />
      ))}
    </ul>
  )
}

type RowAction = 'edit' | 'send' | 'remove'

function Row({ thread, message }: { thread: ChatThread; message: QueuedMessage }) {
  const close = useCloseActivity()
  const inStrip = useContext(ActivityPlace) === 'strip'
  // A touch screen has no tooltip: pressing a button that can't act now says why under the message.
  const [asked, setAsked] = useState<RowAction | null>(null)
  const state = queuedRowState(thread, message)
  const files = andList.format(queuedFiles(message).map((ref) => shownFileName(refName(ref))))
  const sending = isSendingQueued(message)
  const wait = sending ? 'Unavailable until your gateway has it' : thread.canSend ? null : offlineHint
  const actions: Record<RowAction, { disabled: boolean; hint: string }> = {
    edit: { disabled: !state.canEdit, hint: (state.ready ? null : wait) ?? state.editHint },
    send: { disabled: !state.canSendNow, hint: wait ?? state.sendNowHint },
    remove: { disabled: !state.canRemove, hint: (state.ready ? null : wait) ?? 'Takes it out of the queue' }
  }
  const reason = asked !== null && actions[asked].disabled ? actions[asked].hint : null
  const button = (action: RowAction, icon: LucideIcon, label: string, act: () => void) => (
    <RowButton icon={icon} label={label} {...actions[action]} onClick={() => (actions[action].disabled ? setAsked(asked === action ? null : action) : act())} />
  )
  return (
    <li className={cn('group/row relative shrink-0 ps-4 pe-2', inStrip ? 'py-0.5 pointer-coarse:py-0 max-[500px]:py-0' : 'py-2 transition-colors duration-100 not-first:before:absolute not-first:before:inset-x-4 not-first:before:top-0 not-first:before:h-px not-first:before:bg-border hover:bg-selection/45')}>
      <div className="flex min-h-8 items-center gap-2">
        {message.isFromWidget ? (
          // What a widget asks is for the Bot, as when it's sent at once: only taking it back is yours.
          <span className="min-w-0 flex-1 text-[13.5px] text-secondary-ink italic" aria-label="Queued from a widget">
            From a widget
          </span>
        ) : (
          <span className="flex min-w-0 flex-1 flex-col gap-0.5" aria-label={queuedLabel(message, thread.isHeldByStop(message))}>
            {message.text !== '' && (
              <span dir={shownDirection(message.text)} title={inStrip ? message.text : undefined} className={cn(inStrip ? 'line-clamp-1' : 'line-clamp-2', 'text-[13.5px] leading-[1.4] wrap-anywhere', sending && 'text-secondary-ink')}>
                {message.text}
              </span>
            )}
            {files !== '' && (
              <span className="flex min-w-0 items-center gap-1 text-[12px] leading-4 text-secondary-ink">
                <Paperclip className="size-3 shrink-0" aria-hidden="true" />
                <span dir={shownDirection(files)} className="truncate">
                  {files}
                </span>
              </span>
            )}
          </span>
        )}
        {sending && <LoaderCircle className="size-3.5 shrink-0 animate-spin text-secondary-ink motion-reduce:animate-none" role="img" aria-label="On its way to your gateway" />}
        <span className="flex shrink-0 items-center transition-opacity duration-100 pointer-fine:opacity-70 group-focus-within/row:opacity-100 group-hover/row:opacity-100 motion-reduce:transition-none">
          {!message.isFromWidget && (
            <>
              {button('edit', Pencil, 'Edit', () => {
                // Its words are in the box now, which takes the keyboard.
                close({ focus: false })
                thread.editQueued(message)
              })}
              {button('send', ArrowUp, 'Send Now', () => thread.sendNow(message))}
            </>
          )}
          {button('remove', X, 'Remove', () => thread.removeQueued(message))}
        </span>
      </div>
      {reason !== null && <p className="pe-2 pt-1 text-[12px] leading-4 text-secondary-ink">{reason}</p>}
    </li>
  )
}

/** `aria-disabled`, not `disabled`: the keyboard, a pointer and a tap can still reach why it can't act. */
function RowButton({ icon: Icon, label, hint, disabled, onClick }: { icon: LucideIcon; label: string; hint: string; disabled: boolean; onClick: () => void }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-description={hint}
          aria-disabled={disabled}
          onClick={onClick}
          className="ui-press relative grid size-7 shrink-0 cursor-pointer place-items-center rounded-full text-secondary-ink transition-[color,background-color,scale] duration-100 outline-none hover:bg-ink/8 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset aria-disabled:cursor-default aria-disabled:text-secondary-ink/45 aria-disabled:hover:bg-transparent pointer-coarse:size-11 max-[500px]:size-11"
        >
          <Icon className="size-3.5 pointer-coarse:size-4 max-[500px]:size-4" strokeWidth={2} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-60">
        {disabled ? hint : label}
      </TooltipContent>
    </Tooltip>
  )
}

/** When the message you were on leaves the queue, focus goes to the one that took its place, not to the page. */
function useFocusInQueue(section: RefObject<HTMLElement | null>) {
  const last = useRef<{ element: HTMLElement; row: number } | null>(null)
  useLayoutEffect(() => {
    const lost = last.current
    if (lost === null || lost.element.isConnected) return
    last.current = null
    if (document.activeElement !== null && document.activeElement !== document.body) return
    const rows = section.current?.querySelectorAll('li')
    const next = rows?.[Math.min(Math.max(lost.row, 0), rows.length - 1)]
    ;(next?.querySelector<HTMLElement>('button:last-of-type') ?? section.current)?.focus()
  })
  return {
    onFocus: ({ target }: { target: HTMLElement }) => {
      const row = target.closest('li')
      last.current = { element: target, row: row ? [...(section.current?.querySelectorAll('li') ?? [])].indexOf(row) : 0 }
    },
    onBlur: () => {
      last.current = null
    }
  }
}

/** Rows glide to their new place when one leaves, and one that joins fades in. The popover animates the first ones. */
function useRowMotion(list: RefObject<HTMLUListElement | null>) {
  const places = useRef<Map<Element, number> | null>(null)
  useLayoutEffect(() => {
    const before = places.current
    const rows = [...(list.current?.children ?? [])] as HTMLElement[]
    places.current = new Map(rows.map((row) => [row, row.offsetTop]))
    if (before === null || reducesMotion()) return
    for (const row of rows) {
      const from = before.get(row)
      const travel = from === undefined ? 0 : from - row.offsetTop
      if (from !== undefined && travel === 0) continue
      const start = from === undefined ? { opacity: 0 } : { transform: `translateY(${travel}px)` }
      row.animate?.([start, from === undefined ? { opacity: 1 } : { transform: 'none' }], { duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    }
  })
}

const reducesMotion = () => prefersStillness()
