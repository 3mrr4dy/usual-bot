/**
 * Duplicate session: Hermes copies a stored session, tool results and all, into a new one of its own
 * on the same profile (`session.branch_stored`, translated to `session.mutate` by the web channel). Nothing is sent, and the original isn't touched.
 * Not Branch from Here, which starts an empty session with some of the words in its message box.
 *
 * An answer can be lost after the copy was made, so each try for the same history carries the same
 * idempotency key, across reloads too, until Hermes gives a clear answer.
 */
import { GatewayRPCError } from '@/gateway/channel'
import { describeError } from '@/gateway/errors'
import { field, int, isObject, rows, str, uuid } from '@/gateway/json'
import { local } from '@/lib/storage'
import { workspaceOf, type WorkspaceRow } from '@/model/chat/workspace'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'

const keysKey = (gateway: string) => 'sessionCopies.' + gateway
GatewayStore.onWipe((gateway) => local.set(keysKey(gateway), null))

/** `messages`: how long the history was, as a longer one is another copy. */
type Tries = Record<string, { key: string; messages: number | null }>
/** A long history takes a while to copy. */
const copyWaitMs = 90_000

export type CopyResult = { id: string } | { problem: string }

/** Why a session can't be duplicated right now, `''` when it can, or `null` when there's nothing to duplicate. */
export function copyBlock(gateway: GatewayModel, row: WorkspaceRow): string | null {
  const workspace = workspaceOf(gateway)
  if (gateway.isDemo || !row.storedId || !row.stored || row.messages === 0 || !workspace.isListed(row.id)) return null
  if (!gateway.onlineLink) return 'Reconnect first'
  if (workspace.copiesMissingOn === gateway.connection) return 'Needs a newer Hermes'
  return row.running ? 'Available when it’s done working' : ''
}

const copying = new WeakMap<GatewayModel, Map<string, Promise<CopyResult>>>()

/** One copy per session at a time: a second press gets the first one's answer. */
export function copySession(gateway: GatewayModel, id: string): Promise<CopyResult> {
  const current = copying.get(gateway) ?? new Map<string, Promise<CopyResult>>()
  copying.set(gateway, current)
  let copy = current.get(id)
  if (!copy) {
    copy = makeCopy(gateway, id).finally(() => current.delete(id))
    current.set(id, copy)
  }
  return copy
}

async function makeCopy(gateway: GatewayModel, id: string): Promise<CopyResult> {
  const workspace = workspaceOf(gateway)
  const row = workspace.rows.find((item) => item.id === id)
  const block = row ? copyBlock(gateway, row) : null
  const link = gateway.onlineLink
  if (!row?.storedId || block === null || !link) return { problem: link ? 'This session has no saved messages to duplicate.' : 'Reconnect, then try again.' }
  if (block) return { problem: `Can’t duplicate this session yet. ${block}.` }
  const { profile, storedId } = row
  const connection = gateway.connection
  const moved = () => gateway.onlineLink !== link || gateway.connection !== connection
  try {
    // The list can be behind: another app may have started work in it.
    const live = rows(field(await link.request('session.list', { profile, scope: 'live', picker: true, include_hidden: false, limit: 200 }), 'sessions'))
    if (live.some((item) => (str(field(item, 'resolved_id')) || str(field(item, 'id'))) === storedId && field(item, 'running') === true)) {
      return { problem: 'This session is working. Duplicate it when it’s done.' }
    }
  } catch (error) {
    return { problem: `Nothing was duplicated. ${describeError(error)}` }
  }
  if (moved()) return { problem: 'The connection changed. Nothing was duplicated. Try again.' }

  const key = keyFor(gateway.id, id, row.messages ?? null)
  let result: unknown
  try {
    // `tui`, as sessions started here are, so every list of regular sessions has it.
    result = await link.request('session.branch_stored', { profile, parent_session_id: storedId, source: 'tui', idempotency_key: key }, copyWaitMs)
  } catch (error) {
    if (error instanceof GatewayRPCError && (error.code === -32601 || error.reason !== undefined)) {
      forget(gateway.id, id)
      if (error.code !== -32601) return { problem: error.message }
      workspace.copiesAreMissing(connection)
      return { problem: 'This gateway’s Hermes can’t duplicate sessions. Update Hermes, then try again. Nothing was duplicated.' }
    }
    return { problem: `Couldn’t confirm the copy. ${describeError(error)} Trying again won’t make a second one.` }
  }
  // Signed out or on another connection: the same key finds this copy again.
  if (moved()) return { problem: 'The connection changed before the copy could open. Trying again won’t make a second one.' }
  forget(gateway.id, id)
  const copy = str(field(result, 'stored_session_id'))
  const count = int(field(result, 'message_count'))
  // Never shown as a duplicate unless it has the history.
  if (!copy || copy === storedId || !count) return { problem: 'Hermes didn’t return a copy with this session’s history, so it wasn’t opened. The original is unchanged.' }
  const added = workspace.addCopy(row, copy, count, copyTitle(row.title, workspace.rows.map((item) => item.title)))
  return added ? { id: added } : { problem: 'Hermes didn’t return a separate session. The original is unchanged.' }
}

function tries(gateway: string): Tries {
  const saved = local.getJSON<unknown>(keysKey(gateway), null)
  return isObject(saved) ? (saved as Tries) : {}
}

function keyFor(gateway: string, id: string, messages: number | null): string {
  const saved = tries(gateway)
  const last = saved[id]
  if (typeof last?.key === 'string' && last.messages === messages) return last.key
  const key = 'usual-bot-copy-' + uuid().toLowerCase()
  local.setJSON(keysKey(gateway), { ...saved, [id]: { key, messages } })
  return key
}

function forget(gateway: string, id: string) {
  const saved = tries(gateway)
  delete saved[id]
  local.setJSON(keysKey(gateway), Object.keys(saved).length ? saved : undefined)
}

/** `Trip (copy)`, then `Trip (copy 2)`. */
export function copyTitle(title: string, taken: readonly string[]): string {
  const base = title.replace(/ \(copy(?: \d+)?\)$/, '').slice(0, 80).trim()
  for (let number = 1; ; number++) {
    const name = `${base} (copy${number > 1 ? ` ${number}` : ''})`
    if (!taken.includes(name)) return name
  }
}
