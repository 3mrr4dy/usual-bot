/**
 * Port of UsualUI/QuickMessage/WaitingSheet.swift and WaitingOnYou.swift's rows: "Waiting on you"
 * at the top of the sidebar (wide) and the chat list (phone), and the sheet it opens. Approvals are
 * answered in place, a room reply that stopped partway is tried again in place, and the rest open
 * their chat. Answering the last one leaves the sheet saying so.
 */
import { ChevronRight, CircleCheck, Hand } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { CardButton } from '@/features/thread/cards/Card'
import { useShell } from '@/features/shell/ShellContext'
import { playOrder, takeOrder } from '@/features/sidebar/sidebarMotion'
import { Snapshot } from '@/features/sidebar/Snapshot'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type Observable, useModel } from '@/model/observable'
import { sidebarWaitingRows, type WaitingRow } from '@/model/sidebar/waiting'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'

/**
 * The rows, kept up to date: the gateway says when a chat starts or stops needing you, and each
 * chat or room listed says when one of its requests is answered, as when a Bot asks twice.
 */
function useWaitingRows(gateway: GatewayModel, advanced: boolean): WaitingRow[] {
  useModel(gateway)
  const [, setVersion] = useState(0)
  const rows = sidebarWaitingRows(gateway, advanced)
  const ids = [...new Set(rows.map((row) => row.contact.id))]
  const key = ids.join('\n')
  useEffect(() => {
    const sources: Observable[] = ids.flatMap((id) => {
      const source = gateway.existingThread(id) ?? gateway.rooms.get(id)
      return source ? [source] : []
    })
    const stops = sources.map((source) => source.subscribe(() => setVersion((version) => version + 1)))
    return () => stops.forEach((stop) => stop())
    // `key` stands for `ids`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gateway, key])
  return rows
}

/** The row above the chats: "Waiting on you" and how many, a row like the others with only its hand and number in amber. In the rail, those two alone. Nothing while nothing waits. */
export function WaitingEntryRow({ gateway, layout, list, openChat }: { gateway: GatewayModel; layout: 'mac' | 'phone' | 'rail'; list: HTMLElement | null; openChat: (id: string) => void }) {
  const shell = useShell()
  const advanced = useChatPreferences().advancedView
  const count = useWaitingRows(gateway, advanced).length
  const open = () => shell.showDialog((close) => <WaitingSheet gateway={gateway} openChat={openChat} close={close} />)
  return (
    <>
      {/* It comes and goes on its own, and the chats below make room for it. */}
      <Snapshot stamp={String(count > 0)} take={() => takeOrder(list)} play={(before) => playOrder(list, before)} />
      {count > 0 && <EntryRow count={count} layout={layout} open={open} />}
    </>
  )
}

function EntryRow({ count, layout, open }: { count: number; layout: 'mac' | 'phone' | 'rail'; open: () => void }) {
  const label = `Waiting on you, ${count} waiting`
  const shown = count > 99 ? '99+' : count
  if (layout === 'rail') {
    return (
      <div data-place="waiting" data-words="" className="flex justify-center">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={open}
              aria-label={label}
              className="relative inline-flex h-11 w-[54px] cursor-pointer items-center justify-center rounded-[13px] text-needs-you-ink outline-none hover:bg-selection/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-colors motion-safe:duration-150"
            >
              <Hand className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
              <span className="absolute right-1.5 bottom-1.5 min-w-4 rounded-full bg-window px-0.5 text-center text-[11px] leading-4 font-semibold tabular-nums">{shown}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="right">Waiting on you</TooltipContent>
        </Tooltip>
      </div>
    )
  }
  return (
    <button
      type="button"
      data-place="waiting"
      data-words=""
      onClick={open}
      aria-label={label}
      title={layout === 'mac' ? 'Approvals, questions and sign-ins waiting on you' : undefined}
      className={cn(
        'flex w-full cursor-pointer items-center text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
        layout === 'phone' ? 'min-h-12 gap-4 px-4 active:bg-selection' : 'min-h-9 gap-3 rounded-[13px] px-2.5 hover:bg-selection/60 motion-safe:transition-colors motion-safe:duration-150'
      )}
    >
      {/* In the column of the chats' pictures, so the words line up with their names. */}
      <span className={cn('inline-flex shrink-0 justify-center text-needs-you-ink', layout === 'phone' ? 'w-12' : 'w-[35px]')}>
        <Hand className={layout === 'phone' ? 'size-5' : 'size-4'} strokeWidth={1.75} aria-hidden="true" />
      </span>
      <span className={cn('min-w-0 flex-1 truncate text-ink', layout === 'phone' ? 'text-[17px]' : 'text-[13.5px]')}>Waiting on you</span>
      <span className={cn('shrink-0 font-medium text-needs-you-ink tabular-nums', layout === 'phone' ? 'text-[16px]' : 'text-[13px]')}>{shown}</span>
    </button>
  )
}

/** Every row, approvals answered in place. */
export function WaitingSheet({ gateway, openChat, close }: { gateway: GatewayModel; openChat: (id: string) => void; close: () => void }) {
  const advanced = useChatPreferences().advancedView
  const rows = useWaitingRows(gateway, advanced)
  const online = gateway.isDemo || gateway.onlineLink !== null
  const list = useRef<HTMLUListElement>(null)
  const empty = useRef<HTMLDivElement>(null)
  const open = (id: string) => {
    close()
    openChat(id)
  }
  // The row you answered takes its buttons with it: the list keeps the keyboard, and no other answer sits under it.
  useEffect(() => {
    if (document.activeElement === document.body) (list.current ?? empty.current)?.focus({ preventScroll: true })
  }, [rows.length])
  return (
    <Dialog open onOpenChange={(isOpen) => !isOpen && close()}>
      <DialogContent
        aria-describedby={undefined}
        // On the list, not its first button: opening it mustn't put Return on an answer.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          ;(list.current ?? empty.current)?.focus({ preventScroll: true })
        }}
        className="flex max-h-[min(560px,calc(100%-48px))] flex-col gap-0 overflow-hidden bg-floating p-0 shadow-float sm:max-w-[520px]"
      >
        <DialogHeader className="px-4 py-3 text-start">
          <DialogTitle className="text-[15px] leading-6 font-medium">
            Waiting on you
            {rows.length > 0 && <span aria-hidden="true" className="ms-2 font-normal text-secondary-ink tabular-nums">{rows.length}</span>}
          </DialogTitle>
        </DialogHeader>
        {!online && rows.length > 0 && (
          <p role="status" className="px-4 pb-2.5 text-[13px] leading-5 text-secondary-ink">
            Reconnecting to the gateway. You can answer once it’s back.
          </p>
        )}
        {rows.length ? (
          <ul ref={list} tabIndex={-1} aria-label="Waiting on you" className="thin-scroll min-h-0 overflow-y-auto overscroll-contain pb-1.5 outline-none">
            {rows.map((row) => (
              <WaitingRowView key={row.id} row={row} online={online} advanced={advanced} open={open} />
            ))}
          </ul>
        ) : (
          <div ref={empty} tabIndex={-1} role="status" className="flex flex-col items-center gap-1 px-6 pt-6 pb-12 text-center outline-none">
            <CircleCheck className="mb-1.5 size-6 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
            <p className="text-[15px] text-ink">Nothing is waiting on you</p>
            <p className="text-[13px] text-secondary-ink">When a Bot needs an approval, an answer or a sign-in, it shows here.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** One thing that waits, under a hairline as a card's rows are. One you answer in its chat opens it from anywhere on the row. */
function WaitingRowView({ row, online, advanced, open }: { row: WaitingRow; online: boolean; advanced: boolean; open: (id: string) => void }) {
  const action = row.action
  /** An approval's detail is a command in the Advanced view, and plain words in the Simple one. */
  const isCode = action.kind === 'approve' && advanced
  const look = 'card-part flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 ps-4 pe-3 py-2'
  const words = (
    <>
      <ContactAvatar contact={row.avatar ?? row.contact} members={[]} size={28} showsStatus={false} />
      <span className="flex min-w-0 flex-[1_1_12rem] flex-col">
        <span dir={textDirection(row.title)} className="text-start text-[14px] leading-5 text-ink max-sm:text-[15px]">
          {row.title}
        </span>
        {row.detail && (
          <span dir={isCode ? 'ltr' : textDirection(row.detail)} title={row.detail} className={cn('text-start text-secondary-ink', isCode ? 'line-clamp-2 font-mono text-[12px] leading-[18px] [overflow-wrap:anywhere]' : 'line-clamp-2 text-[13px] leading-[18px]')}>
            {row.detail}
          </span>
        )}
      </span>
    </>
  )
  if (action.kind === 'open') {
    return (
      <li>
        <button type="button" aria-description="Opens its chat" onClick={() => open(row.contact.id)} className={cn(look, 'card-row min-h-12 cursor-pointer flex-nowrap text-left outline-none')}>
          {words}
          <ChevronRight className="size-4 shrink-0 text-secondary-ink rtl:rotate-180" aria-hidden="true" />
        </button>
      </li>
    )
  }
  return (
    <li className={cn(look, 'min-h-12')}>
      {words}
      {/* Offline, an answer couldn't reach the Bot, so only Open works. */}
      <span className="ms-auto flex shrink-0 items-center gap-1.5">
        {action.kind === 'approve' ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <CardButton disabled={!online} onClick={() => action.answer('deny')}>
                  Don’t allow
                </CardButton>
              </TooltipTrigger>
              <TooltipContent>
                Doesn’t run it. <bdi>{row.contact.name}</bdi> is told and carries on.
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <CardButton tone="soft" disabled={!online} onClick={() => action.answer('once')}>
                  Allow once
                </CardButton>
              </TooltipTrigger>
              <TooltipContent>Allows it this time only.</TooltipContent>
            </Tooltip>
          </>
        ) : (
          <>
            <CardButton onClick={() => open(row.contact.id)}>Open</CardButton>
            <CardButton tone="soft" disabled={!online} onClick={action.retry}>
              Try Again
            </CardButton>
          </>
        )}
      </span>
    </li>
  )
}
