/**
 * Port of the Mac's sidebar in UsualUI/RootView.swift (`ContactsSplitView.sidebar`,
 * `sidebarFooter`, `sidebarToolbar`, `resizeEdge`, `newButton`, `pluginsButton`).
 *
 * The chats on the left of a wide page: Sidebar toggle, Search, Filter and New at the top; the list; then
 * the update notes, the gateway in use, Apps and Settings at the foot. Drag its edge to resize it;
 * narrower than a list fits, it's the rail of avatars, with its buttons stacked at the foot and
 * Settings in the gateway's menu.
 */
import { PanelLeft, Plus, Search, Settings } from 'lucide-react'
import { type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, useLayoutEffect, useRef, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { emptyListText, offersTryAgain } from '@/gateway/linkStatus'
import { withShortcut } from '@/features/shell/keyboard'
import { useShellNavigation } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { UpdateNotices } from '@/features/shell/UpdateBanner'
import type { UpdateWatch } from '@/features/shell/updates'
import { AppsMenu } from '@/features/sidebar/AppsMenu'
import { ContactList } from '@/features/sidebar/ContactList'
import { GatewayStatusButton } from '@/features/sidebar/GatewayStatusButton'
import { FilterButton } from '@/features/sidebar/SidebarFilter'
import { useScrollEdges } from '@/features/sidebar/scrollEdges'
import { playMode, takeMode } from '@/features/sidebar/sidebarMotion'
import { dragged, maxWidth, railWidth } from '@/features/sidebar/sidebarWidth'
import { Snapshot } from '@/features/sidebar/Snapshot'
import { useWorthDoingCount, WorthDoingMark } from '@/features/settings/gateway/WorthDoingRow'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useUnreadOnly } from '@/model/sidebar/unread'
import { cn } from '@/lib/utils'
import './sidebar.css'

/** Out of sight until the sidebar is pointed at or has the focus; always there on a touch screen, or with its menu open. */
const onPointing =
  'pointer-fine:opacity-0 group-hover/sidebar:opacity-100 group-focus-within/sidebar:opacity-100 aria-expanded:opacity-100 motion-safe:transition-opacity motion-safe:duration-150'

export interface SidebarWidthControl {
  /** The width the sidebar shows at. */
  width: number
  isRail: boolean
  /** The window leaves room for the full list beside the chat, so Expand Sidebar can do something. */
  canLeaveRail: boolean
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
  const edges = useScrollEdges()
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

  return (
    <aside
      ref={aside}
      aria-label="Chats"
      data-mode={isRail ? 'rail' : 'list'}
      className="sidebar-shell group/sidebar relative h-full shrink-0 border-e border-border bg-window"
      style={{ width: size.width }}
    >
      <Snapshot stamp={isRail ? 'rail' : 'list'} take={() => takeMode(aside.current)} play={(before) => playMode(aside.current, before)} />
      <div className="h-full overflow-clip">
        {/* Its final width from the start, less the border: the moving edge uncovers it and nothing reflows on the way. */}
        <div className="flex h-full flex-col" style={{ width: size.width - 1 }}>
          {!isRail && (
            <div data-words="" className="flex h-[58px] shrink-0 items-center gap-2 px-3">
              <IconButton look="plain" label="Collapse Sidebar" tip={withShortcut('Collapse Sidebar', 'toggleSidebar')} icon={PanelLeft} onClick={toggle} data-sidebar-toggle="" className={onPointing} />
              <FilterButton gateway={gateway} size={36} className={cn('me-auto', !filtering && onPointing)} />
              <IconButton label="Search" tip={withShortcut('Search', 'search')} icon={Search} onClick={() => shell.setPalette(true)} />
              <NewButton look="round" size={36} />
            </div>
          )}

          <nav ref={edges} aria-label="Chat list" className="thin-scroll scroll-edges min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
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
            <footer data-words="" className="thin-scroll flex max-h-1/2 shrink-0 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto pt-2 pb-3.5 *:shrink-0">
              {size.canLeaveRail && <IconButton look="plain" label="Expand Sidebar" tip={withShortcut('Expand Sidebar', 'toggleSidebar')} tipSide="right" icon={PanelLeft} onClick={toggle} data-sidebar-toggle="" />}
              <NewButton size={36} rail />
              <IconButton look="plain" label="Search" tip={withShortcut('Search', 'search')} tipSide="right" icon={Search} onClick={() => shell.setPalette(true)} />
              {/* The rail has no Unread Only bar, so a filter that's on shows here, with its way out. */}
              {filtering && <FilterButton gateway={gateway} size={36} />}
              <AppsMenu gateway={gateway} side="right" />
              <UpdateNotices watch={watch} compact />
              <GatewayStatusButton app={app} gateway={gateway} rail worthDoing={worthDoing} />
            </footer>
          ) : (
            <footer data-words="" className="flex shrink-0 flex-col gap-2 px-2.5 pt-2 pb-2.5">
              <UpdateNotices watch={watch} />
              <div className="flex items-center gap-1">
                <GatewayStatusButton app={app} gateway={gateway} />
                <AppsMenu gateway={gateway} />
                <IconButton
                  look="plain"
                  label="Settings"
                  tip={worthDoing > 0 ? `Settings: ${worthDoingWords(worthDoing)}` : withShortcut('Settings', 'settings')}
                  tipSide="top"
                  icon={Settings}
                  onClick={() => navigation.openSettings()}
                  badge={<WorthDoingMark count={worthDoing} className="absolute top-[7px] right-[7px] size-1.5" />}
                  aria-description={worthDoing > 0 ? `${worthDoingWords(worthDoing)} in Settings › Gateway` : undefined}
                />
              </div>
            </footer>
          )}
        </div>
      </div>

      <ResizeEdge size={size} />
    </aside>
  )
}

