/**
 * Everything under way across a gateway, for the Activity page: chats, rooms, Sessions and routines at
 * work, routines that went wrong, what runs next, and past runs. It only reads what other models
 * hold; each action is that model's own.
 */
import type { ChatThread } from '@/model/chat/ChatThread'
import { sessionContact, workspaceOf } from '@/model/chat/workspace'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { describeError } from '@/gateway/errors'
import { Disconnected } from '@/model/profile/http'
import type { RoutineGroup } from '@/model/routines/groups'
import type { Routine } from '@/model/routines/routine'
import type { RoutineRun } from '@/model/routines/run'

export interface GroupRoutine {
  group: RoutineGroup
  routine: Routine
}

const every = (groups: readonly RoutineGroup[]): GroupRoutine[] => groups.flatMap((group) => group.list.routines.map((routine) => ({ group, routine })))

export const runningRoutines = (groups: readonly RoutineGroup[]) => every(groups).filter(({ group, routine }) => group.list.isRunning(routine))

/** Went wrong last time, latest first. One running again has its answer coming, so it's only under Running. */
export function failedRoutines(groups: readonly RoutineGroup[]): GroupRoutine[] {
  return every(groups)
    .filter(({ group, routine }) => (routine.lastRunFailed || routine.lastRunBlocked || routine.deliveryError !== undefined) && !group.list.isRunning(routine))
    .sort((a, b) => (b.routine.lastRun ?? 0) - (a.routine.lastRun ?? 0))
}

export function upcomingRoutines(groups: readonly RoutineGroup[]): GroupRoutine[] {
  return every(groups)
    .filter(({ group, routine }) => routine.isOn && !routine.isFinished && routine.nextRun !== undefined && !group.list.isRunning(routine))
    .sort((a, b) => a.routine.nextRun! - b.routine.nextRun!)
}

/**
 * Whether a routine that went wrong can be run again from here. `safe`: Hermes stopped it before it
 * started, so nothing is repeated. `ask`: it may have done part of its work. `null`: it ran and only
 * posting its result failed, or it's paused or finished, which running it now would undo.
 */
export function retryOf(routine: Routine): 'safe' | 'ask' | null {
  if (!routine.isOn || routine.isFinished) return null
  if (routine.lastRunBlocked) return 'safe'
  return routine.lastRunFailed ? 'ask' : null
}

export interface RunningChat {
  /** The contact to open: a Bot, a room, or `session:<id>`. */
  id: string
  title: string
  /** Whose face it shows, when it's a Bot this gateway lists. */
  contact: Contact | null
  /** What it's on, when this page knows. */
  detail?: string
  /** Stops the reply that's running. Absent when there's none here to stop. */
  stop?: () => void
  stopFailure?: string
}

/** What a chat is on: its helpers' work, or the message it's answering. */
function workOf(thread: ChatThread): string | undefined {
  if (thread.state.isRunning) {
    const asked = thread.state.items.findLast((item) => item.content.kind === 'user')?.content
    return (asked?.kind === 'user' && asked.text.trim()) || undefined
  }
  if (thread.backgroundTasks.length > 0) return thread.backgroundTasks.map((task) => task.task).join(' · ')
  if (thread.runningProcesses.length > 0) return thread.runningProcesses.length === 1 ? '1 background command' : `${thread.runningProcesses.length} background commands`
  return undefined
}

const stopOf = (thread: ChatThread | null) => (thread?.state.isRunning && thread.canSend ? () => thread.stop() : undefined)

