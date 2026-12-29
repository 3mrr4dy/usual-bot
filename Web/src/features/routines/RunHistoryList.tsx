/** Activity's History: past runs of every Bot's routines, newest first. A run opens what was said in it. */
import { useEffect, useState } from 'react'
import { ProfileButton, ProfileFailure, ProfileLoading, ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { RunRow } from '@/features/routines/RunRow'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { runHistory } from '@/model/routines/activity'
import type { RoutineGroup } from '@/model/routines/groups'
import { routineTitle } from '@/model/routines/routine'
import type { RoutineRun } from '@/model/routines/run'

const page = 40

export function RunHistoryList({ gateway, groups, online, open }: { gateway: GatewayModel; groups: RoutineGroup[]; online: boolean; open: (contactId: string, id: string, run: RoutineRun) => void }) {
  const history = useModel(runHistory(gateway))
  const [limit, setLimit] = useState(page)
  // Every Bot's list first, so the runs are asked for once rather than again as each list lands.
  const settled = groups.every((group) => group.list.phase !== 'loading')
  const key = groups.flatMap(({ contact, list }) => list.routines.map((routine) => [contact.id, routine.id, routine.lastRun, list.isRunning(routine)].join(' '))).join('\n')
  useEffect(() => {
    if (online && settled) void history.read(groups)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` says when a routine has run since
  }, [history, online, settled, key])

  const rows = history.rows.flatMap((row) => {
    const group = groups.find((item) => item.contact.id === row.contactId)
    const routine = group?.list.routine(row.routineId)
    return group && routine ? [{ ...row, title: routineTitle(routine, group.list.profile), bot: group.contact.name }] : []
  })
  const busy = online && (!settled || history.loading || !history.loaded)
  return (
    <ProfileSection footer="The latest runs of each routine your Bots still have.">
      {history.missing > 0 && !busy && online && (
        <ProfileFailure
          message={`Couldn’t read the runs of ${history.missing === 1 ? '1 routine' : `${history.missing} routines`}.${history.failure ? ` ${history.failure}` : ''}`}
          retry={() => history.read(groups)}
        />
      )}
      {rows.slice(0, limit).map(({ contactId, routineId, run, title, bot }) => (
        <RunRow key={`${contactId}/${routineId}/${run.id}`} run={run} title={title} bot={bot} open={() => open(contactId, routineId, run)} />
      ))}
      {rows.length === 0 && (busy ? <ProfileLoading label="Loading past runs" /> : history.missing === 0 && <ProfileNote>{online ? 'Nothing has run yet.' : 'Past runs show when the gateway is back.'}</ProfileNote>)}
      {rows.length > limit && <ProfileButton onClick={() => setLimit(limit + page)}>Show More</ProfileButton>}
    </ProfileSection>
  )
}
