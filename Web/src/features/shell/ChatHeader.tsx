/**
 * Port of the chat's bar in UsualUI/Thread/ThreadPane.swift (`NamePill`, `namePill`), for Bots and
 * rooms alike (RoomPane.swift uses the same bar).
 *
 * The name in the exact middle opens the profile or the room's details (⌃⌘I); under it, the link's
 * state once it has held a moment. On the left, Sessions and what's pinned, or Back on a phone; on
 * the right, the Bot's tools and Share, or one ⋯ (`ChatTools`). One bar for both layouts, so the
 * name stays the same button as the window crosses the phone's width. At rest a wide page shows only
 * the name and Share: the others come with the pointer or the keyboard (`chatHeader.css`), and the
 * profile, the search palette and their shortcuts reach the same things.
 */
import { ChevronLeft, History, ListTree, ShieldCheck } from 'lucide-react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { ContextMenuEntries, separator } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useConnectionNoticed } from '@/features/composer/ConnectionNotice'
import { type LinkNote, linkNote } from '@/gateway/linkStatus'
import { chatLinkEntries } from '@/features/shell/chatLinks'
import { ChatTools } from '@/features/shell/ChatTools'
import { withShortcut } from '@/features/shell/keyboard'
import { LinkNoteLine, useDelayedNote } from '@/features/shell/LinkNotes'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { useShortcut } from '@/features/shell/useShortcuts'
import { showSessions, useSessionsOpening } from '@/features/sessions/Sessions'
import { showChatOutline } from '@/features/thread/ChatOutline'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import { PauseStatus } from '@/features/pause/Pausing'
import { showApprovalSettings } from '@/features/thread/ApprovalSettings'
import { NotAskingButton } from '@/features/thread/NotAsking'
import { askNewChat } from '@/features/thread/NewChat'
import { PinnedButton } from '@/features/thread/PinnedMessages'
import { newChatUnavailable } from '@/model/chat/freshChat'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useThread } from '@/model/react'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import '@/components/stateMotion.css'
import './chatHeader.css'

/** The bar's buttons on a wide page, and on a phone. */
const toolSize = 36
const phoneToolSize = 44

export function ChatHeader({ gateway, contact, members, panelShown }: { gateway: GatewayModel; contact: Contact; members: Contact[]; panelShown: boolean }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const thread = useThread(contact.kind === 'agent' ? contact.id : null)
  const delayed = useDelayedNote(linkNote(gateway.linkState, thread?.isCatchingUp ?? false))
  // Once the strip above the message box says why, the name has nothing to add.
  const note = useConnectionNoticed(gateway.linkState) ? null : delayed
  const { isPhone } = shell
  const isBot = contact.kind === 'agent'
  const finder = useLoadedFinder(contact.id)
  const nameMenu = chatLinkEntries(gateway.id, contact.id)
  if (isBot && thread) nameMenu.push(separator, { kind: 'item', label: 'Approvals…', icon: ShieldCheck, onSelect: () => showApprovalSettings(shell, gateway, contact.id) })
  const sessions = () => { if (thread) showSessions(shell, gateway, contact, thread) }
  const outline = () => { if (thread && finder) showChatOutline(shell, gateway, contact, thread) }
  useSessionsOpening(shell, gateway, contact, thread)
  useShortcut('sessions', sessions, !!thread)
  useShortcut('chatOutline', outline, !!thread && !!finder)
  useShortcut('newChat', () => {
    if (!thread || newChatUnavailable(gateway, thread, contact.name)) return false
    askNewChat(shell, gateway, contact, thread)
  }, !!thread)
  const detailsLabel = isBot ? (panelShown ? 'Hide Profile' : 'Show Profile') : panelShown ? 'Hide Room Details' : 'Show Room Details'

  return (
    <header className="chat-header relative z-[5] shrink-0" data-phone={isPhone || undefined}>
      <div className="flex items-center gap-0.5">
        {isPhone ? (
          <>
            <IconButton label="Chats" tip="Back to Chats" icon={ChevronLeft} look="plain" size={phoneToolSize} className="chat-header-glass" onClick={() => navigation.closeChat()} />
            {isBot && <NotAskingButton gateway={gateway} contact={contact} phone />}
          </>
        ) : (
          <>
            {isBot && <NotAskingButton gateway={gateway} contact={contact} />}
            {thread && <IconButton label="Sessions" tip={withShortcut('Sessions', 'sessions')} look="plain" size={toolSize} icon={History} onClick={sessions} className="chat-header-glass chat-header-tool" />}
            <PinnedButton gateway={gateway} contactId={contact.id} finder={finder} size={toolSize} />
            {thread && finder && (
              <div className="chat-tools flex">
                <IconButton label="Go To" tip={withShortcut('Go to a message, heading or day', 'chatOutline')} look="plain" size={toolSize} icon={ListTree} onClick={outline} className="chat-header-glass chat-header-tool" />
              </div>
            )}
          </>
        )}
      </div>
      {/* Right-click the name for its links and the current chat’s approval choices. */}
      <div className="chat-identity flex min-w-0 items-center rounded-full">
        <ContextMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <ContextMenuTrigger asChild>
                <NamePill contact={contact} members={members} note={note} phone={isPhone} onClick={() => navigation.toggleDetails()} pressed={panelShown} hint={isBot ? 'Shows routines and details' : 'Shows who’s in the room'} />
              </ContextMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom">{withShortcut(detailsLabel, 'details')}</TooltipContent>
          </Tooltip>
          <ContextMenuContent className="min-w-52 bg-floating shadow-float">
            <ContextMenuEntries entries={nameMenu} />
          </ContextMenuContent>
        </ContextMenu>
        {isBot && <PauseStatus key={contact.id} gateway={gateway} contact={contact} />}
      </div>
      <ChatTools gateway={gateway} contact={contact} finder={finder} size={isPhone ? phoneToolSize : toolSize} />
    </header>
  )
}

/** Avatar and name in a capsule; a button that opens the profile or the room's details. */
function NamePill({
  contact,
  members,
  note,
  phone,
  pressed,
  hint,
  onClick,
  ...rest
}: {
  contact: Contact
  members: Contact[]
  note: LinkNote | null
  phone: boolean
  pressed: boolean
  hint: string
  onClick: () => void
} & React.ComponentProps<'button'>) {
  return (
    <button type="button" {...rest} onClick={onClick} aria-expanded={pressed} aria-description={hint} className={cn('chat-name min-w-0 cursor-pointer rounded-full text-left outline-none', phone ? 'h-11 pr-4 pl-2' : 'h-[41px] pr-4 pl-[9px]')}>
      <span key={contact.id} className="chat-name-content flex min-w-0 items-center gap-2">
        <ContactAvatar contact={contact} members={members} size={phone ? 28 : 23} />
        <span className="flex min-w-0 flex-col">
          <span role="heading" aria-level={1} dir={textDirection(contact.name)} className={cn('truncate text-start font-medium text-ink', phone ? 'text-[17px] leading-[22px]' : 'text-[15px] leading-5')}>
            {contact.name}
          </span>
          {note && <LinkNoteLine note={note} className={cn('state-in', phone && 'text-[12px]', textDirection(contact.name) === 'rtl' && 'self-end')} />}
        </span>
      </span>
    </button>
  )
}
