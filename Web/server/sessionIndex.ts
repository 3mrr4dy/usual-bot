import { type IndexedSession, maxIndexedPerProfile, maxIndexedPerRequest, type SessionIndexRequest } from '../shared/sessionIndex.js'
import { GatewayError, signInRequired } from './gateway.js'
import type { SavedGateway, StateStore, Tokens } from './state.js'

/**
 * The earlier Bot Chats each profile had, kept in the state file beside the gateway they're on. It
 * belongs to the account signed in: signing out or removing the gateway deletes it, a sign-in that
 * only ran out keeps it for the same account, and another account never sees it.
 */

/** Hermes's `PROFILE_ID_RE`. */
const PROFILE = /^[a-z0-9][a-z0-9_-]{0,63}$/
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const MAX_PROFILES = 50
/** How far ahead a browser's clock may run: a date further off would stay the newest forever. */
const CLOCK_SKEW_MS = 24 * 60 * 60_000
/** Room for a full request, with some to spare. */
export const maxIndexBodyBytes = 64 * 1024

export const badIndex = (status = 400) =>
  new GatewayError(status, 'bad_session_index', 'That list of earlier chats isn’t in a form this server keeps. Reload the page and try again.')

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Date.now() + CLOCK_SKEW_MS

export function parseProfile(value: unknown): string {
  if (typeof value !== 'string' || !PROFILE.test(value)) throw badIndex()
  return value
}

/** The request, holding only the fields that are kept. One bad entry refuses it all. */
export function parseIndexRequest(body: unknown): SessionIndexRequest {
  const { profile, sessions } = (body ?? {}) as Record<string, unknown>
  if (!Array.isArray(sessions) || sessions.length > maxIndexedPerRequest) throw badIndex()
  return {
    profile: parseProfile(profile),
    sessions: sessions.map((item: unknown) => {
      const { id, endedAt, startedAt } = (item ?? {}) as Record<string, unknown>
      if (typeof id !== 'string' || !SESSION_ID.test(id) || !isTime(endedAt)) throw badIndex()
      if (startedAt !== null && !isTime(startedAt)) throw badIndex()
      return { id, endedAt, startedAt }
    })
  }
}

const ownerOf = (tokens: Tokens) => JSON.stringify([tokens.provider, tokens.userId])

/** The signed-in account's profiles; another account's are left out. */
function profilesOf(gateway: SavedGateway | undefined) {
  if (!gateway) throw new GatewayError(404, 'unknown_gateway', 'That gateway isn’t on this server any more.')
  if (!gateway.tokens) throw signInRequired()
  const owner = ownerOf(gateway.tokens)
  const profiles = new Map(gateway.sessionIndex?.owner === owner ? Object.entries(gateway.sessionIndex.profiles) : [])
  return { owner, profiles }
}

export async function readSessionIndex(store: StateStore, id: string, profile: string): Promise<IndexedSession[]> {
  const gateway = (await store.read()).gateways.find((item) => item.id === id)
  return profilesOf(gateway).profiles.get(profile) ?? []
}

export function mergeSessionIndex(store: StateStore, id: string, { profile, sessions }: SessionIndexRequest): Promise<IndexedSession[]> {
  return store.update((state) => {
    const gateway = state.gateways.find((item) => item.id === id)
    const { owner, profiles } = profilesOf(gateway)
    const known = new Map((profiles.get(profile) ?? []).map((item) => [item.id, item]))
    for (const item of sessions) known.set(item.id, { ...item, startedAt: item.startedAt ?? known.get(item.id)?.startedAt ?? null })
    const merged = [...known.values()].sort((a, b) => b.endedAt - a.endedAt || (a.id < b.id ? -1 : 1)).slice(0, maxIndexedPerProfile)
    if (merged.length === 0) return merged
    if (!profiles.has(profile) && profiles.size >= MAX_PROFILES) {
      // Make room: the profile whose last chat ended longest ago goes.
      const [stalest] = [...profiles].sort(([, a], [, b]) => (a[0]?.endedAt ?? 0) - (b[0]?.endedAt ?? 0))
      if (stalest) profiles.delete(stalest[0])
    }
    profiles.set(profile, merged)
    gateway!.sessionIndex = { owner, profiles: Object.fromEntries(profiles) }
    return merged
  })
}
