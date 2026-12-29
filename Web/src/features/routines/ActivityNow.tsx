/** What's under way now, on Activity: what waits on you, what's running, routines that went wrong and the next to run. */
import { ChevronRight, CircleCheck, Clock, TriangleAlert } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { ProfileButton, ProfileLoading, ProfileSection, relativeTime } from '@/features/profile/ProfileParts'
import { useModels } from '@/features/routines/AllRoutinesPage'
import { scheduleWords } from '@/features/routines/routineWords'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useWaitingRows, WaitingRowView } from '@/features/sidebar/WaitingOnYou'
import { CardButton } from '@/features/thread/cards/Card'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { failedRoutines, type GroupRoutine, retryOf, runningChats, runningRoutines, upcomingRoutines, waitingSessions } from '@/model/routines/activity'
import type { RoutineGroup } from '@/model/routines/groups'
import { routineTitle } from '@/model/routines/routine'

/** How many of the next runs show; Routines has them all. */
const upNext = 5

export function ActivityNow({
  gateway,
  groups,
  online,
  openRoutine,
  openChat,
  openRoutines
}: {
  gateway: GatewayModel
  groups: RoutineGroup[]
  online: boolean
  openRoutine: (contactId: string, id: string) => void
  openChat: (id: string) => void
  openRoutines: () => void
}) {
  const advanced = useChatPreferences().advancedView
  // A Session's requests and replies aren't in the gateway's own news, which is about the sidebar.
  const sessionIds = [...gateway.sessionContacts.keys()].filter((id) => gateway.existingThread(id)).join('\n')
  const threads = useMemo(() => sessionIds.split('\n').flatMap((id) => gateway.existingThread(id) ?? []), [gateway, sessionIds])
  useModels(threads)
  const waiting = useWaitingRows(gateway, advanced, waitingSessions(gateway))
  const chats = runningChats(gateway, groups)
  const running = runningRoutines(groups)
  const failed = failedRoutines(groups)
  const upcoming = upcomingRoutines(groups)
  const loading = online && groups.some((group) => group.list.phase === 'loading')
  const [asking, setAsking] = useState<GroupRoutine | null>(null)
  const runAgain = (item: GroupRoutine) => item.group.list.runNow(item.routine)

  if (waiting.length + chats.length + running.length + failed.length + upcoming.length === 0) {
    if (loading) return <ProfileLoading label="Loading activity" />
    return (
      <div role="status" className="flex flex-col items-center gap-1 px-6 py-12 text-center">
        <CircleCheck className="mb-1.5 size-6 text-secondary-ink" strokeWidth={1.75} aria-hidden="true" />
        <p className="text-[15px] text-ink">{online ? 'Nothing under way' : 'Nothing was under way'}</p>
        <p className="text-[13px] text-secondary-ink">Running work, approvals and scheduled routines show here.</p>
      </div>
    )
  }
  return (
    <>
      {waiting.length > 0 && (
        <ProfileSection title={`Waiting on you (${waiting.length})`}>
          <ul aria-label="Waiting on you">
            {waiting.map((row) => (
              <WaitingRowView key={row.id} row={row} online={online} advanced={advanced} open={openChat} />
            ))}
          </ul>
        </ProfileSection>
      )}
      {chats.length + running.length > 0 && (
        <ProfileSection title={`Running (${chats.length + running.length})`}>
          {chats.map((chat) => (
            <WorkRow
              key={chat.id}
              contact={chat.contact}
              title={chat.title}
              detail={chat.stopFailure ? `Couldn’t stop it: ${chat.stopFailure}` : chat.detail}
              wrong={chat.stopFailure !== undefined}
              hint="Opens its chat"
              open={() => openChat(chat.id)}
            >
              {chat.stop && (
                <CardButton tone="soft" disabled={!online} aria-label={`Stop ${chat.title}`} onClick={chat.stop}>
                  Stop
                </CardButton>
              )}
            </WorkRow>
          ))}
          {running.map(({ group: { contact, list }, routine }) => {
            const outcome = list.outcomes.get(routine.id)
            const problem = outcome && !outcome.succeeded ? outcome.message : undefined
            const stopping = list.stopping.has(routine.id)
            return (
              <WorkRow
                key={`${contact.id}/${routine.id}`}
                contact={contact}
                title={routineTitle(routine, list.profile)}
                detail={problem ?? `Routine · ${contact.name}`}
                wrong={problem !== undefined}
                hint="Shows the routine and its past runs"
                open={() => openRoutine(contact.id, routine.id)}
              >
                {list.features.stop && (
                  <CardButton tone="soft" disabled={!online || stopping} aria-label={stopping ? undefined : `Stop ${routine.name}`} aria-description="Stops this run. The routine still runs at its next time." onClick={() => list.stop(routine)}>
                    {stopping ? 'Stopping…' : 'Stop'}
                  </CardButton>
                )}
              </WorkRow>
            )
          })}
        </ProfileSection>
      )}
      {failed.length > 0 && (
        <ProfileSection title={`Went wrong last time (${failed.length})`}>
          {failed.map((item) => {
            const { group, routine } = item
            const retry = retryOf(routine)
            const what = routine.lastRunBlocked ? 'Didn’t start' : routine.lastRunFailed ? 'Failed' : 'Ran, but its result wasn’t posted'
            const why = routine.lastRunBlocked || routine.lastRunFailed ? routine.lastError : routine.deliveryError
            return (
              <WorkRow
                key={`${group.contact.id}/${routine.id}`}
                contact={group.contact}
                title={routineTitle(routine, group.list.profile)}
                detail={why ? `${what}: ${why}` : what}
                wrong
                note={[group.contact.name, routine.lastRun === undefined ? '' : relativeTime(routine.lastRun, Date.now(), false)].filter(Boolean).join(' · ')}
                hint="Shows what went wrong and its past runs"
                open={() => openRoutine(group.contact.id, routine.id)}
              >
                {retry && (
                  <CardButton tone="soft" disabled={!online} aria-label={`Run ${routine.name} again`} onClick={() => (retry === 'ask' ? setAsking(item) : runAgain(item))}>
                    Run Again
                  </CardButton>
                )}
              </WorkRow>
            )
          })}
        </ProfileSection>
      )}
      <ProfileSection title="Up next">
        {upcoming.slice(0, upNext).map(({ group: { contact, list }, routine }) => (
          <WorkRow
            key={`${contact.id}/${routine.id}`}
            contact={contact}
            title={routineTitle(routine, list.profile)}
            detail={`${contact.name} · ${scheduleWords(routine)}`}
            hint="Shows the routine and its past runs"
            open={() => openRoutine(contact.id, routine.id)}
            end={relativeTime(routine.nextRun!, Date.now(), false)}
          />
        ))}
        {loading && upcoming.length === 0 && <ProfileLoading label="Loading routines" />}
        <ProfileButton icon={Clock} opens onClick={openRoutines}>
          All Routines
        </ProfileButton>
      </ProfileSection>
      <AlertDialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <AlertDialogContent className="bg-floating">
          <AlertDialogHeader>
            <AlertDialogTitle>Run “{asking?.routine.name}” again?</AlertDialogTitle>
            <AlertDialogDescription>It failed partway, so running it again can repeat work it already did.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={!online} onClick={() => asking && runAgain(asking)}>
              Run Again
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

/** One piece of work: the row opens it, and what you can do about it stands beside. */
function WorkRow({
  contact,
  title,
  detail,
  note,
  wrong = false,
  hint,
  end,
  open,
  children
}: {
  contact: Contact | null
  title: string
  detail?: string
  /** Whose it is and when, under what went wrong. */
  note?: string
  wrong?: boolean
  hint: string
  end?: string
  open: () => void
  children?: ReactNode
}) {
  return (
    <div className="flex min-h-12 items-center gap-2 pe-3">
      <button
        type="button"
        onClick={open}
        aria-description={hint}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 ps-3.5 text-start outline-none hover:bg-selection/60 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        {contact && <ContactAvatar contact={{ ...contact, activity: 'idle' }} members={[]} size={28} showsStatus={false} />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span dir={textDirection(title)} className="line-clamp-2 text-start text-[14px] leading-5 text-ink [overflow-wrap:anywhere]">
            {title}
          </span>
          {detail && (
            <span dir={textDirection(detail)} className={cn('line-clamp-2 text-start text-[12.5px] leading-[18px] [overflow-wrap:anywhere]', wrong ? 'text-danger' : 'text-secondary-ink')}>
              {wrong && <TriangleAlert className="me-1 inline size-3 align-[-1px]" aria-hidden="true" />}
              {detail}
            </span>
          )}
          {note && <span className="truncate text-[12.5px] leading-[18px] text-secondary-ink">{note}</span>}
        </span>
        {end && <span className="shrink-0 text-[12.5px] text-secondary-ink">{end}</span>}
        {!children && <ChevronRight className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />}
      </button>
      {children}
    </div>
  )
}
