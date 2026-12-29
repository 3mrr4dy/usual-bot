/** Activity's reading of routines: what's running, wrong and next, when Run Again is offered, and past runs. */
import { describe, expect, it, vi } from 'vitest'
import { makeContact } from '@/model/contact'
import { failedRoutines, retryOf, RunHistory, runningRoutines, upcomingRoutines } from '@/model/routines/activity'
import type { RoutineBackend } from '@/model/routines/backend'
import type { RoutineGroup } from '@/model/routines/groups'
import { makeRoutine, type Routine } from '@/model/routines/routine'
import { RoutineList } from '@/model/routines/RoutineList'
import type { RoutineRun } from '@/model/routines/run'

const routine = (id: string, fields: Partial<Routine> = {}) => makeRoutine({ id, name: id, schedule: '0 8 * * *', isOn: true, ...fields })
const run = (id: string, started: number): RoutineRun => ({ id, started, status: 'finished', isScriptOnly: false })

function group(id: string, routines: Routine[], runs: (id: string) => Promise<RoutineRun[]> = async () => []): RoutineGroup {
  const list = new RoutineList(id, { runs } as unknown as RoutineBackend)
  list.routines = routines
  list.phase = 'ready'
  return { contact: makeContact({ id, name: id }), list }
}
const names = (items: { routine: Routine }[]) => items.map((item) => item.routine.id)

describe('what Activity shows of routines', () => {
  it('puts each under one heading: a failed one that’s running again is only running', () => {
    const groups = [
      group('ops', [routine('again', { isRunningNow: true, lastRunFailed: true, nextRun: 5 }), routine('old', { lastRunFailed: true, lastRun: 1, nextRun: 30 }), routine('unposted', { deliveryError: 'No chat', lastRun: 2 })]),
      group('atlas', [routine('soon', { nextRun: 10 }), routine('paused', { isOn: false, nextRun: 1 }), routine('done', { isFinished: true, nextRun: 1 })])
    ]
    expect(names(runningRoutines(groups))).toEqual(['again'])
    expect(names(failedRoutines(groups))).toEqual(['unposted', 'old'])
    expect(names(upcomingRoutines(groups))).toEqual(['soon', 'old'])
  })

  it('offers Run Again at once only where nothing ran, and never for a paused routine or an unposted result', () => {
    expect(retryOf(routine('blocked', { lastRunBlocked: true }))).toBe('safe')
    expect(retryOf(routine('failed', { lastRunFailed: true }))).toBe('ask')
    expect(retryOf(routine('unposted', { deliveryError: 'No chat' }))).toBeNull()
    expect(retryOf(routine('paused', { lastRunFailed: true, isOn: false }))).toBeNull()
    expect(retryOf(routine('finished', { lastRunFailed: true, isFinished: true }))).toBeNull()
  })
})

describe('past runs', () => {
  it('merges every routine’s, newest first, and asks again only for one that has run since', async () => {
    const ops = vi.fn(async (id: string) => [run(`${id}-2`, 30), run(`${id}-1`, 10)])
    const atlas = vi.fn(async (id: string) => [run(`${id}-1`, 20)])
    const groups = [group('ops', [routine('health', { lastRun: 30 })], ops), group('atlas', [routine('papers', { lastRun: 20 })], atlas)]
    const history = new RunHistory()
    await history.read(groups)
    expect(history.rows.map((row) => row.run.id)).toEqual(['health-2', 'papers-1', 'health-1'])

    groups[1].list.routines = [routine('papers', { lastRun: 40 })]
    await history.read(groups)
    expect([ops.mock.calls.length, atlas.mock.calls.length]).toEqual([1, 2])
  })

  it('keeps what it read when one can’t be, counts it, and asks for it again', async () => {
    const bad = vi.fn(async (): Promise<RoutineRun[]> => [run('late', 5)]).mockRejectedValueOnce(new Error('No answer'))
    const groups = [group('ops', [routine('health')], async () => [run('ok', 1)]), group('atlas', [routine('papers')], bad)]
    const history = new RunHistory()
    await history.read(groups)
    expect(history.rows.map((row) => row.run.id)).toEqual(['ok'])
    expect(history.missing).toBe(1)
    await history.read(groups)
    expect(history.rows.map((row) => row.run.id)).toEqual(['late', 'ok'])
    expect(history.missing).toBe(0)
  })

  it('forgets a deleted routine’s runs, but not those of a list that isn’t read yet', async () => {
    const ops = group('ops', [routine('health')], async () => [run('a', 1)])
    const history = new RunHistory()
    await history.read([ops])
    ops.list.routines = []
    ops.list.phase = 'loading'
    await history.read([ops])
    expect(history.rows).toHaveLength(1)
    ops.list.phase = 'ready'
    await history.read([ops])
    expect(history.rows).toHaveLength(0)
  })
})
