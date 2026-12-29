/**
 * Activity (`/g/:id/activity`): everything under way on this gateway in one place, from Bots and
 * Sessions alike. What waits on you, what's running, routines that went wrong and what runs next;
 * `/activity/history` has past runs. A page of its own as Routines is, in the chat's place or the
 * whole of a phone. `?bot=…&routine=…` opens a routine over it, so a link lands on one.
 */
import { ChevronLeft, WifiOff } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { IconButton } from '@/components/IconButton'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { SheetForm } from '@/features/profile/SheetForm'
import { ActivityNow } from '@/features/routines/ActivityNow'
import { useModels } from '@/features/routines/AllRoutinesPage'
import { RoutineDetail } from '@/features/routines/RoutineDetail'
import { RunHistoryList } from '@/features/routines/RunHistoryList'
import { RunPage } from '@/features/routines/RunPage'
import { useRoutineRefresh } from '@/features/routines/useRoutineRefresh'
import { useShellNavigation } from '@/features/shell/navigation'
import { activityPath, type ActivityView, parseRoute } from '@/features/shell/routes'
import { workspaceOf } from '@/model/chat/workspace'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { orderedGroups, routineGroups } from '@/model/routines/groups'
import type { RoutineRun } from '@/model/routines/run'

/** `view` is `null` while the page slides away on a phone: it stays on what it showed. */
export function ActivityPage({ gateway: shared, isPhone, view: routeView }: { gateway: GatewayModel; isPhone: boolean; view: ActivityView | null }) {
  const gateway = useModel(shared)
  const workspace = useModel(workspaceOf(shared))
  const navigation = useShellNavigation()
  const navigate = useNavigate()
  const location = useLocation()
  const [view, setView] = useState<ActivityView>(routeView ?? 'now')
  if (routeView && routeView !== view) setView(routeView)
  const contacts = gateway.contacts
  const hidden = gateway.hiddenBots
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the Bots name the groups
  const groups = useMemo(() => orderedGroups(routineGroups(gateway)), [gateway, contacts, hidden])
  const lists = useMemo(() => groups.map((group) => group.list), [groups])
  useModels(lists)
  const online = gateway.linkState.kind === 'online'
  useRoutineRefresh(lists, online, false)
  // Sessions list themselves only once their page has been open on this connection.
  const connection = gateway.connection
  useEffect(() => {
    if (online && !gateway.isDemo && !workspace.loading && workspace.loadedOn !== connection) void workspace.refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once a connection, not on each change to the list
  }, [gateway, online, connection])

  // The routine in the address, and the past run opened over it.
  const search = new URLSearchParams(location.search)
  const botId = routeView ? search.get('bot') : null
  const routineId = routeView ? search.get('routine') : null
  const opened = routineId ? groups.find((group) => group.contact.id === botId) : undefined
  const [run, setRun] = useState<RoutineRun | null>(null)
  const state = location.state as { from?: string; sheet?: boolean } | null
  const openRoutine = (contactId: string, id: string, at: RoutineRun | null = null) => {
    setRun(at)
    navigate(`${activityPath(gateway.id, view)}?${new URLSearchParams({ bot: contactId, routine: id })}`, { state: { ...state, sheet: true } })
  }
  const closeRoutine = () => {
    setRun(null)
    if (state?.sheet) navigate(-1)
    else navigate(activityPath(gateway.id, view), { replace: true, state })
  }

  const from = state?.from ? parseRoute(state.from.split('?')[0]) : null
  const fromSession = from?.kind === 'workspace'
  const back = fromSession ? 'Sessions' : from && from.kind !== 'gateway' ? 'Back' : isPhone ? 'Chats' : null
  const { ref: body, onFocus } = useKeptFocus()
  const routine = opened?.list.routine(routineId ?? '')

  return (
    <main className="flex h-full min-w-0 flex-1 flex-col bg-pane" aria-labelledby="activity-title">
      <header className={isPhone ? 'flex h-[60px] shrink-0 items-center gap-2 px-3' : 'flex h-[54px] shrink-0 items-center gap-2 px-4'}>
        {isPhone || fromSession ? <IconButton label={back ?? 'Back'} tip={back === 'Back' ? 'Back' : `Back to ${back ?? 'Chats'}`} icon={ChevronLeft} size={isPhone ? 44 : 36} onClick={() => navigation.closeActivity()} /> : <span className="size-9 shrink-0" />}
        <h1 id="activity-title" className={isPhone ? 'flex-1 text-center text-[17px] font-semibold text-ink' : 'flex-1 text-center text-[15px] font-semibold text-ink'}>
          Activity
        </h1>
        <span className={isPhone ? 'size-11 shrink-0' : 'size-9 shrink-0'} />
      </header>
      <div ref={body} tabIndex={-1} onFocus={onFocus} className="thin-scroll min-h-0 flex-1 overflow-y-auto outline-none">
        <div className="mx-auto flex w-full max-w-[640px] flex-col gap-5 px-4 pt-2 pb-[calc(2rem+env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-2.5">
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              aria-label="Show"
              value={view}
              onValueChange={(value) => value && navigate(activityPath(gateway.id, value as ActivityView), { replace: true, state })}
              className="w-full"
            >
              <ToggleGroupItem value="now" className="flex-1">
                Now
              </ToggleGroupItem>
              <ToggleGroupItem value="history" className="flex-1">
                History
              </ToggleGroupItem>
            </ToggleGroup>
            {!online && (
              <p role="status" className="flex items-start gap-1.5 px-1 text-[12.5px] text-secondary-ink">
                <WifiOff className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                Offline. This is how things were last seen; you can act on them when the gateway is back.
              </p>
            )}
          </div>
          {view === 'now' ? (
            <ActivityNow gateway={gateway} groups={groups} online={online} openRoutine={openRoutine} openChat={(id) => navigation.openContact(id)} openRoutines={() => navigation.openRoutines()} />
          ) : (
            <RunHistoryList gateway={gateway} groups={groups} online={online} open={openRoutine} />
          )}
          {groups
            .filter((group) => group.list.phase === 'failed')
            .map((group) => (
              <ProfileSection key={group.contact.id}>
                <ProfileNote>
                  Couldn’t read <bdi>{group.contact.name}</bdi>’s routines. {group.list.failure}
                </ProfileNote>
              </ProfileSection>
            ))}
        </div>
      </div>
      {opened && routine && run ? (
        <RunPage list={opened.list} routine={routine} run={run} agentName={opened.contact.name} back={() => setRun(null)} />
      ) : opened && opened.list.phase === 'ready' ? (
        <RoutineDetail list={opened.list} id={routineId!} agentName={opened.contact.name} close={closeRoutine} />
      ) : (
        // A link to a Bot that's gone, once the Bots are here to tell.
        routineId && !opened && groups.length > 0 && (
          <SheetForm title="Routine" action={{ title: 'Close', perform: closeRoutine }}>
            <p className="py-6 text-center text-secondary-ink">This routine is gone.</p>
          </SheetForm>
        )
      )}
    </main>
  )
}

/** A row you acted on leaves with its buttons: the page keeps the keyboard, not the document. */
function useKeptFocus() {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef<Element | null>(null)
  useLayoutEffect(() => {
    if (!last.current || last.current.isConnected) return
    last.current = null
    if (document.activeElement === null || document.activeElement === document.body) ref.current?.focus({ preventScroll: true })
  })
  return {
    ref,
    onFocus: ({ target }: { target: Element }) => {
      last.current = target
    }
  }
}
