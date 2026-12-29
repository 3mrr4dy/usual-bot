/**
 * Port of UsualUI/Contacts/CommandPalette.swift: find a chat or a message, or run an action, from
 * the keyboard (⌘K, or the sidebar's Search). Chats by their newest message, then the few actions,
 * then the earlier chats (`EarlierSessions`) and messages that match (`SearchResults`), so a long
 * list of them doesn't push the actions out of sight. The web's own actions: Keyboard Shortcuts, the other gateway, Add Gateway,
 * the sidebar, a voice call with the open chat's Bot, and Routines (the Mac's ⇧⌘R, which a browser
 * keeps for reloading).
 */
import { Command as CommandPrimitive } from 'cmdk'
import {
  Activity as ActivityIcon,
  AudioLines,
  LayoutGrid,
  Clock,
  Contrast,
  Keyboard,
  LibraryBig,
  ListFilter,
  MailOpen,
  Moon,
  PanelLeft,
  Plus,
  Search,
  Server,
  Settings,
  Sun,
  UserPlus,
  X,
  type LucideIcon
} from 'lucide-react'
import { useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { Command, CommandGroup, CommandItem, CommandList, CommandShortcut } from '@/components/ui/command'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { formatCombo, isAppleKeyboard, type ShortcutId, shortcutLabels, shortcuts } from '@/features/shell/keyboard'
import { openLibrary } from '@/features/library/LibraryView'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { routeContactId } from '@/features/shell/routes'
import { useShell } from '@/features/shell/ShellContext'
import { Highlight } from '@/features/search/Highlight'
import { SearchResults } from '@/features/search/SearchResults'
import { EarlierSessions } from '@/features/sidebar/EarlierSessions'
import { findEarlierSessions } from '@/features/sidebar/EarlierSessionsSearch'
import { useTools } from '@/features/shell/ChatTools'
import { useLoadedFinder } from '@/features/thread/chatFinder'
import { paletteChatActions } from '@/features/thread/chatMore'
import { showEarlierChat } from '@/features/thread/NewChat'
import { gatewayName } from '@/features/sidebar/GatewayStatusButton'
import type { AppModel } from '@/model/AppModel'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { sessionLabels } from '@/model/chat/sessionLabels'
import { type Contact, hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'
import { markAllRead, unreadOnly } from '@/model/sidebar/unread'
import { appearance, type Appearance, setAppearance } from '@/theme/appearance'
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import { textDirection } from '@/lib/bidi'

interface Action {
  id: string
  title: string
  detail?: string
  /** Other words that find it, never shown. */
  keywords?: string
  icon: LucideIcon
  keys?: string
  run: () => void
}

/** The chats a palette search lists: those with every word in their name or last message. Names first, then the newest. */
export function paletteChats(contacts: Contact[], query: string): Contact[] {
  const words = searchWords(query)
  const rank = (contact: Contact) => {
    const name = foldForSearch(contact.name)
    return words.length && name.startsWith(words[0]) ? 0 : words.some((word) => name.includes(word)) ? 1 : 2
  }
  return contacts
    .filter((contact) => holds(words, `${contact.name}\n${contact.preview ?? ''}`))
    .sort((a, b) => rank(a) - rank(b) || (b.lastActive ?? 0) - (a.lastActive ?? 0))
}

/** Actions whose title or keywords have every word of the search in them; all of them with none. */
export function matchingActions<T extends { title: string; keywords?: string }>(actions: T[], query: string): T[] {
  const words = searchWords(query)
  return actions.filter((action) => holds(words, `${action.title}\n${action.keywords ?? ''}`))
}

function holds(words: string[], text: string): boolean {
  const folded = foldForSearch(text)
  return words.every((word) => folded.includes(word))
}

export function CommandPalette({ app, gateway, numbers }: { app: AppModel; gateway: GatewayModel; numbers: Map<string, number> }) {
  const shell = useShell()
  return (
    <Dialog open={shell.palette} onOpenChange={shell.setPalette}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        // As long as its list, down to 16 from the window's edge; a phone's sheet is placed by sheets.css.
        className="ui-palette top-4 flex max-h-[calc(100dvh-2rem)] w-[560px] translate-y-0 flex-col gap-0 overflow-hidden bg-floating p-0 sm:max-w-[560px]"
      >
        <DialogTitle className="sr-only">Search</DialogTitle>
        <DialogDescription className="sr-only">Search chats, messages and actions</DialogDescription>
        <PaletteBody app={app} gateway={gateway} numbers={numbers} close={() => shell.setPalette(false)} />
      </DialogContent>
    </Dialog>
  )
}

function PaletteBody({ app, gateway, numbers, close }: { app: AppModel; gateway: GatewayModel; numbers: Map<string, number> } & { close: () => void }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const route = useShellRoute()
  const [query, setQuery] = useState('')
  const apple = isAppleKeyboard()
  const openId = routeContactId(route)
  const open = openId ? gateway.contact(openId) : null
  const tools = useTools(gateway, open)
  const thread = useThread(open?.kind === 'agent' ? open.id : null)
  const finder = useLoadedFinder(open?.id ?? null)
  useModel(chatKeeps(gateway))
  useModel(sessionLabels(gateway))
  const contacts = gateway.sidebarContacts
  const byId = new Map([...gateway.hiddenBots, ...contacts].map((contact) => [contact.id, contact]))
  const membersOf = (contact: Contact) => contact.memberIds.flatMap((id) => byId.get(id) ?? [])
  const bots = contacts.filter((contact) => contact.kind === 'agent').length + gateway.hiddenBots.length
  const keys = (id: ShortcutId) => shortcutLabels(shortcuts[id], apple)[0]
  const current = appearance()
  const theme = (value: Appearance, title: string, icon: LucideIcon): Action => ({
    id: `theme-${value}`,
    title,
    detail: current === value ? 'Current' : undefined,
    icon,
    run: () => setAppearance(value)
  })

  const actions: Action[] = [
    { id: 'new-bot', title: 'New Bot', icon: UserPlus, keys: keys('newBot'), run: shell.newBot },
    ...(bots >= 2 ? [{ id: 'new-room', title: 'New Room', icon: Plus, keys: keys('newRoom'), run: shell.newRoom }] : []),
    { id: 'library', title: 'Library', detail: 'Files, images and links', icon: LibraryBig, keys: keys('library'), run: () => openLibrary(shell, gateway) },
    ...(contacts.some(hasUnread) ? [{ id: 'mark-all-read', title: 'Mark All as Read', icon: MailOpen, run: () => markAllRead(gateway) }] : []),
    { id: 'unread-only', title: unreadOnly.on ? 'Show All Chats' : 'Show Unread Only', icon: ListFilter, run: () => unreadOnly.toggle() },
    { id: 'settings', title: 'Settings', icon: Settings, keys: keys('settings'), run: () => navigation.openSettings() },
    {
      id: 'connections',
      title: 'Apps',
      detail: 'Connect and manage what your Bots use',
      keywords: 'connections mcp connectors servers integrations apps accounts oauth tools موصلات تطبيقات ربط',
      icon: LayoutGrid,
      run: () => navigation.openSettings('connections')
    },
    {
      id: 'activity',
      title: 'Activity',
      detail: 'Running, failed and upcoming work',
      keywords: 'work tasks jobs approvals failed running history scheduled نشاط مهام موافقات سجل',
      icon: ActivityIcon,
      run: () => navigation.openActivity()
    },
    { id: 'routines', title: 'Routines', icon: Clock, run: () => navigation.openRoutines() },
    { id: 'shortcuts', title: 'Keyboard Shortcuts', icon: Keyboard, keys: keys('keyboardShortcuts'), run: () => shell.setShortcutsSheet(true) },
    theme('system', 'Theme: System', Contrast),
    theme('light', 'Theme: Light', Sun),
    theme('dark', 'Theme: Dark', Moon),
    ...app.signedIn
      .filter((summary) => summary.id !== gateway.id)
      .map((summary) => ({
        id: `gateway-${summary.id}`,
        title: `Switch to ${gatewayName(summary)}`,
        detail: app.gatewaysWithNews.has(summary.id) ? 'New notifications' : undefined,
        icon: Server,
        run: () => navigation.openGateway(summary.id)
      })),
    ...(app.canAddGateway ? [{ id: 'add-gateway', title: 'Add Gateway…', icon: Plus, run: () => app.addGateway() }] : []),
    ...(shell.isPhone ? [] : [{ id: 'sidebar', title: shell.isRail ? 'Expand Sidebar' : 'Collapse Sidebar', icon: PanelLeft, keys: keys('toggleSidebar'), run: shell.toggleSidebar }]),
    ...(open?.kind === 'agent' && thread?.phase === 'ready' && shell.calling !== open.id
      ? [{ id: 'call', title: `Voice Call with ${open.name}`, icon: AudioLines, run: () => shell.startCall(open.id) }]
      : []),
    ...paletteChatActions(shell, gateway, open, thread, finder, {
      wide: !shell.isPhone, findKeys: keys('findInChat'), exportKeys: keys('exportChat'),
      sessionKeys: keys('sessions'), outlineKeys: keys('chatOutline'), newChatKeys: keys('newChat')
    }),
    ...tools.map((tool) => ({ id: `tool-${tool.title}`, title: tool.isOn ? tool.title : tool.label, icon: tool.icon, run: tool.open }))
  ]

  const chats = paletteChats(contacts, query)
  const shownActions = matchingActions(actions, query)
  const earlier = findEarlierSessions(gateway, byId.values(), query)
  const words = searchWords(query)
  const run = (action: () => void) => {
    close()
    action()
  }

  return (
    <Command shouldFilter={false} loop label="Search" className="h-auto min-h-0 flex-1 bg-transparent">
      <div className="flex h-[52px] shrink-0 items-center gap-3 px-[21px] max-sm:mt-2 max-sm:pe-2.5">
        <Search className="size-[17px] shrink-0 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
        <CommandPrimitive.Input
          autoFocus
          value={query}
          dir={textDirection(query)}
          onValueChange={setQuery}
          placeholder="Search chats, messages and actions"
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-secondary-ink"
        />
        {/* A phone has no Esc, and its keyboard covers what's behind. */}
        <DialogClose aria-label="Close" className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-secondary-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:hidden">
          <X className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        </DialogClose>
      </div>
      {/* A long list fades out at the panel's end instead of cutting a row in two; the last row clears the fade. */}
      <CommandList className="max-h-none min-h-0 flex-1 scroll-pb-5 mask-b-from-[calc(100%-20px)] px-2 pb-5">
        {chats.length > 0 && (
          <CommandGroup heading={words.length ? 'Chats' : 'Recent'} className="p-0">
            {chats.map((contact) => (
              <CommandItem key={contact.id} value={`chat:${contact.id}`} onSelect={() => run(() => navigation.openContact(contact.id))} className={paletteRow}>
                <ContactAvatar contact={contact} members={membersOf(contact)} size={30} showsStatus={false} />
                <Row title={contact.name} detail={contact.preview} words={words} />
                {numbers.has(contact.id) && <CommandShortcut className="pointer-coarse:hidden">{formatCombo({ key: String(numbers.get(contact.id)), alt: true }, apple)}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {shownActions.length > 0 && (
          <CommandGroup heading="Actions" className="p-0">
            {shownActions.map((action) => (
              <CommandItem key={action.id} value={action.id} onSelect={() => run(action.run)} className={paletteRow}>
                <span className="grid size-[30px] shrink-0 place-items-center text-secondary-ink">
                  <action.icon className="size-[17px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <Row title={action.title} detail={action.detail} words={words} />
                {action.keys && <CommandShortcut className="pointer-coarse:hidden">{action.keys}</CommandShortcut>}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <EarlierSessions results={earlier} words={words} onOpen={({ contact, chat }) => run(() => showEarlierChat(shell, gateway, contact, chat))} />
        {/* It also says when nothing matches at all, as only it knows whether messages do. */}
        <SearchResults gatewayId={gateway.id} query={query} variant="palette" onOpen={close} nothingElse={!chats.length && !shownActions.length && !earlier.hits.length} />
      </CommandList>
    </Command>
  )
}

/** One height for every kind of result. */
const paletteRow = 'h-12 gap-3 px-2.5'

function Row({ title, detail, words }: { title: string; detail?: string; words: string[] }) {
  return (
    <span className="flex min-w-0 flex-1 flex-col text-left">
      <span dir={textDirection(title)} className="truncate text-[14px] leading-[19px] font-medium text-ink"><Highlight text={title} words={words} /></span>
      {detail && <span dir={textDirection(detail)} className="truncate text-[12.5px] leading-[17px] text-secondary-ink"><Highlight text={detail} words={words} /></span>}
    </span>
  )
}
