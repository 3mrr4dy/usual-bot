/**
 * What one Bot remembers: its profile's own notes (`MEMORY.md`) and what it keeps about you
 * (`USER.md`), through Hermes's journey routes (`/api/learning/…`), which take the profile and
 * write under the memory tool's own lock. The socket's `learning.*` calls take no profile, so
 * they'd act on the gateway's main one; they aren't used.
 *
 * An entry has no lasting name: Hermes finds it by a digest of its text, or on an older Hermes by its
 * place in the list. So a change reads the entry again first, and goes ahead only if it still says
 * what you saw.
 */
import { field, isObject, nonBlank, rows, str } from '@/gateway/json'
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import { Observable } from '@/model/observable'
import { gatewayReason, type HTTPSource, isStatus, profilePath, requireHTTP } from '@/model/profile/http'

/** `notes`: what it wrote down for itself. `you`: what it keeps about you. */
export type MemorySource = 'notes' | 'you'

export interface Memory {
  id: string
  source: MemorySource
  /** The entry's text; only its start when `isCut`. */
  text: string
  /** Hermes lists the first 1,200 characters. `read` gets the rest. */
  isCut: boolean
}

/** One step of a change the Bot wants to make. */
export interface PendingChange {
  before: string | null
  after: string | null
}

/** A change to its memory that waits for you, when Hermes is set to ask (`memory.write_approval`). */
export interface PendingMemory {
  id: string
  source: MemorySource
  summary: string
  changes: PendingChange[]
  /** What it changes isn't there any more, so Hermes won't save it. */
  isStale: boolean
}

export type MemoryPhase = 'loading' | 'ready' | 'failed' | 'unsupported'

const listedLength = 1200
const sourceOf = (value: unknown): MemorySource => (value === 'profile' || value === 'user' ? 'you' : 'notes')

/** `GET /api/learning/graph`: the memory cards, each with the ID its node carries. */
export function parseMemories(value: unknown): Memory[] {
  const ids = rows(field(value, 'nodes')).filter((node) => field(node, 'kind') === 'memory').map((node) => str(field(node, 'id')))
  const cards = rows(field(value, 'memory'))
  // The two lists come in the same order. If they ever don't match, nothing says which is which.
  if (ids.length !== cards.length) throw new Error('The gateway sent a list Usual Bot doesn’t understand.')
  return cards.flatMap((card, index) => {
    const id = nonBlank(ids[index])
    const text = str(field(card, 'body'))
    return id && text ? [{ id, source: sourceOf(field(card, 'source')), text, isCut: text.length >= listedLength }] : []
  })
}

/** `GET /api/memory/pending`. */
export function parsePending(value: unknown): PendingMemory[] {
  return rows(field(value, 'items')).flatMap((row) => {
    const id = nonBlank(str(field(row, 'id')))
    if (!id) return []
    const changes = rows(field(row, 'operations')).map((change) => ({ before: str(field(change, 'before')) || null, after: str(field(change, 'after')) || null }))
    return [{ id, source: sourceOf(field(row, 'target')), summary: str(field(row, 'summary')) ?? '', changes, isStale: field(row, 'stale') === true }]
  })
}

export function matchesMemory(memory: Memory, query: string): boolean {
  const text = foldForSearch(memory.text)
  return searchWords(query).every((word) => text.includes(word))
}

/** Why `text` can't be saved as one entry, if it can't. Hermes parts entries with a line that is only `§`. */
export function memoryProblem(text: string): string | null {
  if (!text.trim()) return 'Write something, or delete it instead.'
  if (text.split('\n').some((line) => line.trim() === '§')) return 'A line with only § would split this into two. Take it out first.'
  return null
}

export const changedElsewhere = 'This changed on Hermes since you opened it, so nothing was saved. Close it to see what’s there now.'

export class MemoryList extends Observable {
  entries: Memory[] = []
  pending: PendingMemory[] = []
  phase: MemoryPhase = 'loading'
  /**
   * Whether `pending` is all there is. `elsewhere`: Hermes 1.0.6 has no route for it, only `/memory pending`
   * in the Bot's chat, so none here doesn't mean none. Hermes holds some deletions even when it isn't set to ask.
   */
  pendingState: 'loading' | 'known' | 'elsewhere' | 'failed' = 'loading'
  failure: string | null = null
  /** A memory service the Bot uses beside its own (`memory.provider`), whose contents Hermes doesn't list. */
  service: string | null = null
  /** What went wrong with an answer to a waiting change. */
  problem: string | null = null
  /** Waiting changes being answered, by ID. */
  answering = new Set<string>()
  isDemo = false
  /** Goes up with each read and change: only the latest read shows. */
  private revision = 0

  constructor(
    readonly profile: string,
    private readonly http: HTTPSource
  ) {
    super()
  }

