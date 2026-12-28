/**
 * The messages you pinned in the open chat or room (UsualUI/Thread/ChatFindBars.swift's pinned bar).
 * On the web they're a list behind a pin in the chat's bar, and in its ⋯ where that's all there is
 * room for: nothing lies over the conversation. Choosing one shows it there.
 */
import { Pin, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { IconButton } from '@/components/IconButton'
import type { MenuEntry } from '@/components/menu'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ShellUI } from '@/features/shell/ShellContext'
import type { ChatFinder } from '@/features/thread/chatFinder'
import { textDirection } from '@/lib/bidi'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { PinnedMessage } from '@/model/chat/pinnedMessage'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** The chat's pins, the last pinned first. */
function usePins(gateway: GatewayModel, contactId: string): PinnedMessage[] {
  return [...useModel(chatKeeps(gateway)).pins(contactId)].reverse()
}

/** The list itself: a pin shows its message, × unpins it. */
function PinnedList({ gateway, contactId, finder, onGo }: { gateway: GatewayModel; contactId: string; finder: ChatFinder; onGo: () => void }) {
  const pins = usePins(gateway, contactId)
  const list = useRef<HTMLUListElement>(null)
  const unpin = (pin: PinnedMessage) => {
    const keeps = chatKeeps(gateway)
    keeps.setPins(
      contactId,
      keeps.pins(contactId).filter((other) => other !== pin)
    )
    announce('Unpinned')
    // The row under the keyboard is gone: go on from the first.
    requestAnimationFrame(() => list.current?.querySelector('button')?.focus())
  }
  return (
    <ul ref={list} className="thin-scroll flex max-h-[min(360px,60vh)] flex-col overflow-y-auto">
      {pins.map((pin) => (
        <li key={`${pin.rowId ?? ''}:${pin.date ?? ''}:${pin.key}`} className="pinned-row flex items-center gap-1 rounded-[10px] pe-1 focus-within:bg-selection hover:bg-selection">
          <button
            type="button"
            onClick={() => {
              onGo()
              finder.goToPin(pin)
            }}
            className="flex min-h-11 min-w-0 flex-1 cursor-pointer flex-col justify-center rounded-[10px] px-2.5 py-1.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
          >
            <bdi className="max-w-full truncate text-[12px] text-secondary-ink">{pin.author}</bdi>
            <span dir={textDirection(pin.excerpt)} className="line-clamp-2 w-full text-start text-[13px] leading-[1.45] text-ink [overflow-wrap:anywhere] max-[699.98px]:text-[15px]">
              {pin.excerpt}
            </span>
          </button>
          <IconButton label="Unpin" icon={X} size={28} look="plain" className="pinned-remove pointer-coarse:size-11!" onClick={() => unpin(pin)} />
        </li>
      ))}
    </ul>
  )
}

/** The pin in the bar, while something is pinned and the conversation has loaded. */
export function PinnedButton({ gateway, contactId, finder, size }: { gateway: GatewayModel; contactId: string; finder: ChatFinder | null; size: number }) {
  const count = usePins(gateway, contactId).length
  const [open, setOpen] = useState(false)
  const jumped = useRef(false)
  if (!finder || count === 0) return null
  const label = count === 1 ? '1 Pinned Message' : `${count} Pinned Messages`
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        jumped.current = false
        setOpen(next)
      }}
    >
      <PopoverTrigger asChild>
        <IconButton label={label} icon={Pin} look="plain" size={size} className="chat-header-glass chat-header-tool" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        aria-label={label}
        className="w-[min(340px,calc(100vw-24px))] bg-floating p-1.5"
        // To the message it went to, not back to the pin.
        onCloseAutoFocus={(event) => jumped.current && event.preventDefault()}
      >
        <p className="px-2.5 pt-1.5 pb-1 text-[12px] font-medium text-secondary-ink">Pinned</p>
        <PinnedList
          gateway={gateway}
          contactId={contactId}
          finder={finder}
          onGo={() => {
            jumped.current = true
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

/** For a phone's ⋯, whose bar has no room for the pin: the same list in a sheet. None when nothing is pinned. */
export function usePinnedEntries(shell: ShellUI, gateway: GatewayModel, contactId: string, finder: ChatFinder | null): MenuEntry[] {
  const count = usePins(gateway, contactId).length
  if (!shell.isPhone || !finder || count === 0) return []
  return [{ kind: 'item', label: 'Pinned Messages…', icon: Pin, onSelect: () => shell.showDialog((close) => <PinnedSheet gateway={gateway} contactId={contactId} finder={finder} close={close} />) }]
}

function PinnedSheet({ gateway, contactId, finder, close }: { gateway: GatewayModel; contactId: string; finder: ChatFinder; close: () => void }) {
  const count = usePins(gateway, contactId).length
  useEffect(() => {
    if (count === 0) close()
  }, [count, close])
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent aria-describedby={undefined} className="gap-2 bg-floating p-3 pt-5">
        <DialogTitle className="px-2.5 text-[17px]">Pinned Messages</DialogTitle>
        <PinnedList gateway={gateway} contactId={contactId} finder={finder} onGo={close} />
      </DialogContent>
    </Dialog>
  )
}
