/**
 * What's right of the name in the chat's bar (ThreadPane.swift's `moreMenu` and its computer,
 * browser and terminal buttons, LiveButton.swift): a Bot's browser, computer and terminal and Share,
 * or one ⋯ with all of them on a phone and for touch, and beside Share in a narrow chat. `chatHeader.css` picks which.
 */
import { AudioLines, Ellipsis, Globe, type LucideIcon, Monitor, Share, SquareTerminal, UserRound } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useScreenButtons } from '@/features/screen/ScreenView'
import { chatLinkEntries } from '@/features/shell/chatLinks'
import { withShortcut } from '@/features/shell/keyboard'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { useTerminalButton } from '@/features/terminal/TerminalDrawer'
import type { ChatFinder } from '@/features/thread/chatFinder'
import { useChatMoreEntries } from '@/features/thread/chatMore'
import { askExportChat } from '@/features/thread/ExportChatSheet'
import { usePinnedEntries } from '@/features/thread/PinnedMessages'
import { offersExport } from '@/model/chat/chatExport'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useThread } from '@/model/react'
import { cn } from '@/lib/utils'

interface Tool {
  label: string
  /** What the ⋯ menu calls it: the chat's own name is above it already. */
  title: string
  tip: string
  icon: LucideIcon
  working: boolean
  isOn?: boolean
  open: () => void
}

/** What the Bot has, each with whether it's using it now. No terminal on a phone, as on iPhone; a room has none of them. */
export function useTools(gateway: GatewayModel, contact: Contact | null): Tool[] {
  const shell = useShell()
  const navigation = useShellNavigation()
  const { computer, browser } = useScreenButtons(gateway.id, contact?.id ?? '')
  const terminal = useTerminalButton(gateway.id, contact?.id ?? '')
  if (contact?.kind !== 'agent') return []
  const { name } = contact
  const shown = shell.terminalShown
  const tools: Tool[] = []
  if (browser) {
    tools.push({ label: `${name}’s Browser`, title: 'Browser', tip: browser.working ? `${name} is browsing` : `${name}’s browser`, icon: Globe, working: browser.working, open: () => navigation.openScreen('browser') })
  }
  if (computer) {
    tools.push({ label: `${name}’s Computer`, title: 'Computer', tip: computer.working ? `${name} is using its computer` : `${name}’s computer`, icon: Monitor, working: computer.working, open: () => navigation.openScreen('computer') })
  }
  if (terminal && !shell.isPhone) {
    tools.push({
      label: `${name}’s Terminal`,
      title: shown ? 'Hide Terminal' : 'Terminal',
      tip: withShortcut(terminal.working ? `${name} is running a command` : shown ? 'Hide Terminal' : 'Show Terminal', 'terminal'),
      icon: SquareTerminal,
      working: terminal.working,
      isOn: shown,
      open: () => shell.setTerminalShown(!shown)
    })
  }
  return tools
}

const menuLook = 'max-w-[min(320px,calc(100vw-24px))] min-w-52 bg-floating shadow-float'

export function ChatTools({ gateway, contact, finder, size }: { gateway: GatewayModel; contact: Contact; finder: ChatFinder | null; size: number }) {
  const shell = useShell()
  const tools = useTools(gateway, contact)
  return (
    <div className="flex items-center justify-end gap-0.5">
      {!shell.isPhone && (
        <div className="chat-tools flex items-center gap-0.5">
          {tools.map((tool) => (
            <IconButton
              key={tool.title}
              label={tool.label}
              tip={tool.tip}
              icon={tool.icon}
              look="plain"
              size={size}
              pressed={tool.isOn}
              onClick={tool.open}
              className="chat-header-glass chat-header-tool"
              badge={tool.working ? <InUse className="right-0 bottom-0 size-[8px]" /> : undefined}
              aria-description={tool.working ? 'In use' : undefined}
            />
          ))}
        </div>
      )}
      <MoreMenu gateway={gateway} contact={contact} tools={tools} finder={finder} size={size} />
      {!shell.isPhone && <ShareMenu gateway={gateway} contact={contact} />}
    </div>
  )
}

/** The online dot on something the Bot is using. */
function InUse({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('absolute rounded-full bg-online ring-2 ring-pane', className)} />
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
        <button type="button" aria-label="Share" className="chat-share chat-header-glass ms-1 flex h-9 w-[72px] shrink-0 cursor-pointer items-center justify-center rounded-full text-[14px] font-medium outline-none">
          Share
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={menuLook}>
        <DropdownMenuEntries entries={entries} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** ⋯: everything else about this chat, in one menu. The dot says the Bot is using something in it. */
function MoreMenu({ gateway, contact, tools, finder, size }: { gateway: GatewayModel; contact: Contact; tools: Tool[]; finder: ChatFinder | null; size: number }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const isBot = contact.kind === 'agent'
  const thread = useThread(isBot ? contact.id : null)
  const more = useChatMoreEntries(shell, gateway, contact, thread)
  const pins = usePinnedEntries(shell, gateway, contact.id, finder)
  const inUse = tools.filter((tool) => tool.working)
  const entries = (): MenuEntry[] => [
    { kind: 'item', label: isBot ? 'View Profile' : 'Room Details', icon: UserRound, onSelect: () => navigation.toggleDetails() },
    ...(isBot && thread?.phase === 'ready' && shell.calling !== contact.id ? [{ kind: 'item', label: 'Voice Call', icon: AudioLines, onSelect: () => shell.startCall(contact.id) } as const] : []),
    separator,
    ...tools.map((tool): MenuEntry => ({ kind: 'item', label: tool.title, icon: tool.icon, detail: tool.working ? 'In use' : undefined, onSelect: tool.open })),
    separator,
    ...pins,
    ...more()
  ]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label="More"
          aria-description={inUse.length > 0 ? `${inUse.map((tool) => tool.title).join(' and ')} in use` : undefined}
          className="chat-more chat-header-glass chat-header-tool relative shrink-0 cursor-pointer items-center justify-center rounded-full outline-none"
          style={{ width: size, height: size }}
        >
          <Ellipsis className={size > 40 ? 'size-5' : 'size-[17px]'} aria-hidden="true" />
          {inUse.length > 0 && <InUse className={size > 40 ? 'right-0.5 bottom-0.5 size-[9px]' : 'right-0 bottom-0 size-[8px]'} />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={menuLook}>
        <DropdownMenuEntries entries={entries()} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
