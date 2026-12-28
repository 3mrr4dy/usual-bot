/**
 * A Bot's sessions, across devices: the chat it has now, and the ones it was started over from, here
 * (`ChatKeeps`) or in another browser (`sessionIndex`). Only chats seen being retired: Hermes leaves
 * no mark on a retired Bot Chat, so its archive can't tell one from any other untitled chat, and
 * isn't asked. Each earlier entry's `id` reads back with `readEarlierChat`.
 */
import type { IndexedSession } from '@shared/sessionIndex'
import { ApiFailure } from '@/api'
import { botChatTitle } from '@/model/chat/botChat'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { EarlierChat } from '@/model/chat/earlierChat'
import { readSessionIndex, saveToSessionIndex } from '@/model/chat/sessionIndex'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export type SessionEntry = EarlierChat & {
  /** Only the current chat has one: `earlierChatTitle` names the others. */
  title?: string
  /** The chat the Bot has now: open it as the chat, not with `readEarlierChat`. */
  current: boolean
  /** `gateway` when the shared index has it, `local` when only this browser knows it. */
  source: 'gateway' | 'local'
}

/**
 * Why other browsers' chats may be missing from the list: our server can't be reached, is too old to
 * keep the index, or refused.
 */
export type SessionListProblem = 'offline' | 'unsupported' | 'unavailable'

export interface SessionList {
  sessions: SessionEntry[]
  problem: SessionListProblem | null
}

/** The most entries listed, the current chat included. */
export const sessionListLimit = 500

/** `readSessionList` without the reason other browsers' chats may be missing. Never rejects over the index. */
export async function listSessions(gateway: GatewayModel, contact: Contact): Promise<SessionEntry[]> {
  return (await readSessionList(gateway, contact)).sessions
}

/** The current chat first, then the earlier ones, newest first. Without the index, what this browser knows. */
export async function readSessionList(gateway: GatewayModel, contact: Contact): Promise<SessionList> {
  if (contact.kind !== 'agent') return { sessions: [], problem: null }
  const { indexed, problem } = await syncIndex(gateway, contact)
  // Read after the wait: a chat can start over meanwhile.
  const kept = chatKeeps(gateway).earlier(contact.id)
  const earlier = new Map<string, SessionEntry>()
  for (const chat of indexed) earlier.set(chat.id, { ...chat, preview: null, current: false, source: 'gateway' })
  for (const chat of kept) {
    const shared = earlier.get(chat.id)
    earlier.set(chat.id, { ...chat, startedAt: chat.startedAt ?? shared?.startedAt ?? null, current: false, source: shared ? 'gateway' : 'local' })
  }
  const current = currentChat(gateway, contact, earlier)
  if (current) earlier.delete(current.id)
  const sorted = [...earlier.values()].sort((a, b) => b.endedAt - a.endedAt)
  return { sessions: (current ? [current, ...sorted] : sorted).slice(0, sessionListLimit), problem }
}

/** Shares what this browser knows and returns the index. */
async function syncIndex(gateway: GatewayModel, contact: Contact): Promise<{ indexed: IndexedSession[]; problem: SessionListProblem | null }> {
  if (gateway.isDemo) return { indexed: [], problem: null }
  const profile = profileOf(contact)
  const known = confirmedEarlier(gateway, contact)
  try {
    if (known.length === 0) return { indexed: await readSessionIndex(gateway.id, profile), problem: null }
    const saved = await saveToSessionIndex(gateway.id, profile, known).catch((error: unknown) => {
      // A save that's refused doesn't stop the index being read.
      if (problemOf(error) !== 'unavailable') throw error
      return readSessionIndex(gateway.id, profile)
    })
    return { indexed: saved, problem: null }
  } catch (error) {
    return { indexed: [], problem: problemOf(error) }
  }
}

function problemOf(error: unknown): SessionListProblem {
  if (!(error instanceof ApiFailure)) return 'unavailable'
  if (error.code === 'offline') return 'offline'
  // A server without the route; one that doesn't know the gateway says so by name.
  return error.status === 405 || (error.status === 404 && error.code !== 'unknown_gateway') ? 'unsupported' : 'unavailable'
}

/**
 * The earlier chats kept here that are certainly over. The index can't take one back, so a chat still
 * in use is never shared; nor is the newest one until the Bot's next chat opens, since a Hermes that
 * can't start over opens the same chat again (`watchNewChat`).
 */
function confirmedEarlier(gateway: GatewayModel, contact: Contact): EarlierChat[] {
  const live = gateway.contact(contact.id) ?? contact
  const thread = gateway.threads.get(contact.id)
  const kept = chatKeeps(gateway).earlier(contact.id).filter((chat) => chat.id !== thread?.storedSessionId && chat.id !== live.chatId)
  if (thread?.storedSessionId || live.chatId !== undefined) return kept
  const newest = Math.max(...kept.map((chat) => chat.endedAt))
  return kept.filter((chat) => chat.endedAt < newest)
}

/** The Bot's chat now. The roster can still name one that was just retired, so its ID counts only when it isn't an earlier chat. */
function currentChat(gateway: GatewayModel, contact: Contact, earlier: ReadonlyMap<string, SessionEntry>): SessionEntry | null {
  const live = gateway.contact(contact.id) ?? contact
  const thread = gateway.threads.get(contact.id)
  const rosterId = live.chatId !== undefined && !earlier.has(live.chatId) ? live.chatId : null
  // The demo's chats have no session, so a made-up ID stands for one.
  const id = thread?.storedSessionId ?? rosterId ?? (gateway.isDemo ? `demo-current-${contact.id}` : null)
  if (id === null) return null
  const line = thread?.sidebar.line
  return {
    id,
    title: botChatTitle,
    endedAt: line?.date ?? live.lastActive ?? Date.now(),
    startedAt: null,
    preview: line?.text ?? (gateway.isDemo && thread && earlier.size ? null : live.preview ?? null),
    current: true,
    source: 'local'
  }
}
