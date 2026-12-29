/**
 * Unsent text of standalone Sessions, shared between one account's browsers by its own server, only
 * after each browser asks for it. Text alone: never quotes, files, messages waiting to send, or
 * anything of a Bot's chat. Every write names the revision it was made from, so an older browser
 * can't replace words it hasn't seen.
 */
export interface DraftKey {
  /** The Hermes profile the session belongs to: two profiles can have the same session ID. */
  profile: string
  session: string
}

export interface DraftChange extends DraftKey {
  /** Empty when the draft was sent or cleared. */
  text: string
  /** The server's revision this was written over; 0 when it had none. */
  base: number
}

export interface DraftRecord extends DraftKey {
  revision: number
  /** When the server took it, in ms. */
  updatedAt: number
  /** Absent when it's no newer than the request's `since`. */
  text?: string
}

export interface DraftSyncRequest {
  userId: string
  provider: string
  /** The sharing this browser joined; `null` joins the one there is, or starts it. */
  epoch: string | null
  /** The newest revision whose text this page already holds. */
  since: number
  changes: DraftChange[]
}

export interface DraftSyncResponse {
  epoch: string
  /** Every record the server has. A change it refused shows as a revision newer than its base. */
  drafts: DraftRecord[]
}

/** In UTF-8, so Arabic is measured as it's kept. */
export const maxDraftBytes = 32 * 1024
export const maxDraftBatch = 8
export const maxDrafts = 200
export const maxDraftsBytes = 1024 * 1024
/** A draft nobody touched for this long leaves the server. Each browser keeps its own text. */
export const draftDays = 30

export const draftBytes = (text: string) => new TextEncoder().encode(text).length

/** Reads one change, and nothing beside its known fields. */
export function draftChangeOf(value: unknown): DraftChange | null {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return null
  const { profile, session, text, base } = value as Record<string, unknown>
  if (!isDraftKey(profile, session)) return null
  if (typeof text !== 'string' || text.length > maxDraftBytes || draftBytes(text) > maxDraftBytes) return null
  if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) return null
  return { profile: profile as string, session: session as string, text, base }
}

export function isDraftKey(profile: unknown, session: unknown): boolean {
  return typeof profile === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(profile) && typeof session === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(session)
}
