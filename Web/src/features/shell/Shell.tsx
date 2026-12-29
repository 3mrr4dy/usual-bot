/**
 * Port of UsualUI/RootView.swift (`RootView`, `ContactsSplitView`) and the menu bar's commands in
 * UsualUI/AppCommands.swift: the app once a gateway is signed in.
 *
 * A wide page is the Mac's window: the sidebar, the chat, and the profile or room's details beside
 * it. Narrower than 700 px it's the iPhone app: the list, then a chat on its own with Back. The
 * address says which chat is open (`routes.ts`); this file draws it and owns the keys.
 */
import { Fragment, useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router'
import { toast } from 'sonner'
import { AskHermesHost } from '@/features/askHermes/AskHermesSheet'
import { BringOverHost } from '@/features/bringOver/BringOverHost'
import { ChatArea, NoChat, panelSpecOf } from '@/features/shell/ChatArea'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { useIsPhone, useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { ShellOverlays } from '@/features/shell/Overlays'
import { useRouteSync } from '@/features/shell/routeSync'
import { parseRoute, routeContactId, routeGatewayId, routeHasPanel, type ShellRoute } from '@/features/shell/routes'
import { Workspace } from '@/features/sessionWorkspace/Workspace'
import { ShellPages } from '@/features/shell/ShellPages'
import { ShellProvider, useShellState } from '@/features/shell/ShellContext'
import { ShortcutsSheet } from '@/features/shell/ShortcutsSheet'
import { usePanelWidths } from '@/features/shell/SidePanel'
import { UpdateWatch } from '@/features/shell/updates'
import { useOptionHeld, useShortcut, useShortcutListener, useTypingFocus } from '@/features/shell/useShortcuts'
import { BotEditorHost } from '@/features/profile/BotEditing'
import { openLibrary } from '@/features/library/LibraryView'
import { NewBotDialog } from '@/features/profile/NewBot'
import { NotificationHost } from '@/features/notifications/NotificationHost'
import { AppEntries } from '@/features/installed/AppEntries'
import { PushToTalkHost } from '@/features/voice/PushToTalkPill'
import { NewRoomDialog } from '@/features/rooms/NewRoomDialog'
import { RoomEditorHost } from '@/features/rooms/RoomEditing'
import { ShellStartHosts } from '@/features/connect/StartHosts'
import { ActivityPage } from '@/features/routines/ActivityPage'
import { AllRoutinesPage } from '@/features/routines/AllRoutinesPage'
// The Bot profile's Vault page registers itself when this loads.
import '@/features/vault/VaultPage'
// And the Allowed page.
import '@/features/profile/AllowedPage'
import { chatNumber } from '@/features/shell/keyboard'
import { numberedChats, sidebarOrder, stepChat } from '@/features/sidebar/chatOrder'
import { CommandPalette } from '@/features/sidebar/CommandPalette'
import { PhoneList } from '@/features/sidebar/PhoneList'
import { Sidebar } from '@/features/sidebar/Sidebar'
import { useSidebarSize } from '@/features/sidebar/useSidebarSize'
import { unreadFilterShows, useUnreadOnly } from '@/model/sidebar/unread'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useActiveGateway, useApp } from '@/model/react'
import './shell.css'

const noNumbers = new Map<string, number>()

/** What shows under Settings: the page it was opened from, as the Mac's chat stays behind its Settings window. */
function underneath(route: ShellRoute, state: unknown): ShellRoute {
  if (route.kind !== 'settings') return route
  const from = (state as { from?: string } | null)?.from
  return from ? parseRoute(from.split('?')[0]) : { kind: 'home' }
}

export function Shell() {
  const app = useApp()
  const gateway = useActiveGateway()
  if (!gateway) return null
  return <ShellFor app={app} gateway={gateway} />
}

function ShellFor({ app, gateway }: { app: AppModel; gateway: GatewayModel }) {
  const route = useShellRoute()
  const location = useLocation()
  const isPhone = useIsPhone()
  const navigation = useShellNavigation()
  const [watch] = useState(() => new UpdateWatch(app.info))
  const panels = usePanelWidths()

  useRouteSync({ app, gateway, route, isPhone })
  useEffect(() => {
    watch.start()
    return () => watch.stop()
  }, [watch])

  const base = underneath(route, location.state)
  const onGateway = routeGatewayId(base) === gateway.id
  const workspace = onGateway && base.kind === 'workspace'
  const routines = onGateway && base.kind === 'routines'
  const activity = onGateway && base.kind === 'activity' ? base.view : null
  const contactId = onGateway ? routeContactId(base) : route.kind === 'settings' && !isPhone ? gateway.lastChat : null
  const spec = !isPhone && routeHasPanel(base) && contactId ? panelSpecOf(contactId) : null
  const panelWidth = spec ? panels.widthOf(spec) : 0
  const size = useSidebarSize(panelWidth)
  const shellState = useShellState({ isPhone, isRail: !isPhone && size.isRail, toggleSidebar: size.toggle })
  const shell = shellState.ui

  // ⌥1–9 and ⌥↑/↓ follow the sidebar's order, without the chats in folded sections or those the Unread filter leaves out.
  const sections = gateway.sections
  const unreadOnly = useUnreadOnly().on
  const openChat = routeContactId(route)
  const listed = useMemo(
    () => (unreadOnly ? sections.blocks(gateway.sidebarContacts.filter((contact) => unreadFilterShows(contact, openChat))) : gateway.blocks),
    [unreadOnly, sections, gateway.sidebarContacts, gateway.blocks, openChat]
  )
  const order = useMemo(() => sidebarOrder(listed, (id) => sections.isFolded(id), size.isRail).map((contact) => contact.id), [listed, sections, size.isRail])
  const optionHeld = useOptionHeld()
  const chatNumbers = useMemo(() => numberedChats(order), [order])
  const numbers = optionHeld && !isPhone ? chatNumbers : noNumbers
  const numberKey = isAppleKeyboard() ? '⌥' : 'Alt+'
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').length + gateway.hiddenBots.length
  const openIsBot = openChat !== null && gateway.contact(openChat)?.kind === 'agent'

  useShortcutListener()
  useTypingFocus()
  useShortcut('search', () => shell.setPalette(!shell.palette))
  useShortcut('newBot', () => shell.newBot())
  useShortcut('newRoom', () => (bots >= 2 ? shell.newRoom() : false))
  useShortcut('settings', () => navigation.openSettings())
  useShortcut('library', () => openLibrary(shell, gateway))
  useShortcut('keyboardShortcuts', () => shell.setShortcutsSheet(true))
  useShortcut('details', () => (openChat ? navigation.toggleDetails() : false))
  useShortcut('terminal', () => (openIsBot && !isPhone ? shell.setTerminalShown(!shell.terminalShown) : false))
  useShortcut('toggleSidebar', () => (isPhone || workspace ? false : shell.toggleSidebar()))
  useShortcut('previousChat', () => step(-1))
  useShortcut('nextChat', () => step(1))
  useShortcut('goToChat', (event) => {
    if (workspace) return false
    const number = chatNumber(event)
    const id = number === null ? undefined : order[number - 1]
    if (!id) return false
    navigation.openContact(id)
  })
  function step(by: number): void | false {
    // From the address as it is now: a key pressed again before the page caught up steps on from there.
    if (workspace) return false
    const current = routeContactId(parseRoute(window.location.pathname))
    const next = stepChat(current, by, order)
    if (!next || next === current) return false
    navigation.openContact(next)
  }

  // What went wrong in the model, said once.
  useEffect(() => {
    if (!app.problem) return
    toast.error(app.problem)
    app.clearProblem()
  }, [app, app.problem])
  const sectionProblem = sections.problem
  useEffect(() => {
    if (!sectionProblem) return
    toast.error('Couldn’t save that change to the sidebar', { description: sectionProblem })
    sections.clearProblem()
  }, [sections, sectionProblem])

  const chatOf = (id: string) => (
    <ChatArea gateway={gateway} contactId={id} panelWidth={panelWidth} setPanelWidth={(width) => spec && panels.setWidth(spec, width)} />
  )

  // The open page, by gateway: on a phone, one from another gateway has nothing to slide away.
  const chatPrefix = `chat ${gateway.id} `
  const routinesKey = `routines ${gateway.id}`
  const activityKey = `activity ${gateway.id}`
  const pushed = (onGateway || !isPhone) && contactId ? chatPrefix + contactId : routines ? routinesKey : activity ? activityKey : null
  const pushedPage = (key: string) => {
    if (key === routinesKey) return <AllRoutinesPage gateway={gateway} isPhone={isPhone} />
    if (key === activityKey) return <ActivityPage gateway={gateway} isPhone={isPhone} view={activity} />
    if (!key.startsWith(chatPrefix)) return null
    const id = key.slice(chatPrefix.length)
    // A Bot just deleted goes at once, not as a page that says it's gone.
    return key === pushed || gateway.contact(id) ? chatOf(id) : null
  }

  return (
    <ShellProvider value={shell}>
      {workspace ? <Workspace key={gateway.id} gateway={gateway} selected={base.session} phone={isPhone} watch={watch} /> : <ShellPages
        isPhone={isPhone}
        open={pushed}
        list={() => <PhoneList gateway={gateway} watch={watch} selected={null} />}
        sidebar={() => <Sidebar app={app} gateway={gateway} watch={watch} size={size} selected={contactId} numbers={numbers} numberKey={numberKey} />}
        sidebarWidth={size.width}
        render={pushedPage}
        empty={<NoChat gateway={gateway} />}
        onBack={() => (pushed === routinesKey ? navigation.closeRoutines() : pushed === activityKey ? navigation.closeActivity() : navigation.closeChat())}
      />}
      <ShellOverlays route={route} gatewayId={gateway.id} />
      {/* The Go menu's numbers: the palette always shows which ⌥ number opens a chat. */}
      <CommandPalette app={app} gateway={gateway} numbers={chatNumbers} />
      <ShortcutsSheet />
      <NewBotDialog open={shellState.newBotOpen} onOpenChange={shellState.setNewBotOpen} onCreated={(id) => navigation.openContact(id)} />
      {/* Rename, picture and delete sheets from the sidebar's Bot menu, when no profile is open. */}
      <BotEditorHost />
      {/* In-tab alerts, and the chat a clicked notification opens. */}
      <NotificationHost />
      {/* The installed app's shortcuts and shares, and a tap as a reply lands on a phone. */}
      <AppEntries gateway={gateway} />
      {/* The key Settings › General chose for push to talk, and its pill. */}
      <PushToTalkHost />
      <NewRoomDialog open={shellState.newRoomOpen} onOpenChange={shellState.setNewRoomOpen} onCreated={(id) => navigation.openContact(id)} />
      {/* Rename and delete dialogs from the sidebar's room menu and the room's panel. */}
      <RoomEditorHost />
      {/* You're In, the first Bot, and Bring Over after signing in. */}
      <ShellStartHosts />
      {/* Setup with no screen of its own, as a message to the main Bot (`askHermes`). */}
      <AskHermesHost />
      {/* Bring Over, and "<Names> are here" once an import's Bots arrive. */}
      <BringOverHost />
      {shellState.dialogs.map((dialog) => (
        <Fragment key={dialog.id}>{dialog.render(() => shellState.closeDialog(dialog.id))}</Fragment>
      ))}
    </ShellProvider>
  )
}
