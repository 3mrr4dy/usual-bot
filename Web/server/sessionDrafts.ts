import { randomUUID } from 'node:crypto'
import { draftBytes, type DraftChange, draftChangeOf, draftDays, type DraftKey, type DraftSyncResponse, maxDraftBatch, maxDrafts, maxDraftsBytes } from '../shared/sessionDrafts.js'
import { GatewayError, signInRequired } from './gateway.js'
import type { SavedGateway, State, StateStore } from './state.js'

export interface SavedDraft extends DraftKey {
  /** Empty for one that was sent or cleared, so other browsers learn it's gone. */
  text: string
  revision: number
  updatedAt: number
}

export interface SavedDrafts {
  userId: string
  provider: string
  /** Named anew each time sharing starts: a browser from before a deletion can't write again. */
  epoch: string
  revision: number
  drafts: SavedDraft[]
}

/** Room for a batch of the longest drafts, however JSON escapes them. */
export const maxDraftBodyBytes = 2 * 1024 * 1024
/** Cleared drafts remembered at most. */
const maxCleared = 500

const invalid = () => new GatewayError(400, 'bad_drafts', 'Check the drafts and try again.')
const keyOf = (item: DraftKey) => item.profile + '\n' + item.session

function accountOf(body: unknown) {
  const { userId, provider } = (body ?? {}) as Record<string, unknown>
  if (typeof userId !== 'string' || !userId || typeof provider !== 'string' || !provider) throw invalid()
  return { userId, provider }
}

/** The signed-in gateway, only for the account the browser is showing. */
function gatewayFor(state: State, id: string, account: { userId: string; provider: string }): SavedGateway {
  const gateway = state.gateways.find((item) => item.id === id)
  if (!gateway) throw new GatewayError(404, 'unknown_gateway', 'That gateway is no longer available.')
  if (!gateway.tokens) throw signInRequired()
  if (gateway.tokens.userId !== account.userId || gateway.tokens.provider !== account.provider) {
    throw new GatewayError(409, 'account_changed', 'The account changed. Reload and try again.')
  }
  return gateway
}

/** Drops drafts past their age, and any left by another account. The state store runs it with each save. */
export function dropOldDrafts(state: State, now = Date.now()) {
  for (const gateway of state.gateways) {
    const kept = gateway.sessionDrafts
    if (!kept) continue
    if (gateway.tokens && (gateway.tokens.userId !== kept.userId || gateway.tokens.provider !== kept.provider)) delete gateway.sessionDrafts
    else if (kept.drafts.some((item) => isOld(item, now))) kept.drafts = kept.drafts.filter((item) => !isOld(item, now))
  }
}

const isOld = (item: SavedDraft, now: number) => now - item.updatedAt > draftDays * 86_400_000

export async function syncDrafts(store: StateStore, id: string, body: unknown): Promise<DraftSyncResponse> {
  const account = accountOf(body)
  const { epoch, since, changes } = body as Record<string, unknown>
  if ((epoch !== null && typeof epoch !== 'string') || typeof since !== 'number' || !Number.isSafeInteger(since) || since < 0 || !Array.isArray(changes) || changes.length > maxDraftBatch) throw invalid()
  const incoming = changes.map((item) => {
    const change = draftChangeOf(item)
    if (!change) throw invalid()
    return change
  })
  const answer = (kept: SavedDrafts): DraftSyncResponse => ({
    epoch: kept.epoch,
    drafts: kept.drafts.filter((item) => !isOld(item, Date.now())).map(({ profile, session, revision, updatedAt, text }) => ({ profile, session, revision, updatedAt, ...(revision > since ? { text } : {}) }))
  })
  // Most requests only look, and those needn't write the file.
  if (incoming.length === 0 && epoch !== null) return answer(joined(gatewayFor(await store.read(), id, account), epoch))
  return store.update((state) => {
    dropOldDrafts(state)
    const gateway = gatewayFor(state, id, account)
    const kept = epoch === null ? (gateway.sessionDrafts ?? { ...account, epoch: randomUUID(), revision: 0, drafts: [] }) : joined(gateway, epoch as string)
    // Nothing is kept until every change is in and the limits hold.
    const next = applied(kept, incoming)
    gateway.sessionDrafts = next
    return answer(next)
  })
}

function joined(gateway: SavedGateway, epoch: string): SavedDrafts {
  const kept = gateway.sessionDrafts
  if (!kept || kept.epoch !== epoch || kept.userId !== gateway.tokens?.userId || kept.provider !== gateway.tokens.provider) {
    throw new GatewayError(409, 'drafts_deleted', 'Synced drafts were deleted from the server. Turn draft sync on again to share new ones.')
  }
  return kept
}

function applied(kept: SavedDrafts, changes: DraftChange[]): SavedDrafts {
  const drafts = new Map(kept.drafts.map((item) => [keyOf(item), item]))
  let revision = kept.revision
  for (const { profile, session, text, base } of changes) {
    const key = keyOf({ profile, session })
    const saved = drafts.get(key)
    // Written over something it hasn't seen: the saved text stays, and the answer carries it.
    if ((saved?.revision ?? 0) !== base || saved?.text === text || (!saved && text === '')) continue
    drafts.set(key, { profile, session, text, revision: ++revision, updatedAt: Date.now() })
  }
  const all = [...drafts.values()]
  const written = all.filter((item) => item.text !== '')
  if (written.length > maxDrafts || written.reduce((sum, item) => sum + draftBytes(item.text), 0) > maxDraftsBytes) {
    throw new GatewayError(409, 'draft_limit', 'The server has no room for more synced drafts. Send or clear some.')
  }
  const cleared = all.filter((item) => item.text === '').sort((a, b) => b.revision - a.revision).slice(0, maxCleared)
  return { ...kept, revision, drafts: [...written, ...cleared] }
}

/** Deletes every synced draft and ends sharing in every browser. */
export async function deleteDrafts(store: StateStore, id: string, body: unknown): Promise<void> {
  const account = accountOf(body)
  await store.update((state) => {
    delete gatewayFor(state, id, account).sessionDrafts
  })
}
