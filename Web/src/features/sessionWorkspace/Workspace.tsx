/** Bots and visible Hermes sessions share chat controls, never a sidebar, draft or selection. */
import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { Bot, MessagesSquare } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { cn } from '@/lib/utils'
import { useModel } from '@/model/observable'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { sessionContact, workspaceOf } from '@/model/chat/workspace'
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

export function Workspace({ gateway, selected, phone }: { gateway: GatewayModel; selected: string | null; phone: boolean }) {
  const workspace = useModel(workspaceOf(gateway))
  const location = useLocation()
  const navigate = useNavigate()
  const live = gateway.onlineLink
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    void workspace.refresh()
    return () => { here.current = false }
  }, [workspace, live])
  const rows = workspace.rows
  const row = rows.find((item) => item.id === selected)
  const active = row?.id
  useEffect(() => {
    if (active) workspace.attach(active)
    gateway.setVisibleContact(active ? sessionContact(active) : null)
  }, [gateway, active, workspace, live])
  useEffect(() => () => gateway.setVisibleContact(null), [gateway])
  const select = (id: string | null) => navigate(path(gateway, id), { state: location.state })
  const draft = useModel(gateway.drafts.entry('workspace:new'))
  const start = (send: boolean) => {
    const first = !active ? draft.text : ''
    void workspace.create().then((id) => {
      if (!id || !here.current || location.pathname !== window.location.pathname) return
      if (first.trim()) {
        const key = sessionContact(id)
        const thread = gateway.thread(key)
        if (send && thread.canSend) thread.send(first)
        else gateway.drafts.setText(key, first)
        if (draft.text === first) draft.setText('')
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
        rows={rows} selected={selected} loading={workspace.loading} error={workspace.error}
        onNew={create} onSelect={select} onRetry={() => void workspace.refresh()}
        onRename={(id, title) => workspace.change(id, { title })} onPin={(id, pinned) => workspace.change(id, { pinned })}
        onArchive={archive}
      />
    </aside>
  )
  const recent = rows.filter((item) => !item.archived).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 3)
  const pane = (id: string | null) => {
    const item = rows.find((each) => each.id === id) ?? null
    return (
      <main className="h-full min-w-0 flex-1 bg-pane" aria-label={item?.title ?? 'Sessions'}>
        <SessionPane row={item} recent={recent} phone={phone} onSelect={select} onBack={() => select(null)} onNew={create}
          firstMessage={draft.text} onFirstMessage={(value) => draft.setText(value)} onStart={() => start(true)} creating={workspace.creating}
          onRename={(title) => item && workspace.change(item.id, { title })}
          onPin={(pinned) => item && workspace.change(item.id, { pinned })}
          onArchive={() => item && archive(item.id, !item.archived)}>
          {item && <ThreadPane key={item.id} gatewayId={gateway.id} contactId={sessionContact(item.id)} />}
        </SessionPane>
      </main>
    )
  }
  return <ShellPages isPhone={phone} open={active ?? null} list={list} sidebar={list} sidebarWidth={304} render={pane} empty={pane(null)} onBack={() => select(null)} />
}
