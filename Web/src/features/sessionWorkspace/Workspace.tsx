/** Bots and visible Hermes sessions share chat controls, never a sidebar, draft or selection. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Bot, ChevronDown, MessagesSquare, PanelLeft, SlidersHorizontal } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { emptyListText } from '@/gateway/linkStatus'
import { useModel } from '@/model/observable'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { sessionContact, workspaceOf, type SessionWorkspace } from '@/model/chat/workspace'
import { gatewayPath } from '@/features/shell/routes'
import { withShortcut } from '@/features/shell/keyboard'
import { ShellPages } from '@/features/shell/ShellPages'
import { useShortcut } from '@/features/shell/useShortcuts'
import type { UpdateWatch } from '@/features/shell/updates'
import { ThreadPane } from '@/features/thread/ThreadPane'
import { SessionSidebar } from './SessionSidebar'
import { SessionFooter } from './SessionFooter'
import { SessionPane } from './SessionPane'
import { SessionDraft } from './SessionDraft'
import { SessionRail } from './SessionRail'
import { SessionResizeEdge, useSessionSidebarSize } from './SessionSidebarSize'
import { SessionPlaceholder } from './SessionStates'

const path = (gateway: GatewayModel, session?: string | null) =>
  gatewayPath(gateway.id) + '/sessions' + (session ? '/' + encodeURIComponent(session) : '')

/** Bots or Sessions, as two icons for a sidebar's top row: 68 px wide (78 for touch, 62 in the rail), with no margins of its own. */
export function ModeSwitch({ gateway, rail = false, active = false, phone = false }: { gateway: GatewayModel; rail?: boolean; active?: boolean; phone?: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()
  const choose = (sessions: boolean) => {
    const base = gatewayPath(gateway.id)
    // React can still be presenting the previous mode after the router has
    // changed the URL. A quick second click must win over that pending switch.
    if (sessions === active) {
      const current = window.location.pathname
      const switchingBack = active
        ? current === base || current.startsWith(base + '/c/') || current.startsWith(base + '/r/')
        : current === base + '/sessions' || current.startsWith(base + '/sessions/')
      if (switchingBack) navigate(location.pathname + location.search, { replace: true, state: location.state })
      return
    }
    if (sessions) {
      const from = location.pathname.startsWith(base + '/') ? location.pathname + location.search : base
      navigate(path(gateway, phone ? null : workspaceOf(gateway).last), { state: { bots: from } })
    } else {
      const previous: unknown = location.state?.bots
      navigate(typeof previous === 'string' && (previous === base || previous.startsWith(base + '/c/') || previous.startsWith(base + '/r/')) ? previous : base)
    }
  }
  return (
    <div role="group" aria-label="Conversation mode" className={cn('inline-flex shrink-0 items-center gap-0.5 rounded-full bg-ink/5', rail ? 'p-0.5' : 'p-[3px] pointer-coarse:gap-0')}>
      {([['Bots', Bot], ['Sessions', MessagesSquare]] as const).map(([name, icon], index) => {
        const pressed = active === (index === 1)
        return (
          <IconButton key={name} label={name} icon={icon} look="plain" size={rail ? 28 : 30} pressed={pressed} onClick={() => choose(index === 1)}
            className={cn(
              rail ? '[&_svg]:size-[15px]' : 'pointer-coarse:size-9!',
              pressed ? 'bg-segment text-ink shadow-xs hover:bg-segment dark:bg-ink/12 dark:shadow-none dark:hover:bg-ink/12' : 'hover:bg-transparent'
            )} />
        )
      })}
    </div>
  )
}

function ProfilePicker({ workspace, compact = false }: { workspace: SessionWorkspace; compact?: boolean }) {
  const choices = workspace.profiles
  const selected = workspace.newProfile
  const label = choices.get(selected)
  if (choices.size < 2) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" title={`New sessions use ${label}`} disabled={workspace.creating}
          aria-label={`Profile for new sessions: ${label}`}
          className={cn('relative flex min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full text-[13px] text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-selection disabled:cursor-default disabled:opacity-60 motion-safe:transition-colors motion-safe:duration-150', compact ? 'size-8 pointer-coarse:size-11' : 'h-8 max-w-48 px-2.5 pointer-coarse:h-11')}>
          {compact ? <><SlidersHorizontal className="size-4" aria-hidden="true" />{selected !== 'default' && <span className="absolute end-1 top-1 size-1.5 rounded-full bg-primary" />}</> :
            <><bdi className="truncate">{label}</bdi><ChevronDown className="size-3.5 shrink-0" aria-hidden="true" /></>}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel>Profile for new sessions</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={selected} onValueChange={(value) => workspace.chooseProfile(value)}>
          {[...choices].map(([id, name]) => <DropdownMenuRadioItem key={id} value={id}><bdi className="truncate">{name}</bdi></DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        <p className="px-2.5 py-2 text-xs leading-4 text-secondary-ink">Uses this profile’s tools and memory. Existing sessions stay on their original profile.</p>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function Workspace({ gateway, selected, phone, watch }: { gateway: GatewayModel; selected: string | null; phone: boolean; watch: UpdateWatch }) {
  const workspace = useModel(workspaceOf(gateway))
  const location = useLocation()
  const navigate = useNavigate()
  const live = gateway.onlineLink
  const link = gateway.linkState
  // Until the list was read on this connection, "no sessions" isn't known.
  const pending = !gateway.isDemo && (link.kind === 'connecting' || (!!live && workspace.loadedOn !== gateway.connection && !workspace.listError))
  const loading = workspace.loading || pending
  const offline = link.kind === 'offline' ? emptyListText(link) : null
  // A failed start stays until you write, go elsewhere or start again.
  const [dismissed, setDismissed] = useState(false)
  const createError = dismissed ? null : workspace.createError
  const here = useRef(true)
  const requested = useRef(selected)
  requested.current = selected
  const profileList = JSON.stringify([...workspace.profiles.keys()].sort())
  useEffect(() => {
    here.current = true
    const refresh = () => void workspace.refresh(requested.current)
    refresh()
    if (live) setDismissed(true)
    let timer: ReturnType<typeof setTimeout> | undefined
    let stale = false
    // A change that arrives during a read or a start waits for it, then the list is read again.
    const flush = () => {
      timer = undefined
      if (!stale || document.hidden) return
      if (workspace.loading || workspace.creating) {
        timer = setTimeout(flush, 600)
        return
      }
      stale = false
      refresh()
    }
    const changed = () => {
      if (!live) return
      stale = true
      if (!document.hidden) timer ??= setTimeout(flush, 1200)
    }
    const off = gateway.events.on('event', event => { if ((event.type as string) === 'sessions.changed' && workspace.concerns(event.payload)) changed() })
    document.addEventListener('visibilitychange', changed)
    return () => {
      here.current = false
      clearTimeout(timer)
      off()
      document.removeEventListener('visibilitychange', changed)
    }
  }, [workspace, live, gateway, gateway.connection, profileList])
  const rows = workspace.rows
  const row = rows.find((item) => item.id === selected)
  const active = row?.unavailable ? undefined : row?.id
  useEffect(() => {
    if (active) workspace.attach(active)
    gateway.setVisibleContact(active ? sessionContact(active) : null)
  }, [gateway, active, workspace, live, gateway.connection])
  useEffect(() => () => gateway.setVisibleContact(null), [gateway])
  const select = (id: string | null) => {
    setDismissed(true)
    navigate(path(gateway, id), { state: location.state })
  }
  const draft = useModel(gateway.drafts.entry(workspace.newProfile === 'default' ? 'workspace:new' : 'workspace:new:' + workspace.newProfile))
  const start = (send: boolean) => {
    const first = !selected ? draft.text : ''
    if (workspace.creating) return
    setDismissed(false)
    void workspace.create().then((id) => {
      if (!id || !here.current || location.pathname !== window.location.pathname) return
      if (first.trim()) {
        const key = sessionContact(id)
        const thread = gateway.thread(key)
        if (send && thread.canSend) thread.send(first)
        else gateway.drafts.setText(key, first)
        if (draft.text === first) draft.setText('')
        gateway.drafts.save()
      }
      select(id)
    })
  }
  const create = () => start(false)
  useShortcut('newChat', create)
  const size = useSessionSidebarSize()
  const rail = !phone && size.isRail
  const aside = useRef<HTMLElement>(null)
  const refocus = useRef(false)
  const toggle = () => {
    // What had the focus goes with the old layout: the other toggle takes it.
    const focused = document.activeElement
    refocus.current = !!focused && !!aside.current?.contains(focused) && focused.getAttribute('role') !== 'separator'
    size.toggle()
  }
  useLayoutEffect(() => {
    if (!refocus.current) return
    refocus.current = false
    aside.current?.querySelector<HTMLElement>('[data-sidebar-toggle]')?.focus({ preventScroll: true })
  }, [rail])
  // The last to register a key gets it, and the shell's effects run after this page's: register a pass later.
  const [shellReady, setShellReady] = useState(false)
  useEffect(() => setShellReady(true), [])
  useShortcut('toggleSidebar', toggle, shellReady && !phone)
  const archive = (id: string, archived: boolean) => {
    const pinned = rows.find((item) => item.id === id)?.pinned === true
    workspace.change(id, { archived, pinned: false })
    if (archived) toast('Session archived', { action: { label: 'Undo', onClick: () => workspace.change(id, { archived: false, pinned }) } })
    if (archived && selected === id) {
      workspace.last = null
      select(null)
    }
  }
  const retry = (id: string | null) => {
    if (live || gateway.isDemo) void workspace.refresh(id)
    else gateway.reconnect()
  }
  // Offline, the gateway button already says so. A failed start is said once: under the message on the start page, else in the list.
  const listError = pending || !link.isOnline ? null : workspace.listError
  const failedInList = phone || selected ? createError : null
  const picker = workspace.profiles.size > 1
  const lead = <ModeSwitch active gateway={gateway} phone={phone} rail={rail} />
  const list = () => (
    <aside ref={aside} aria-label="Sessions" data-mode={rail ? 'rail' : 'list'} className="sidebar-shell group/sidebar relative flex h-full min-h-0 w-full flex-col border-e border-border bg-window text-ink">
      {rail ? <SessionRail gateway={gateway} watch={watch} lead={lead} creating={workspace.creating} onNew={create} onExpand={toggle} /> : (
        <>
          <SessionSidebar
            lead={lead} phone={phone}
            collapse={!phone && (
              <IconButton size={30} look="plain" label="Collapse Sidebar" tip={withShortcut('Collapse Sidebar', 'toggleSidebar')} icon={PanelLeft} onClick={toggle} data-sidebar-toggle=""
                className="pointer-fine:opacity-0 group-hover/sidebar:opacity-100 group-focus-within/sidebar:opacity-100" />
            )}
            profilePicker={picker && <ProfilePicker workspace={workspace} compact />}
            rows={rows} selected={selected} loading={loading} error={failedInList ?? listError} offline={offline} creating={workspace.creating}
            onNew={create} onSelect={select} onRetry={() => (failedInList ? create() : retry(selected))}
            onRename={(id, title) => workspace.change(id, { title })} onPin={(id, pinned) => workspace.change(id, { pinned })}
            onArchive={archive}
          />
          <SessionFooter gateway={gateway} phone={phone} watch={watch} />
        </>
      )}
      {!phone && <SessionResizeEdge size={size} onToggle={toggle} />}
    </aside>
  )
  const recent = rows.filter((item) => !item.archived).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
  const pane = (id: string | null) => {
    const item = rows.find((each) => each.id === id) ?? null
    if (id && (!item || item.unavailable)) {
      return (
        <SessionPlaceholder phone={phone} loading={loading && !item} onRetry={() => retry(id)} onBack={() => select(null)}
          title={offline ? 'Can’t open this session yet' : item ? 'This session is no longer on the gateway' : 'This session isn’t in the current list'}
          note={offline ?? listError ?? undefined}>
          <SessionDraft key={id} gateway={gateway} id={id} />
        </SessionPlaceholder>
      )
    }
    return (
      <main className="h-full min-w-0 flex-1 bg-pane" aria-label={item?.title ?? 'Sessions'}>
        <SessionPane row={item} recent={recent} phone={phone} onSelect={select} onBack={() => select(null)} onNew={create}
          profilePicker={picker && <ProfilePicker workspace={workspace} />}
          firstMessage={draft.text} onFirstMessage={(value) => { draft.setText(value); setDismissed(true) }} onStart={() => start(true)} creating={workspace.creating} startError={createError} offline={offline}
          onRename={(title) => item && workspace.change(item.id, { title })}
          onPin={(pinned) => item && workspace.change(item.id, { pinned })}
          onArchive={() => item && archive(item.id, !item.archived)}>
          {item && <ThreadPane key={item.id} gatewayId={gateway.id} contactId={sessionContact(item.id)} />}
        </SessionPane>
      </main>
    )
  }
  return <ShellPages isPhone={phone} open={selected} list={list} sidebar={list} sidebarWidth={size.width} render={pane} empty={pane(null)} onBack={() => select(null)} />
}
