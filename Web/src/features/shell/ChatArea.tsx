/**
 * Port of the chat side of UsualUI/RootView.swift (`detailPane`, the profile's `sidePanel`) and the
 * room's in UsualUI/Room/RoomPane.swift (its details panel).
 *
 * The open chat or room: the shell's bar on top, the call under it, the conversation (ThreadPane or
 * RoomPane, one per chat), the terminal drawer under a Bot's chat, and the profile or the room's
 * details beside it on a wide page, over it on a phone.
 */
import { MessageCircle } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { Route, Routes, useLocation } from 'react-router'
import { ComingSoon } from '@/components/ComingSoon'
import { Button } from '@/components/ui/button'
import { ChatHeader } from '@/features/shell/ChatHeader'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { routeHasPanel } from '@/features/shell/routes'
import { useShell } from '@/features/shell/ShellContext'
import { panelFit, type PanelSpec, PhonePage, profilePanel, roomPanel, SidePanel } from '@/features/shell/SidePanel'
import { ProfilePanel } from '@/features/profile/ProfilePanel'
import { RoomInfoPanel } from '@/features/rooms/RoomInfoPanel'
import { RoomPane } from '@/features/rooms/RoomPane'
import { useColumnGlide } from '@/features/shell/columnGlide'
import { panelSlide, pushSlide, useSlide } from '@/features/shell/slide'
import { useWindowWidth } from '@/features/sidebar/useSidebarSize'
import { FindingNotice } from '@/features/search/FindingNotice'
import { TerminalDrawer, useTerminalButton } from '@/features/terminal/TerminalDrawer'
import { ThreadPane } from '@/features/thread/ThreadPane'
import { CallView } from '@/features/voice/CallView'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { roomIdOf } from '@/model/rooms/room'
import { cn } from '@/lib/utils'

/** The side panel the open chat shows, if any: its spec, for the sidebar to leave room for it. */
export function panelSpecOf(contactId: string | null): PanelSpec | null {
  if (contactId === null) return null
  return roomIdOf(contactId) ? roomPanel : profilePanel
}

export function ChatArea({ gateway, contactId, panelWidth, setPanelWidth }: { gateway: GatewayModel; contactId: string; panelWidth: number; setPanelWidth: (width: number) => void }) {
  const shell = useShell()
  const route = useShellRoute()
  const navigation = useShellNavigation()
  const contact = gateway.contact(contactId)
  const location = useLocation()
  // Settings keeps the chat behind it, and a phone's chat sliding away is no longer the address's.
  const panelShown = routeHasPanel(route)
  const spec = panelSpecOf(contactId) ?? profilePanel
  const windowWidth = useWindowWidth()
  // Where the window has no room for both, the panel lies over the chat, which waits under it.
  const over = !shell.isPhone && panelFit(spec, panelWidth, windowWidth).over
  const covered = over && panelShown
  const slide = useSlide(panelShown ? contactId : null, shell.isPhone ? pushSlide : panelSlide, { slidesBetween: false, onBack: () => navigation.closeDetails() })
  // Sliding away, the panel keeps the page and width it had: the address and the shell have moved on.
  const [held, setHeld] = useState({ location, width: panelWidth })
  if (panelShown && (held.location !== location || held.width !== panelWidth)) setHeld({ location, width: panelWidth })

  const { page, under } = slide
  // Over the chat, the panel leaves its width alone; on a phone each is a page.
  useColumnGlide(under, shell.isPhone ? null : `${panelShown && !over}|${shell.isRail}`)
  // The panel over the chat takes the keyboard from it. This comes before the chat turns inert in
  // the browser's eyes, so what had focus is still known.
  useLayoutEffect(() => {
    const focused = document.activeElement
    if (covered && (focused === document.body || under.current?.contains(focused))) page.current?.focus({ preventScroll: true })
  }, [covered, page, under])
  // Closed with the keyboard in it, the panel hands it back to the name that opens it.
  const wasShown = useRef(panelShown)
  useLayoutEffect(() => {
    const closed = wasShown.current && !panelShown
    wasShown.current = panelShown
    if (closed && !shell.isPhone && page.current?.contains(document.activeElement)) {
      under.current?.querySelector<HTMLElement>('.chat-name')?.focus({ preventScroll: true })
    }
  }, [panelShown, shell.isPhone, page, under])

  if (!contact) return <MissingChat gateway={gateway} contactId={contactId} />

  const members = contact.memberIds.flatMap((id) => gateway.contact(id) ?? [])
  const roomId = roomIdOf(contact.id)
  const fit = panelFit(spec, panelShown ? panelWidth : held.width, windowWidth)
  const panel = (
    <Routes location={panelShown ? location : held.location}>
      <Route path="*" element={roomId ? <RoomInfoPanel gatewayId={gateway.id} roomId={roomId} /> : <ProfilePanel gatewayId={gateway.id} contactId={contact.id} />} />
    </Routes>
  )
  // A profile's own pages go back to the profile first, with their own Back.
  const swipe = route.kind === 'chat' && route.profilePage ? null : slide.swipe

  // The conversation scrolls behind the name, except during a call, whose bar sits between them.
  const underHeader = shell.calling !== contact.id

  return (
    <div className="relative flex h-full min-w-0 flex-1 overflow-clip bg-pane">
      <main ref={slide.under} inert={covered} aria-label={contact.name} className={cn('flex h-full min-w-0 flex-1 flex-col', underHeader && 'chat-under-header')}>
        <ChatHeader gateway={gateway} contact={contact} members={members} panelShown={panelShown} />
        {shell.calling === contact.id && (
          <div className="shrink-0 px-4 pt-1 pb-2">
            <CallView gatewayId={gateway.id} contactId={contact.id} onEnd={shell.endCall} />
          </div>
        )}
        {/* Leave room for a wrapped search result, even with a card or a failed send at the top. */}
        <FindingNotice gatewayId={gateway.id} contactId={contact.id} />
        <div className="relative min-h-0 flex-1">
          <div key={contact.id} className="h-full">
            {roomId ? <RoomPane gatewayId={gateway.id} roomId={roomId} /> : <ThreadPane gatewayId={gateway.id} contactId={contact.id} />}
          </div>
        </div>
        {!roomId && !shell.isPhone && <Terminal gateway={gateway} contact={contact} />}
      </main>
      {slide.shown === contactId &&
        (shell.isPhone ? (
          <PhonePage slide={slide} swipe={swipe} label={roomId ? 'Room Details' : `${contact.name}’s Profile`} backLabel={`Back to ${contact.name}`} onBack={() => navigation.closeDetails()} bare={!roomId}>
            {panel}
          </PhonePage>
        ) : (
          <SidePanel slide={slide} spec={spec} width={fit.width} maxWidth={fit.max} over={over} setWidth={setPanelWidth} label={roomId ? 'Room Details' : `${contact.name}’s Profile`} onClose={() => navigation.closeDetails()}>
            {panel}
          </SidePanel>
        ))}
    </div>
  )
}