  /** Reads it all again. Keeps what it showed if that fails. */
  async refresh(): Promise<void> {
    const http = this.http()
    if (this.isDemo || !http) return
    const revision = ++this.revision
    const extra = (route: string) => http<unknown>(profilePath(route, this.profile)).catch(() => undefined)
    const [graph, waiting, status] = await Promise.all([
      http<unknown>(profilePath('/api/learning/graph', this.profile)).then((value) => ({ entries: parseMemories(value) })).catch((error: unknown) => ({ error })),
      http<unknown>(profilePath('/api/memory/pending', this.profile)).then((value) => ({ value })).catch((error: unknown) => ({ error })),
      extra('/api/memory')
    ])
    if (revision !== this.revision) return
    if ('entries' in graph) {
      this.entries = graph.entries
      this.phase = 'ready'
      this.failure = null
    } else if (isStatus(graph.error, 404, 405) && !gatewayReason(graph.error).toLowerCase().includes('profile')) {
      this.phase = 'unsupported'
    } else {
      this.failure = gatewayReason(graph.error)
      if (this.phase !== 'ready') this.phase = 'failed'
    }
    if ('value' in waiting && Array.isArray(field(waiting.value, 'items'))) {
      this.pending = parsePending(waiting.value)
      this.pendingState = 'known'
    } else if ('error' in waiting && isStatus(waiting.error, 404, 405)) {
      this.pending = []
      this.pendingState = 'elsewhere'
    } else {
      this.pendingState = 'failed'
    }
    if (isObject(status)) this.service = nonBlank(str(status.active)) ?? null
    this.changed()
  }

  /** The whole entry, as Hermes has it now. */
  async read(entry: Memory): Promise<string> {
    if (this.isDemo) return entry.text
    const value = await requireHTTP(this.http)<unknown>(profilePath('/api/learning/node', this.profile, `&id=${encodeURIComponent(entry.id)}`))
    const text = str(field(value, 'content'))
    if (field(value, 'kind') !== 'memory' || !text) throw new Error('The gateway sent something other than this entry.')
    // An older Hermes finds it by its place: what's there now may be another entry.
    if (!text.trim().startsWith(entry.text.trim())) throw new Error(changedElsewhere)
    return text
  }

  /** Replaces `entry`, which said `seen`, with `text`; `null` deletes it. Throws with the reason in words. */
  async write(entry: Memory, seen: string, text: string | null): Promise<void> {
    const problem = text === null ? null : memoryProblem(text)
    if (problem) throw new Error(problem)
    if (this.isDemo) {
      this.entries = text === null ? this.entries.filter((item) => item !== entry) : this.entries.map((item) => (item === entry ? { ...item, text: text.trim() } : item))
      this.changed()
      return
    }
    const http = requireHTTP(this.http)
    try {
      if ((await this.read(entry)).trim() !== seen.trim()) throw new Error(changedElsewhere)
      await http(profilePath('/api/learning/node', this.profile), {
        method: text === null ? 'DELETE' : 'PUT',
        body: { id: entry.id, profile: this.profile, ...(text === null ? {} : { content: text.trim() }) }
      })
    } catch (error) {
      const reason = gatewayReason(error)
      throw new Error(/stale|out of range|not found/i.test(reason) ? changedElsewhere : reason, { cause: error })
    } finally {
      // IDs carry the text or the place, so every one may be another now.
      await this.refresh()
    }
  }

  /** Lets the Bot make a waiting change, or drops it. */
  async answer(change: PendingMemory, allow: boolean): Promise<void> {
    if (this.answering.has(change.id)) return
    this.problem = null
    if (this.isDemo) {
      const added = allow ? change.changes.flatMap(({ before, after }, index) => (before === null && after ? [{ id: `${change.id}-${index}`, source: change.source, text: after, isCut: false }] : [])) : []
      this.entries = [...this.entries, ...added]
      this.pending = this.pending.filter((item) => item !== change)
      this.changed()
      return
    }
    this.answering.add(change.id)
    this.changed()
    try {
      const result = await requireHTTP(this.http)<unknown>(profilePath(`/api/memory/pending/${encodeURIComponent(change.id)}/${allow ? 'approve' : 'discard'}`, this.profile), { method: 'POST', body: {} })
      if (field(result, 'ok') === false) this.problem = nonBlank(str(field(rows(field(result, 'failed'))[0], 'error'))) ?? 'Hermes didn’t save that.'
    } catch (error) {
      this.problem = gatewayReason(error)
    } finally {
      this.answering.delete(change.id)
      await this.refresh()
      this.changed()
    }
  }

  showDemo(entries: Memory[], pending: PendingMemory[] = []) {
    this.isDemo = true
    this.entries = entries
    this.pending = pending
    this.pendingState = 'known'
    this.phase = 'ready'
    this.changed()
  }
}
