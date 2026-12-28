/**
 * `/api/gateways/:id/session-index`: which earlier Bot Chats a profile had, shared by every browser.
 * IDs and times only: never a title, a preview or any of the chat itself.
 */
export interface IndexedSession {
  id: string
  /** Milliseconds since 1970. */
  endedAt: number
  /** Milliseconds since 1970, or null when it isn't known. */
  startedAt: number | null
}

/** What GET (`?profile=…`) and POST both answer, newest first. */
export interface SessionIndexResponse {
  sessions: IndexedSession[]
}

/** POST: merged by ID into what's kept. */
export interface SessionIndexRequest {
  profile: string
  sessions: IndexedSession[]
}

/** The most one POST may carry. */
export const maxIndexedPerRequest = 100
/** The most kept for a profile; the oldest go first. */
export const maxIndexedPerProfile = 500