/** The terminal drawer under a Bot's chat while it's shown and the Bot has one. */
function Terminal({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const shell = useShell()
  const terminal = useTerminalButton(gateway.id, contact.id)
  if (!terminal || !shell.terminalShown) return null
  return <TerminalDrawer gatewayId={gateway.id} contactId={contact.id} onClose={() => shell.setTerminalShown(false)} />
}

/**
 * The address names a chat the gateway doesn't list: before its Bots are read, while they load; after,
 * a Bot deleted or renamed elsewhere, or a link from another gateway.
 */
function MissingChat({ gateway, contactId }: { gateway: GatewayModel; contactId: string }) {
  const navigation = useShellNavigation()
  const isRoom = roomIdOf(contactId) !== null
  const known = gateway.rosterReads > 0 || gateway.isDemo
  return (
    <main className="flex h-full min-w-0 flex-1 flex-col bg-pane">
      <div className="flex h-[54px] shrink-0 items-center px-3">{/* Room for the phone's Back, level with a chat's. */}</div>
      {known ? (
        <ComingSoon title={isRoom ? 'This room isn’t on this gateway anymore.' : 'This Bot isn’t on this gateway anymore.'}>
          <span className="flex flex-col items-center gap-3">
            <span>It may have been deleted or renamed. Pick a chat from the list.</span>
            <Button size="sm" variant="secondary" onClick={() => navigation.closeChat()}>
              Show Chats
            </Button>
          </span>
        </ComingSoon>
      ) : (
        <p role="status" className="m-auto text-[13px] text-secondary-ink">
          Opening this chat…
        </p>
      )}
    </main>
  )
}

/** A wide page with no chat open. */
export function NoChat({ gateway }: { gateway: GatewayModel }) {
  const empty = gateway.sidebarContacts.length === 0
  return (
    <main className="flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-2 bg-pane text-center text-secondary-ink">
      <MessageCircle className="size-8 opacity-50" strokeWidth={1.5} aria-hidden="true" />
      <p className="text-[15px] font-medium text-ink">No chat selected</p>
      <p className="text-[13px]">{empty ? 'Your Bots show in the list once the gateway lists them.' : 'Pick a Bot or a room from the list.'}</p>
    </main>
  )
}