const worthDoingWords = (count: number) => `${count} ${count === 1 ? 'thing' : 'things'} worth doing`

/** The +: opens New Bot at once, which has a way to New Room. */
export function NewButton({ look = 'plain', size = 32, rail = false }: { look?: 'plain' | 'round'; size?: number; rail?: boolean }) {
  const shell = useShell()
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label="New Bot or Room"
          onClick={shell.newBot}
          className={cn(
            'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-full text-ink outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            look === 'round' ? 'bg-floating shadow-float hover:bg-selection' : 'text-secondary-ink hover:bg-selection hover:text-ink'
          )}
          style={{ width: size, height: size }}
        >
          <Plus className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side={rail ? 'right' : 'bottom'}>New Bot or Room</TooltipContent>
    </Tooltip>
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

/** How far an arrow key moves the edge. */
const keyStep = 20

/** The sidebar's edge: drag it, or move it with the arrow keys. Narrower than a list fits it's the rail; a double click goes between the two. */
function ResizeEdge({ size }: { size: SidebarWidthControl }) {
  const shell = useShell()
  const start = useRef<{ x: number; width: number; outward: 1 | -1 } | null>(null)
  /** Where a drag has got to; `null` until it moves, so a click on the edge changes nothing. */
  const current = useRef<number | null>(null)
  const [held, setHeld] = useState(false)
  // Right to left, the sidebar is on the right and its edge goes left to widen it.
  const outward = (element: Element) => (getComputedStyle(element).direction === 'rtl' ? -1 : 1)
  const move = (event: ReactPointerEvent) => {
    if (!start.current) return
    const by = (event.clientX - start.current.x) * start.current.outward
    if (current.current === null && Math.abs(by) < 3) return
    current.current = dragged(start.current.width, by)
    size.drag(current.current)
  }
  const end = () => {
    if (!start.current) return
    start.current = null
    setHeld(false)
    size.drag(null)
    if (current.current !== null) size.settle(current.current)
  }
  const step = (event: ReactKeyboardEvent) => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!by || event.altKey || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    const wider = by * outward(event.currentTarget) > 0
    // One step crosses the gap between the rail and the narrowest list.
    size.settle(size.isRail ? (wider ? dragged(size.width, 100) : railWidth) : wider ? dragged(size.width, keyStep) : size.width - keyStep)
  }
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Sidebar width"
      aria-valuemin={railWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={Math.round(size.width)}
      tabIndex={0}
      className={cn(
        'absolute top-0 -end-1 bottom-0 z-10 w-2 cursor-col-resize touch-none outline-none after:absolute after:inset-y-0 after:end-[3px] after:w-[2px] after:bg-ink/25 after:opacity-0 after:transition-opacity after:duration-150 hover:after:opacity-100 hover:after:delay-150 focus-visible:after:bg-ring focus-visible:after:opacity-100',
        held && 'after:opacity-100'
      )}
      onKeyDown={step}
      onDoubleClick={shell.toggleSidebar}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        start.current = { x: event.clientX, width: size.width, outward: outward(event.currentTarget) }
        current.current = null
        setHeld(true)
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    />
  )
}
