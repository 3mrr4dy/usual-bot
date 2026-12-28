/**
 * The index our server keeps of each Bot's retired Bot Chats, by profile, so a chat started over in
 * one browser is listed in every other. It holds IDs and dates only, never a title or a message, and
 * only chats a browser saw retired: Hermes itself leaves no mark on one.
 */
import { type IndexedSession, maxIndexedPerRequest, type SessionIndexRequest } from '@shared/sessionIndex'
import { ApiFailure } from '@/api'
import { field, num, rows, str } from '@/gateway/json'

/** What the server takes as an ID (`server/sessionIndex.ts`). One entry it can't take refuses the whole save. */
const sessionId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
/** The list waits for the index, so a server that hangs mustn't hold it. */
const timeoutMs = 8000

/** A profile's retired chats. Throws `ApiFailure`: `offline` when our server can't be reached. */
export async function readSessionIndex(gatewayId: string, profile: string): Promise<IndexedSession[]> {
  return send(`${indexPath(gatewayId)}?profile=${encodeURIComponent(profile)}`)
}

/** Adds the newest `maxIndexedPerRequest` of `sessions` and returns the whole index. Throws as `readSessionIndex`. */
export async function saveToSessionIndex(gatewayId: string, profile: string, sessions: readonly IndexedSession[]): Promise<IndexedSession[]> {
  const newest = sessions
    .filter((chat) => sessionId.test(chat.id) && isTime(chat.endedAt))
    .sort((a, b) => b.endedAt - a.endedAt)
    .slice(0, maxIndexedPerRequest)
  // Field by field: an earlier chat's preview stays in this browser.
  const body: SessionIndexRequest = {
    profile,
    sessions: newest.map(({ id, endedAt, startedAt }) => ({ id, endedAt, startedAt: isTime(startedAt) ? startedAt : null }))
  }
  return send(indexPath(gatewayId), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

function isTime(value: unknown): value is number {
  return (num(value) ?? -1) >= 0
}

function indexPath(gatewayId: string): string {
  return `/api/gateways/${encodeURIComponent(gatewayId)}/session-index`
}

async function send(path: string, init: RequestInit = {}): Promise<IndexedSession[]> {
  let response: Response
  try {
    response = await fetch(path, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    throw new ApiFailure(0, 'offline', 'Can’t reach the Usual Bot server. Check your connection.')
  }
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ApiFailure(response.status, str(field(body, 'error')) ?? 'failed', str(field(body, 'message')) ?? `The server answered ${response.status}.`)
  }
  const list = field(body, 'sessions')
  if (!Array.isArray(list)) throw new ApiFailure(response.status, 'invalid_response', 'The server’s answer couldn’t be read.')
  return rows(list).flatMap((row): IndexedSession[] => {
    const id = str(field(row, 'id'))
    const endedAt = num(field(row, 'endedAt'))
    return id && endedAt !== undefined ? [{ id, endedAt, startedAt: num(field(row, 'startedAt')) ?? null }] : []
  })
}