/** Chats, rooms and Sessions at work now. A Bot that's only running a routine is left to that routine. */
export function runningChats(model: GatewayModel, groups: readonly RoutineGroup[]): RunningChat[] {
  const byRoutine = new Set(runningRoutines(groups).map(({ group }) => group.contact.id))
  const rows: RunningChat[] = []
  const seen = new Set<string>()
  for (const contact of [...model.orderedContacts, ...model.hiddenBots]) {
    if (seen.has(contact.id)) continue
    seen.add(contact.id)
    if (contact.kind === 'room') {
      const room = model.rooms.get(contact.id)
      if (contact.activity === 'working') rows.push({ id: contact.id, title: contact.name, contact, stop: room && model.onlineLink ? () => room.stop() : undefined })
      continue
    }
    const thread = model.existingThread(contact.id)
    const busy = thread?.isBusy === true
    // One waiting on you is under that, unless a reply is running too.
    if (thread?.needsYou && !thread.state.isRunning) continue
    if (!busy && (contact.activity !== 'working' || byRoutine.has(contact.id))) continue
    rows.push({ id: contact.id, title: contact.name, contact, detail: thread ? workOf(thread) : undefined, stop: stopOf(thread), stopFailure: thread?.stopFailure ?? undefined })
  }
  for (const session of workspaceOf(model).rows) {
    const id = sessionContact(session.id)
    const thread = model.existingThread(id)
    if (thread?.needsYou || !(session.running || thread?.isBusy)) continue
    rows.push({ id, title: session.title, contact: botOf(model, session.profile), detail: thread ? workOf(thread) : undefined, stop: stopOf(thread), stopFailure: thread?.stopFailure ?? undefined })
  }
  return rows
}

function botOf(model: GatewayModel, profile: string): Contact | null {
  return [...model.contacts, ...model.hiddenBots].find((contact) => contact.kind === 'agent' && profileOf(contact) === profile) ?? null
}

/** Sessions that need you, as contacts `waitingRows` reads. The sidebar's own list has only Bots and rooms. */
export function waitingSessions(model: GatewayModel): Contact[] {
  return workspaceOf(model).rows.flatMap((session) => {
    const id = sessionContact(session.id)
    const contact = model.sessionContacts.get(id)
    return contact && model.existingThread(id)?.needsYou ? [{ ...contact, name: session.title, activity: 'needsYou' as const }] : []
  })
}

export interface PastRun {
  contactId: string
  routineId: string
  run: RoutineRun
}

/** Routines asked at a time: Hermes has no call for every routine's runs. */
const together = 3

/** Past runs of every routine, newest first. Read when History shows, and again for a routine that has run since. */
export class RunHistory extends Observable {
  private runs = new Map<string, { stamp: string; rows: PastRun[] }>()
  private generation = 0
  loading = false
  /** Read through at least once. */
  loaded = false
  /** Routines whose runs couldn't be read this time. */
  missing = 0
  failure: string | null = null

  get rows(): PastRun[] {
    return [...this.runs.values()].flatMap((entry) => entry.rows).sort((a, b) => b.run.started - a.run.started)
  }

  /** `again` reads every routine's, not only those that changed. */
  async read(groups: readonly RoutineGroup[], again = false): Promise<void> {
    const generation = ++this.generation
    const wanted = every(groups).map((item) => ({
      ...item,
      key: `${item.group.contact.id}\n${item.routine.id}`,
      stamp: [item.routine.lastRun, item.group.list.isRunning(item.routine), item.routine.lastRunFailed, item.routine.lastRunBlocked].join(' ')
    }))
    // A deleted routine's runs went with it. A list that isn't read yet keeps what it had.
    const present = new Set(wanted.map((item) => item.key))
    const read = new Set(groups.filter((group) => group.list.phase === 'ready').map((group) => group.contact.id))
    for (const key of this.runs.keys()) if (!present.has(key) && read.has(key.split('\n')[0])) this.runs.delete(key)

    const due = wanted.filter((item) => again || this.runs.get(item.key)?.stamp !== item.stamp)
    this.loading = due.length > 0
    this.changed()
    let missing = 0
    let failure: string | null = null
    let next = 0
    const worker = async () => {
      while (next < due.length && generation === this.generation) {
        const { group, routine, key, stamp } = due[next++]
        try {
          const runs = await group.list.runs(routine)
          if (generation !== this.generation) return
          this.runs.set(key, { stamp, rows: runs.map((run) => ({ contactId: group.contact.id, routineId: routine.id, run })) })
        } catch (error) {
          missing++
          if (!(error instanceof Disconnected)) failure = describeError(error)
        }
      }
    }
    await Promise.all(Array.from({ length: together }, worker))
    if (generation !== this.generation) return
    this.loading = false
    this.loaded = true
    this.missing = missing
    this.failure = failure
    this.changed()
  }
}

const histories = new WeakMap<GatewayModel, RunHistory>()

/** Kept with the gateway, so coming back to History shows it at once. */
export function runHistory(model: GatewayModel): RunHistory {
  let history = histories.get(model)
  if (!history) {
    history = new RunHistory()
    histories.set(model, history)
  }
  return history
}
