/**
 * Port of UsualUI/Thread/MessageActions.swift's `MessageRow`, MessageLongPress.swift and
 * MessageMenuSheet.swift, for a page: a message in a conversation with its actions. A bar on
 * hover (or focus) with React, Reply, ⋯ and the time; the full menu on right-click and on touch
 * and hold, where it also has the time and Select Text; its reactions underneath, and Stop Reading under the message being read aloud.
 */
import { Ellipsis, Forward, Reply, Smile, SmilePlus, Square } from 'lucide-react'
import { type CSSProperties, type ReactNode, useContext, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { IconButton } from '@/components/IconButton'
import { ContextMenuEntries, DropdownMenuEntries } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { readAloud, stopReadAloud, useReadAloud } from '@/features/voice/readAloud'
import { SaveMessagePrompt } from '@/features/snippets/SaveMessagePrompt'
import { useShell } from '@/features/shell/ShellContext'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { cn } from '@/lib/utils'
import { dateText, timeOf } from '@/features/thread/dateLabels'
import { ReplyTools } from '@/features/thread/ReplyTools'
import { ReplyToolsContext } from '@/features/thread/replyToolsModel'
import { MessageActionsContext, MessageBranchContext, messageMenu, moreReactions, quickReactions } from '@/features/thread/messageActions'
import { pickedIn, wordsOf } from '@/features/thread/pickedWords'

/** The words picked inside `element`, if the selection is there. */
export function selectionIn(element: HTMLElement | null): string {
  // Looked for in the whole conversation: words picked across two messages belong to neither.
  const picked = element && pickedIn(element.closest('[role="log"]') ?? element)
  return picked && picked.row === element ? wordsOf(picked) : ''
}

const touches = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches

/** Selects a message's own words, with the browser's handles to change what's picked. */
function selectWords(content: HTMLElement | null) {
  // A reply with pictures between its words is in more than one bubble.
  const words = content?.querySelectorAll('[data-message-words]')
  if (words?.length) window.getSelection()?.setBaseAndExtent(words[0], 0, words[words.length - 1], words[words.length - 1].childNodes.length)
}

/** What the reactions open against: the bar, or the message itself on a phone, which has no bar. */
function PickerAnchor({ active, children }: { active: boolean; children: ReactNode }) {
  return active ? <PopoverAnchor asChild>{children}</PopoverAnchor> : children
}

export function MessageRow({
  item,
  text,
  author,
  mention = null,
  isMine,
  readsAloud = false,
  readingKey,
  bubbleInset = 0,
  children
}: {
  item: TranscriptItem
  /** The words Copy takes. */
  text: string
  /** Who wrote it, which screen readers say first: "You", the Bot or a room member. */
  author: string
  /** Rooms only: the member's handle, which a quote of its words mentions. */
  mention?: string | null
  /** Your own messages sit on the right, so their reactions do too. */
  isMine: boolean
  /** A Bot's words can be read aloud; your own messages and command output can't. */
  readsAloud?: boolean
  /** Which message Read Aloud reads, across chats. */
  readingKey: string
  /** How far the bubble starts from the row's edge: a room member's avatar sits before it. */
  bubbleInset?: number
  children: ReactNode
}) {
  const actions = useContext(MessageActionsContext)
  const branch = useContext(MessageBranchContext)
  const used = useContext(ReplyToolsContext)
  const { isPhone, showDialog } = useShell()
  const { readingId } = useReadAloud()
  const row = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [selection, setSelection] = useState('')
  /** The reactions, open: the quick ones from the bar, or all of them from the menu, which has the quick ones itself. */
  const [picking, setPicking] = useState<'quick' | 'all' | null>(null)
  // The menu is worked out as it opens: what Undo or Try Again apply to changes without this row changing.
  const [, setOpenings] = useState(0)
  const [besideShortcuts, setBesideShortcuts] = useState(false)
  const opening = (open: boolean, fromBar = false) => {
    if (!open) return
    // Container queries can hide the shortcuts in a split pane, even in a wide window.
    setBesideShortcuts(fromBar && !!row.current?.querySelector<HTMLElement>('.message-extra')?.getClientRects().length)
    setSelection(selectionIn(row.current))
    setOpenings((count) => count + 1)
  }
  const isReading = readsAloud && readingId === readingKey
  const time = item.date === null ? null : timeOf(item.date)

  const copy = () => {
    if (!navigator.clipboard?.writeText) return announce('Copy unavailable in this browser')
    void navigator.clipboard.writeText(text).then(() => announce('Copied'), () => announce('Couldn’t copy. Select the text and try again.'))
  }
  const toggleReading = () => (isReading ? stopReadAloud() : readAloud(text, readingKey))
  // The shell draws it, so it stays open when this row leaves the page.
  const saveAsPrompt = () => showDialog((close) => <SaveMessagePrompt text={text} close={close} />)
  // A finger's long press opens this menu, so it can't pick words: the menu starts the selection for it.
  const selectText = isPhone || touches() ? () => setTimeout(() => selectWords(content.current)) : null
  const entries = actions
    ? messageMenu(actions, { said: item.date === null || (!selectText && besideShortcuts) ? null : dateText(new Date(item.date)), besideShortcuts, selectText, item, branch, text, readsAloud: readsAloud && text.trim() !== '', isReading, selection, copy, readAloud: toggleReading, saveAsPrompt, pickReaction: () => setPicking('all') })
    : []
  const canReact = actions?.canReact(item) ?? false
  const reactions = item.reactions

  return (
    <ContextMenu onOpenChange={opening}>
      <ContextMenuTrigger asChild disabled={!actions}>
        <article ref={row} aria-label={time ? `${author}, ${time}` : author} data-item-id={item.id} data-quote-author={author} data-quote-mention={mention ?? undefined} className={cn('message-row relative flex w-full min-w-0 flex-col', isMine ? 'items-end max-[699.98px]:pl-16' : 'items-start')}>
          <ReactionPicker showing={picking} onClose={() => setPicking(null)} onPick={(emoji) => actions?.react(emoji, item)} picked={reactions.find((reaction) => !reaction.byAgent)?.emoji ?? null}>
            <div className={cn('message-beside flex w-full min-w-0 items-end gap-2', isMine ? 'flex-row-reverse' : 'flex-row')} style={{ '--bubble-inset': `${bubbleInset}px` } as CSSProperties}>
              <PickerAnchor active={isPhone}>
                <div ref={content} className={cn('message-content flex min-w-0 flex-col', isMine ? 'items-end' : 'items-start')}>{children}</div>
              </PickerAnchor>
              {used && !isPhone && <ReplyTools used={used} className="mb-2" />}
              {actions && !isPhone && (
                <PickerAnchor active>
                  <div className={cn('message-actions flex shrink-0 items-center gap-0.5 pb-1.5', isMine ? 'flex-row-reverse' : 'flex-row')}>
                    {canReact && <IconButton label="React" icon={Smile} look="plain" size={26} className="message-action message-extra" onClick={() => setPicking('quick')} />}
                    <IconButton label="Reply" icon={isMine ? Forward : Reply} look="plain" size={26} className="message-action message-extra" onClick={() => actions.reply(item)} />
                    <DropdownMenu onOpenChange={(open) => opening(open, true)}>
                      <DropdownMenuTrigger asChild>
                        <IconButton label="More" icon={Ellipsis} look="plain" size={26} className="message-action" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align={isMine ? 'end' : 'start'} sideOffset={4} className="min-w-[202px]">
                        <DropdownMenuEntries entries={entries} />
                      </DropdownMenuContent>
                    </DropdownMenu>
                    {time && <span className="message-time px-1 text-[11.5px] whitespace-nowrap text-secondary-ink tabular-nums">{time}</span>}
                  </div>
                </PickerAnchor>
              )}
            </div>
          </ReactionPicker>
          {reactions.length > 0 && <Reactions item={item} isMine={isMine} inset={bubbleInset} />}
          {/* A phone has no bar, and beside the bubble the mark would narrow it. */}
          {used && isPhone && (
            <div className="mt-1 flex items-center gap-1.5 pl-2 text-[11.5px] text-secondary-ink">
              {time && <span aria-hidden="true" className="tabular-nums">{time}</span>}
              <ReplyTools used={used} />
            </div>
          )}
          {isReading && (
            <button
              type="button"
              onClick={stopReadAloud}
              title="Stop reading this message aloud"
              style={{ marginLeft: isMine ? 0 : bubbleInset }}
              className="mt-1 flex cursor-pointer items-center gap-1 rounded-full bg-selection px-2.5 py-1 text-[12px] font-medium text-ink outline-none hover:bg-bubble focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <Square className="size-3 fill-current" aria-hidden="true" /> Stop Reading
            </button>
          )}
        </article>
      </ContextMenuTrigger>
      {actions && (
        <ContextMenuContent className="min-w-[216px]" collisionPadding={8}>
          <ContextMenuEntries entries={entries} />
        </ContextMenuContent>
      )}
    </ContextMenu>
  )
}

/** System capsules under the message; yours on your side. Your own takes your reaction back when pressed. */
function Reactions({ item, isMine, inset }: { item: TranscriptItem; isMine: boolean; inset: number }) {
  const actions = useContext(MessageActionsContext)
  const name = actions?.agentName ?? 'The Bot'
  return (
    <div className={cn('-mt-1 flex gap-1', isMine ? 'justify-end pr-2' : 'pl-2')} style={{ marginLeft: isMine ? 0 : inset }}>
      {item.reactions.map((reaction) => {
        const said = reaction.byAgent ? `${name} reacted ${reaction.emoji}` : `You reacted ${reaction.emoji}`
        const mine = !reaction.byAgent && actions?.canReact(item)
        return (
          <Tooltip key={`${reaction.byAgent}${reaction.emoji}`}>
            <TooltipTrigger asChild>
              {mine ? (
                <button type="button" aria-label={`${said}. Remove it`} onClick={() => actions?.react(null, item)} className="cursor-pointer rounded-full border border-border bg-floating px-1.5 text-[13px] leading-6 shadow-float outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  {reaction.emoji}
                </button>
              ) : (
                <span role="img" aria-label={said} tabIndex={0} className="rounded-full border border-border bg-floating px-1.5 text-[13px] leading-6 shadow-float outline-none">
                  {reaction.emoji}
                </span>
              )}
            </TooltipTrigger>
            <TooltipContent>{reaction.byAgent ? `From ${name}` : 'Your reaction'}</TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}

/** Five quick reactions and more behind +, or all of them at once. */
function ReactionPicker({ showing, onClose, onPick, picked, children }: { showing: 'quick' | 'all' | null; onClose: () => void; onPick: (emoji: string) => void; picked: string | null; children: ReactNode }) {
  const [more, setMore] = useState(false)
  const all = more || showing === 'all'
  const emoji = all ? [...quickReactions, ...moreReactions] : quickReactions
  const close = () => {
    onClose()
    setMore(false)
  }
  return (
    <Popover open={showing !== null} onOpenChange={(open) => !open && close()}>
      {children}
      <PopoverContent className={cn('w-auto max-w-72 p-1.5', all ? 'rounded-[18px]' : 'rounded-full')} side="top" collisionPadding={8} aria-label="Reactions">
        <div className="flex flex-wrap gap-0.5">
          {emoji.map((value) => (
            <button
              key={value}
              type="button"
              aria-label={`React ${value}`}
              aria-pressed={picked === value}
              onClick={() => {
                onPick(value)
                close()
              }}
              className={cn('flex size-8 cursor-pointer items-center justify-center rounded-full text-[19px] outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:size-11', picked === value && 'bg-selection')}
            >
              {value}
            </button>
          ))}
          {!all && (
            <button type="button" aria-label="More reactions" title="More reactions" onClick={() => setMore(true)} className="flex size-8 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:size-11">
              <SmilePlus className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
