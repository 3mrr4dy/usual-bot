/**
 * Port of the Mac's sidebar in UsualUI/RootView.swift (`ContactsSplitView.sidebar`,
 * `sidebarFooter`, `sidebarToolbar`, `resizeEdge`, `newButton`, `pluginsButton`).
 *
 * The chats on the left of a wide page: Sidebar toggle, Search, Filter and New at the top; the list; then
 * the update notes, the gateway's status, Library, Plugins, Routines and Settings at the foot. Drag its edge to resize
 * it; narrower than a list fits, it's the rail of avatars, with its buttons stacked at the foot.
 */
import { PanelLeft, Plus, Puzzle, Search, Settings, UserPlus, Users } from 'lucide-react'
import { type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef } from 'react'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { emptyListText, offersTryAgain } from '@/gateway/linkStatus'
import { withShortcut } from '@/features/shell/keyboard'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { UpdateNotices } from '@/features/shell/UpdateBanner'
import type { UpdateWatch } from '@/features/shell/updates'
import { ContactList } from '@/features/sidebar/ContactList'
import { LibraryButton } from '@/features/library/LibraryView'
import { GatewayStatusButton } from '@/features/sidebar/GatewayStatusButton'
import { FilterButton } from '@/features/sidebar/SidebarFilter'
import { RoutinesButton } from '@/features/routines/RoutinesButton'
import { dragged, settledWidth } from '@/features/sidebar/sidebarWidth'
import { useWorthDoingCount, WorthDoingMark } from '@/features/settings/gateway/WorthDoingRow'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useUnreadOnly } from '@/model/sidebar/unread'
import { cn } from '@/lib/utils'
import './sidebar.css'

export interface SidebarWidthControl {
  /** The width the sidebar shows at. */
  width: number
  isRail: boolean
  /** The window leaves room for the full list beside the chat, so Expand Sidebar can do something. */
  canLeaveRail: boolean
  isDragging: boolean
  drag(width: number | null): void
  settle(width: number): void
}

export function Sidebar({
  app,
  gateway,
  watch,
  size,
  selected,
  numbers,
  numberKey
}: {
  app: AppModel
  gateway: GatewayModel
  watch: UpdateWatch
  size: SidebarWidthControl
  selected: string | null
  numbers: Map<string, number>
  numberKey: string
}) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const { isRail } = size
  const worthDoing = useWorthDoingCount(gateway)
  const contacts = gateway.sidebarContacts
  const filtering = useUnreadOnly().on
  const aside = useRef<HTMLElement>(null)
  // Collapse and Expand are two buttons in two places: the keyboard's focus goes from one to the other.
  const refocus = useRef(false)
  const toggle = () => {
    refocus.current = true
    shell.toggleSidebar()
  }
  useLayoutEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    aside.current?.querySelector<HTMLElement>('[data-sidebar-toggle]')?.focus({ preventScroll: true })
  }, [isRail])

  const settings = (
    <IconButton
      look="plain"
      label="Settings"
      tip={withShortcut('Settings', 'settings')}
      icon={Settings}
      onClick={() => navigation.openSettings()}
      badge={<WorthDoingMark count={worthDoing} className="absolute top-1 right-1" />}
      aria-description={worthDoing > 0 ? `${worthDoing} ${worthDoing === 1 ? 'thing' : 'things'} worth doing in Settings › Gateway` : undefined}
    />
  )

  return (
    <aside
      ref={aside}
      aria-label="Chats"
      data-mode={isRail ? 'rail' : 'list'}
      className={cn(
        'sidebar-shell relative h-full shrink-0 border-e border-border bg-window',
        !size.isDragging && 'motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]'
      )}
      style={{ width: size.width }}
    >
      <div className="h-full overflow-clip">
        {/* Its final width from the start, less the border. */}
        <div className="sidebar-contents flex h-full flex-col" style={{ width: size.width - 1 }}>
          {isRail ? (
            <div className="h-2 shrink-0" />
          ) : (
            <div className="flex h-[54px] shrink-0 items-center justify-end gap-0.5 px-2.5">
              <IconButton look="plain" size={32} label="Collapse Sidebar" tip={withShortcut('Collapse Sidebar', 'toggleSidebar')} icon={PanelLeft} onClick={toggle} data-sidebar-toggle="" />
              <IconButton look="plain" size={32} label="Search" tip={withShortcut('Search', 'search')} icon={Search} onClick={() => shell.setPalette(true)} />
              <FilterButton gateway={gateway} />
              <NewButton gateway={gateway} />
            </div>
          )}

          <nav aria-label="Chat list" className="thin-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
            {contacts.length ? (
              <ContactList
                gateway={gateway}
                layout={isRail ? 'rail' : 'mac'}
                query=""
                selected={selected}
                onOpen={(id) => navigation.openContact(id)}
                onRemoved={(id, next) => {
                  // The chat below it opens, or the one above; with none left, nothing.
                  if (id !== selected) return
                  if (next) navigation.openContact(next, { replace: true })
                  else navigation.closeChat()
                }}
                numbers={numbers}
                numberKey={numberKey}
              />
            ) : (
              !isRail && <EmptyList gateway={gateway} />
            )}
          </nav>

          {isRail ? (
            // In a short window the buttons scroll too, so the chats keep half of it.
            <footer className="thin-scroll flex max-h-1/2 shrink-0 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto py-2 *:shrink-0">
              {size.canLeaveRail && <IconButton look="plain" label="Expand Sidebar" tip={withShortcut('Expand Sidebar', 'toggleSidebar')} icon={PanelLeft} onClick={toggle} data-sidebar-toggle="" />}
              <NewButton gateway={gateway} size={36} rail />
              <IconButton look="plain" label="Search" tip={withShortcut('Search', 'search')} icon={Search} onClick={() => shell.setPalette(true)} />
              {/* The rail has no Unread Only bar, so a filter that's on shows here, with its way out. */}
              {filtering && <FilterButton gateway={gateway} size={36} />}
              <LibraryButton gateway={gateway} look="plain" />
              <PluginsButton gateway={gateway} onClick={() => navigation.openSettings('plugins')} />
              {/* Expand Sidebar leads to Routines; without it, it's here. */}
              {!size.canLeaveRail && <RoutinesButton gateway={gateway} look="plain" />}
              <UpdateNotices watch={watch} compact />
              {settings}
            </footer>
          ) : (
            <footer className="flex shrink-0 flex-col gap-2 px-2.5 pt-2 pb-[9px]">
              <UpdateNotices watch={watch} />
              <div className="flex items-center gap-1">
                <GatewayStatusButton app={app} gateway={gateway} />
                <LibraryButton gateway={gateway} look="plain" />
                <PluginsButton gateway={gateway} onClick={() => navigation.openSettings('plugins')} />
                <RoutinesButton gateway={gateway} look="plain" />
                {settings}
              </div>
            </footer>
          )}
        </div>
      </div>

      <ResizeEdge size={size} />
    </aside>
  )
}

