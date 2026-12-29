/** Bots and visible Hermes sessions share chat controls, never a sidebar, draft or selection. */
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Bot, ChevronDown, MessagesSquare, SlidersHorizontal } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { sessionContact, workspaceOf, type SessionWorkspace } from '@/model/chat/workspace'
import { gatewayPath } from '@/features/shell/routes'
import { ShellPages } from '@/features/shell/ShellPages'
import { useShortcut } from '@/features/shell/useShortcuts'
import { ThreadPane } from '@/features/thread/ThreadPane'
import { SessionSidebar } from './SessionSidebar'
import { SessionPane } from './SessionPane'

const path = (gateway: GatewayModel, session?: string | null) =>
  gatewayPath(gateway.id) + '/sessions' + (session ? '/' + encodeURIComponent(session) : '')

/** Bots or Sessions, as two icons for a sidebar's top row: 68 px wide (78 for touch, 62 in the rail), with no margins of its own. */
export function ModeSwitch({ gateway, rail = false, active = false, phone = false }: { gateway: GatewayModel; rail?: boolean; active?: boolean; phone?: boolean }) {
  const navigate = useNavigate()
  const location = useLocation()
  const choose = (sessions: boolean) => {
    if (sessions === active) return
    const base = gatewayPath(gateway.id)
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
          className={cn('relative flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full text-[13px] text-secondary-ink outline-none hover:bg-selection hover:text-ink focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-selection', compact ? 'size-8 pointer-coarse:size-11' : 'h-8 max-w-36 px-2')}>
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

export function Workspace({ gateway, selected, phone }: { gateway: GatewayModel; selected: string | null; phone: boolean }) {
  const workspace = useModel(workspaceOf(gateway))
  const location = useLocation()
  const navigate = useNavigate()
  const live = gateway.onlineLink
  const here = useRef(true)
  const requested = useRef(selected)
  requested.current = selected
  const profileList = JSON.stringify([...workspace.profiles.keys()].sort())
  useEffect(() => {
    here.current = true
    const refresh = () => void workspace.refresh(requested.current)
    refresh()
    let timer: ReturnType<typeof setTimeout> | undefined
    const changed = () => {
      if (document.hidden || timer || !live) return
      timer = setTimeout(() => {
        timer = undefined
        if (!document.hidden && !workspace.loading && !workspace.creating) refresh()
      }, 1200)
    }
    const off = gateway.events.on('event', event => { if ((event.type as string) === 'sessions.changed') changed() })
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
  const select = (id: string | null) => navigate(path(gateway, id), { state: location.state })
  const draft = useModel(gateway.drafts.entry(workspace.newProfile === 'default' ? 'workspace:new' : 'workspace:new:' + workspace.newProfile))
  const start = (send: boolean) => {
    const first = !selected ? draft.text : ''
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
  const archive = (id: string, archived: boolean) => {
    workspace.change(id, { archived, pinned: false })
    if (archived && selected === id) {
      workspace.last = null
      select(null)
    }
  }
  const list = () => (
    <aside aria-label="Sessions" className="sidebar-shell flex h-full min-h-0 w-full flex-col border-e border-border bg-window text-ink">
      <SessionSidebar
        lead={<ModeSwitch active gateway={gateway} phone={phone} />} phone={phone}
        profilePicker={<ProfilePicker workspace={workspace} compact />}
        rows={rows} selected={selected} loading={workspace.loading} error={workspace.error}
        onNew={create} onSelect={select} onRetry={() => void workspace.refresh(selected)}
        onRename={(id, title) => workspace.change(id, { title })} onPin={(id, pinned) => workspace.change(id, { pinned })}
        onArchive={archive}
      />
    </aside>
  )
  const recent = rows.filter((item) => !item.archived).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
  const pane = (id: string | null) => {
    const item = rows.find((each) => each.id === id) ?? null
    if (id && (!item || item.unavailable)) {
      return (
        <main className="flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-pane px-6 text-center text-sm text-secondary-ink">
          <p role="status">{workspace.loading ? 'Opening session…' : workspace.error || 'This session isn’t in the current list.'}</p>
          {!workspace.loading && <button type="button" className="cursor-pointer rounded-full bg-selection px-4 py-2 text-ink" onClick={() => void workspace.refresh(id)}>Try again</button>}
          <button type="button" className="cursor-pointer py-2 text-ink hover:underline" onClick={() => select(null)}>Back to sessions</button>
        </main>
      )
    }
    return (
      <main className="h-full min-w-0 flex-1 bg-pane" aria-label={item?.title ?? 'Sessions'}>
        <SessionPane row={item} recent={recent} phone={phone} onSelect={select} onBack={() => select(null)} onNew={create}
          profilePicker={<ProfilePicker workspace={workspace} />}
          firstMessage={draft.text} onFirstMessage={(value) => draft.setText(value)} onStart={() => start(true)} creating={workspace.creating}
          onRename={(title) => item && workspace.change(item.id, { title })}
          onPin={(pinned) => item && workspace.change(item.id, { pinned })}
          onArchive={() => item && archive(item.id, !item.archived)}>
          {item && <ThreadPane key={item.id} gatewayId={gateway.id} contactId={sessionContact(item.id)} />}
        </SessionPane>
      </main>
    )
  }
  return <ShellPages isPhone={phone} open={selected} list={list} sidebar={list} sidebarWidth={282} render={pane} empty={pane(null)} onBack={() => select(null)} />
}
