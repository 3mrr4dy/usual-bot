/**
 * Port of the chat's bar in UsualUI/Thread/ThreadPane.swift (`NamePill`, `namePill`, `moreMenu`,
 * the computer, browser and terminal buttons) and UsualUI/Thread/LiveButton.swift, for Bots and
 * rooms alike (RoomPane.swift uses the same bar).
 *
 * The name in the middle opens the profile or the room's details (⌃⌘I); under it, the link's state
 * once it has held a moment. On the right a Bot's browser, computer and terminal, each with a dot
 * while the Bot uses it, shown when the pointer or keyboard is on the bar (`chatHeader.css`), then
 * Share. On a phone, Back to the list on the left and ⋯ on the right.
 */
import { ChevronLeft, Ellipsis, Globe, History, ListTree, Monitor, Share, SquareTerminal, UserRound, AudioLines } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { IconButton } from '@/components/IconButton'
import { ContextMenuEntries, DropdownMenuEntries, type MenuEntry } from '@/components/menu'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { type LinkNote, linkNote } from '@/gateway/linkStatus'
import { chatLinkEntries } from '@/features/shell/chatLinks'
import { withShortcut } from '@/features/shell/keyboard'
import { LinkNoteLine, useDelayedNote } from '@/features/shell/LinkNotes'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { useShortcut } from '@/features/shell/useShortcuts'
import { showSessions } from '@/features/sessions/Sessions'
import { showChatOutline } from '@/features/thread/ChatOutline'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import { askExportChat } from '@/features/thread/ExportChatSheet'
import { askNewChat } from '@/features/thread/NewChat'
import { offersExport } from '@/model/chat/chatExport'
import { newChatUnavailable } from '@/model/chat/freshChat'
import { useScreenButtons } from '@/features/screen/ScreenView'
import { useTerminalButton } from '@/features/terminal/TerminalDrawer'
import { useChatMoreEntries } from '@/features/thread/chatMore'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useThread } from '@/model/react'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import './chatHeader.css'

/** The bar's buttons on a wide page, and on a phone. */
const toolSize = 30
const phoneToolSize = 44

export function ChatHeader({ gateway, contact, members, panelShown }: { gateway: GatewayModel; contact: Contact; members: Contact[]; panelShown: boolean }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const thread = useThread(contact.kind === 'agent' ? contact.id : null)
  const note = useDelayedNote(linkNote(gateway.linkState, thread?.isCatchingUp ?? false))
  const isBot = contact.kind === 'agent'
  const finder = useLoadedFinder(contact.id)
  const sessions = () => { if (thread) showSessions(shell, gateway, contact, thread) }
  const outline = () => { if (thread && finder) showChatOutline(shell, gateway, contact, thread) }
  useShortcut('sessions', sessions, !!thread)
  useShortcut('chatOutline', outline, !!thread && !!finder)
  useShortcut('newChat', () => {
    if (!thread || newChatUnavailable(gateway, thread, contact.name)) return false
    askNewChat(shell, gateway, contact, thread)
  }, !!thread)
  const detailsLabel = isBot ? (panelShown ? 'Hide Profile' : 'Show Profile') : panelShown ? 'Hide Room Details' : 'Show Room Details'

  if (shell.isPhone) {
    return (
      // The name between Back and the buttons, centred in the room they leave.
      <header className="flex h-[60px] shrink-0 items-center gap-2 bg-pane px-3 max-[360px]:gap-1 max-[360px]:px-2">
        <IconButton label="Chats" tip="Back to Chats" icon={ChevronLeft} size={phoneToolSize} className="chat-header-glass" onClick={() => navigation.closeChat()} />
        <div className="flex min-w-0 flex-1 justify-center">
          <NamePill contact={contact} members={members} note={note} phone onClick={() => navigation.toggleDetails()} hint={isBot ? 'Shows routines and details' : 'Shows who’s in the room'} />
        </div>
        <div className="flex shrink-0 items-center gap-2 max-[360px]:gap-1">
          {isBot && <ScreenButtons gateway={gateway} contact={contact} phone />}
          <PhoneMore gateway={gateway} contact={contact} canCall={isBot && thread?.phase === 'ready' && shell.calling !== contact.id} />
        </div>
      </header>
    )
  }

  return (
    <header className="chat-header @container relative z-[5] shrink-0">
      <div className="flex items-center gap-0.5">
        {thread && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" aria-label="Sessions" onClick={sessions} className="flex h-[30px] cursor-pointer items-center gap-1.5 rounded-full px-2 text-[13px] text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
                  <History className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  <span className="hidden @[680px]:inline">Sessions</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{withShortcut('Sessions', 'sessions')}</TooltipContent>
            </Tooltip>
            {finder && <IconButton label="Go To" tip={withShortcut('Go to a message, heading or day', 'chatOutline')} look="plain" size={toolSize} icon={ListTree} onClick={outline} className="chat-header-tool hidden @[420px]:inline-flex" />}
          </>
        )}
      </div>
      {/* Right-click the name: Open in New Window and Copy Link, as on its sidebar row. */}
      <ContextMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <ContextMenuTrigger asChild>
              <NamePill contact={contact} members={members} note={note} onClick={() => navigation.toggleDetails()} pressed={panelShown} hint={isBot ? 'Shows routines and details' : 'Shows who’s in the room'} />
            </ContextMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">{withShortcut(detailsLabel, 'details')}</TooltipContent>
        </Tooltip>
        <ContextMenuContent className="min-w-52 bg-floating shadow-float">
          <ContextMenuEntries entries={chatLinkEntries(gateway.id, contact.id)} />
        </ContextMenuContent>
      </ContextMenu>
      <div className="flex items-center justify-end gap-0.5">
        {isBot && (
          <>
            <ScreenButtons gateway={gateway} contact={contact} />
            <TerminalButton gateway={gateway} contact={contact} />
          </>
        )}
        <ShareMenu gateway={gateway} contact={contact} />
      </div>
    </header>
  )
}