/** The +: New Bot and New Room. A room seats two Bots or more. */
export function NewButton({ gateway, look = 'plain', size = 32, rail = false }: { gateway: GatewayModel; look?: 'plain' | 'round'; size?: number; rail?: boolean }) {
  const shell = useShell()
  const bots = gateway.contacts.filter((contact) => contact.kind === 'agent').length + gateway.hiddenBots.length
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="New Bot or Room"
              className={cn(
                'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                look === 'round' ? 'bg-floating shadow-float hover:bg-selection' : 'text-secondary-ink hover:bg-selection hover:text-ink'
              )}
              style={{ width: size, height: size }}
            >
              <Plus className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side={rail ? 'right' : 'bottom'}>New Bot or Room</TooltipContent>
      </Tooltip>
      <DropdownMenuContent side={rail ? 'right' : 'bottom'} align="end" className="min-w-44 bg-floating shadow-float">
        <DropdownMenuItem onSelect={shell.newBot}>
          <UserPlus aria-hidden="true" />
          New Bot…
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={shell.newRoom} disabled={bots < 2}>
          <Users aria-hidden="true" />
          New Room…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Plugins: the Usual Bot plugin, and a Bot's browser and computer. A dot when the gateway's plugin can be updated. */
function PluginsButton({ gateway, onClick }: { gateway: GatewayModel; onClick: () => void }) {
  const needsUpdate = gateway.plugin.needsUpdate
  return (
    <IconButton
      look="plain"
      label="Plugins"
      tip={needsUpdate ? 'Plugins: an update to the Usual Bot plugin is available' : 'Plugins: the Usual Bot plugin, and a Bot’s browser and computer'}
      icon={Puzzle}
      onClick={onClick}
      aria-description={needsUpdate ? 'Update available' : undefined}
      badge={needsUpdate ? <span aria-hidden="true" className="absolute right-[7px] bottom-[7px] size-2 rounded-full bg-needs-you-ink" /> : undefined}
    />
  )
}

/** The list with nothing in it. Offline, the app retries by itself; Try Again doesn't wait for the next try. */
export function EmptyList({ gateway, large = false }: { gateway: GatewayModel; large?: boolean }) {
  const state = gateway.linkState
  const loading = state.kind === 'online' && gateway.rosterReads === 0 && !gateway.isDemo
  return (
    <div className={cn('flex flex-col items-center gap-3 px-5 py-10 text-center text-secondary-ink', large ? 'text-[15px]' : 'text-[13px]')}>
      <p>{loading ? 'Loading your Bots…' : emptyListText(state)}</p>
      {offersTryAgain(state) && (
        <Button size="sm" variant="secondary" onClick={() => gateway.reconnect()}>
          Try Again
        </Button>
      )}
    </div>
  )
}

/** The sidebar's edge: drag it to resize. Let go narrower than a list fits and it settles on the rail. */
function ResizeEdge({ size }: { size: SidebarWidthControl }) {
  const start = useRef<{ x: number; width: number; outward: 1 | -1 } | null>(null)
  const current = useRef(size.width)
  const move = (event: ReactPointerEvent) => {
    if (!start.current) return
    current.current = dragged(start.current.width, (event.clientX - start.current.x) * start.current.outward)
    size.drag(current.current)
  }
  const end = () => {
    if (!start.current) return
    const from = start.current.width
    start.current = null
    size.drag(null)
    size.settle(settledWidth(current.current, from))
  }
  return (
    <div
      aria-hidden="true"
      className="absolute top-0 -end-1 bottom-0 z-10 w-2 cursor-col-resize touch-none"
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        // Right to left, the sidebar is on the right and its edge is dragged left to widen it.
        start.current = { x: event.clientX, width: size.width, outward: getComputedStyle(event.currentTarget).direction === 'rtl' ? -1 : 1 }
        current.current = size.width
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    />
  )
}
