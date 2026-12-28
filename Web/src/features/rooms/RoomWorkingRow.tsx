/**
 * Who's answering in a room, in one line however many they are: their faces, their names and how long
 * it has gone. A lead's first turn on a message picks who answers it, which it says instead.
 */
import { AgentAvatar, RoomAvatar } from '@/components/avatar/AgentAvatar'
import { ChatContactContext, useReplyElapsed, WorkingRow } from '@/features/thread/WorkingLine'
import type { Contact } from '@/model/contact'

export interface WorkingMember {
  id: string
  name: string
  contact: Contact | null
}

/** "Forge and Atlas are replying…", "Forge, Atlas and 2 more are replying…". */
export function workingLine(names: readonly string[], picking: boolean): string {
  if (names.length === 0) return 'Bots are replying…'
  if (names.length === 1) return picking ? `${names[0]} is picking who answers…` : `${names[0]} is replying…`
  const shown = names.length > 3 ? [names[0], names[1], `${names.length - 2} more`] : names
  return `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)} are replying…`
}

/** Faces shown before the names, at most. */
const facesShown = 3

export function RoomWorkingRow({ working, picking, since, members, isBusy }: { working: readonly WorkingMember[]; picking: boolean; since: number; members: Contact[]; isBusy: boolean }) {
  const started = Number.isFinite(since) ? since : null
  const words = workingLine(working.map((one) => one.name), picking)
  const elapsed = useReplyElapsed(working.length > 1 ? started : null)
  if (working.length === 0 && !isBusy) return null
  if (working.length === 1) {
    return (
      <ChatContactContext.Provider value={working[0].contact}>
        <WorkingRow words={{ text: words, since: started }} />
      </ChatContactContext.Provider>
    )
  }
  return (
    <span role="status" className="working-row flex min-h-7 min-w-0 items-center gap-2 ps-2">
      {working.length === 0 ? (
        // An older gateway says only that someone is answering, not who.
        <RoomAvatar members={members} size={24} />
      ) : (
        <span aria-hidden="true" className="flex shrink-0 -space-x-1.5">
          {working.slice(0, facesShown).map((one) => one.contact && <AgentAvatar key={one.id} contact={{ ...one.contact, activity: 'working' }} size={24} showsStatus={false} />)}
        </span>
      )}
      <span className="min-w-0 truncate text-[13px] text-ink">{words}</span>
      {elapsed && (
        <span aria-label={elapsed.spoken} className="shrink-0 text-[13px] text-secondary-ink tabular-nums">
          {elapsed.text}
        </span>
      )}
    </span>
  )
}