/** Share: this chat's link, its window and its export. Nothing here publishes the chat: the link opens only where this page is signed in. */
function ShareMenu({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const shell = useShell()
  const thread = useThread(contact.kind === 'agent' ? contact.id : null)
  const entries: MenuEntry[] = chatLinkEntries(gateway.id, contact.id)
  if (offersExport(gateway, thread)) {
    entries.push({ kind: 'item', label: 'Export Chat…', icon: Share, onSelect: () => askExportChat(shell, gateway, contact, thread) })
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label="Share" className="chat-header-glass ml-1 flex h-[30px] shrink-0 cursor-pointer items-center justify-center rounded-full px-2 text-[13px] text-secondary-ink outline-none hover:text-ink data-[state=open]:text-ink @[480px]:px-3">
          <Share className="size-[15px] @[480px]:hidden" strokeWidth={1.75} aria-hidden="true" />
          <span className="hidden @[480px]:inline">Share</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52 bg-floating shadow-float">
        <DropdownMenuEntries entries={entries} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Avatar and name in a capsule; a button that opens the profile or the room's details. */
export function NamePill({
  contact,
  members,
  note,
  phone = false,
  pressed,
  hint,
  onClick,
  ...rest
}: {
  contact: Contact
  members: Contact[]
  note: LinkNote | null
  phone?: boolean
  pressed?: boolean
  hint?: string
  onClick: () => void
} & React.ComponentProps<'button'>) {
  const avatar = phone ? 28 : 23
  return (
    <button
      type="button"
      {...rest}
      onClick={onClick}
      aria-expanded={pressed}
      aria-description={hint}
      className={cn(
        'chat-name min-w-0 cursor-pointer rounded-full text-left outline-none',
        phone ? 'h-11 max-w-full pr-4 pl-2 max-[360px]:pr-2 max-[360px]:pl-1.5' : 'h-[41px] max-w-[min(420px,100%)] pr-4 pl-[9px]'
      )}
    >
      <span key={contact.id} className="chat-name-content flex min-w-0 items-center gap-2 max-[360px]:gap-1">
        <ContactAvatar contact={contact} members={members} size={avatar} />
        <span className="flex min-w-0 flex-col">
          <span role="heading" aria-level={1} dir={textDirection(contact.name)} className={cn('truncate text-start font-medium text-ink', phone ? 'text-[17px]' : 'text-[15px] leading-5')}>
            {contact.name}
          </span>
          {note && <LinkNoteLine note={note} className={phone ? 'text-[12px]' : undefined} />}
        </span>
      </span>
    </button>
  )
}

/** A round button for something the Bot has, with the online dot while the Bot is using it. */
function LiveButton({ label, tip, icon, working, isOn, phone = false, onClick }: { label: string; tip: string; icon: LucideIcon; working: boolean; isOn?: boolean; phone?: boolean; onClick: () => void }) {
  return (
    <IconButton
      label={label}
      tip={tip}
      icon={icon}
      look={phone ? 'round' : 'plain'}
      size={phone ? phoneToolSize : toolSize}
      pressed={isOn}
      onClick={onClick}
      data-working={working || undefined}
      className={cn(phone ? 'chat-header-glass' : 'chat-header-tool', isOn && 'text-ink')}
      badge={working ? <span aria-hidden="true" className={cn('absolute rounded-full bg-online', phone ? 'right-0.5 bottom-0.5 size-[9px]' : 'right-[3px] bottom-[3px] size-[7px]')} /> : undefined}
      aria-description={working ? 'In use' : undefined}
    />
  )
}

function ScreenButtons({ gateway, contact, phone }: { gateway: GatewayModel; contact: Contact; phone?: boolean }) {
  const navigation = useShellNavigation()
  const { computer, browser } = useScreenButtons(gateway.id, contact.id)
  return (
    <>
      {browser && (
        <LiveButton
          label={`${contact.name}’s Browser`}
          tip={browser.working ? `${contact.name} is browsing` : `${contact.name}’s browser`}
          icon={Globe}
          working={browser.working}
          phone={phone}
          onClick={() => navigation.openScreen('browser')}
        />
      )}
      {computer && (
        <LiveButton
          label={`${contact.name}’s Computer`}
          tip={computer.working ? `${contact.name} is using its computer` : `${contact.name}’s computer`}
          icon={Monitor}
          working={computer.working}
          phone={phone}
          onClick={() => navigation.openScreen('computer')}
        />
      )}
    </>
  )
}

/** The terminal drawer's button (⌃`): open for every Bot's chat until you hide it. Not on a phone, as on iPhone. */
function TerminalButton({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const shell = useShell()
  const terminal = useTerminalButton(gateway.id, contact.id)
  if (!terminal) return null
  const shown = shell.terminalShown
  return (
    <LiveButton
      label={`${contact.name}’s Terminal`}
      tip={withShortcut(terminal.working ? `${contact.name} is running a command` : shown ? 'Hide Terminal' : 'Show Terminal', 'terminal')}
      icon={SquareTerminal}
      working={terminal.working}
      isOn={shown}
      onClick={() => shell.setTerminalShown(!shown)}
    />
  )
}

/** The phone's ⋯: the chat's other ways in. The message box has the call too. */
function PhoneMore({ gateway, contact, canCall }: { gateway: GatewayModel; contact: Contact; canCall: boolean }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const isBot = contact.kind === 'agent'
  const thread = useThread(isBot ? contact.id : null)
  const more = useChatMoreEntries(shell, gateway, contact, thread)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More"
          className="chat-header-glass inline-flex size-11 cursor-pointer items-center justify-center rounded-full text-ink outline-none"
        >
          <Ellipsis className="size-5" aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48 bg-floating shadow-float">
        <DropdownMenuItem onSelect={() => navigation.toggleDetails()}>
          <UserRound aria-hidden="true" />
          {isBot ? 'View Profile' : 'Room Details'}
        </DropdownMenuItem>
        {canCall && (
          <DropdownMenuItem onSelect={() => shell.startCall(contact.id)}>
            <AudioLines aria-hidden="true" />
            Voice Call
          </DropdownMenuItem>
        )}
        <DropdownMenuEntries entries={more()} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
