/**
 * Port of HermesKit/Stores/Drafts.swift.
 *
 * What you've typed and not sent, and the quotes you're replying to, for each chat and room, and
 * the messages each chat holds to send once it's back (`threadOutbox.ts`). It never goes to the
 * gateway or our server, so other browsers don't have it: it's this browser's, in localStorage, one
 * entry per gateway, and deleted when the gateway signs out.
 */
import { local } from '@/lib/storage'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { Observable } from '@/model/observable'

/**
 * A quote waiting in a message box: a message you're replying to, above your words with what you
 * said to it, or words you picked from one, among yours.
 */
export interface DraftQuote {
  author: string
  excerpt: string
  mention?: string | null
  lines: string[]
  note: string
  /** Words you picked: where they go in the draft's text. Absent for one above the box. */
  at?: number
  /** Tells apart two whose first words are the same. */
  twin?: number
}

/**
 * Quotes among a draft's words, once the words changed from `before` to `after`: each stays beside
 * the words it was beside. What changed is all between the start and the end both have.
 */
export function movedQuotes(quotes: DraftQuote[], before: string, after: string): DraftQuote[] {
  if (before === after || !quotes.some((quote) => quote.at !== undefined)) return quotes
  const most = Math.min(before.length, after.length)
  let start = 0
  while (start < most && before[start] === after[start]) start += 1
  let end = 0
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1
  return quotes.map((quote) => {
    if (quote.at === undefined) return quote
    // Words put ahead of the whole draft go ahead of its quotes too.
    const ahead = before !== '' && end === before.length
    if (quote.at <= start && !ahead) return quote
    return { ...quote, at: quote.at >= before.length - end ? quote.at + after.length - before.length : start }
  })
}

/**
 * One chat's draft, watched on its own: typing in one chat used to redraw the message box of every
 * chat kept built, since they all read one dictionary.
 */
export class DraftEntry extends Observable {
  text = ''
  quotes: DraftQuote[] = []

  constructor(private readonly owner: Drafts, private readonly id: string) {
    super()
  }

  setText(text: string) {
    if (text === this.text) return
    this.quotes = movedQuotes(this.quotes, this.text, text)
    this.text = text
    this.changed()
    this.owner.saveSoon(this.id)
  }

  setQuotes(quotes: DraftQuote[]) {
    if (JSON.stringify(quotes) === JSON.stringify(this.quotes)) return
    this.quotes = quotes
    this.changed()
    this.owner.saveSoon(this.id)
  }

  /** Puts these in place without saving: loading, or clearing. */
  replace(text: string, quotes: DraftQuote[]) {
    if (text === this.text && JSON.stringify(quotes) === JSON.stringify(this.quotes)) return
    this.text = text
    this.quotes = quotes
    this.changed()
  }

  get isEmpty() {
    return this.text === '' && this.quotes.length === 0
  }
}

interface Stored {
  texts: Record<string, string>
  quotes: Record<string, DraftQuote[]>
  /** Absent in entries from before the outbox. */
  outbox?: Record<string, QueuedMessage[]>
}

/** A message kept to send, as it was saved: anything else in the entry is left out. */
function keptMessage(value: unknown): value is QueuedMessage {
  if (typeof value !== 'object' || value === null) return false
  const item = value as Partial<QueuedMessage>
  return typeof item.id === 'string' && typeof item.text === 'string' && (item.outbox === 'waiting' || item.outbox === 'sending' || item.outbox === 'failed' || item.outbox === 'confirming' || item.outbox === 'unconfirmed')
}

/** Typing writes at most twice a second, so a tab closed mid-word loses half a second at most. */
const saveDelayMs = 500

export function draftsKey(gatewayId: string) {
  return `drafts.${gatewayId}`
}

export class Drafts {
  /** Made on first read, so a message box watches its entry before anything is typed in it. */
  private entries = new Map<string, DraftEntry>()
  private outboxes = new Map<string, QueuedMessage[]>()
  private pendingDrafts = new Set<string>()
  private pendingOutboxes = new Set<string>()
  private pendingSave: ReturnType<typeof setTimeout> | null = null

  /** `gatewayId` `null` keeps drafts only while the page is open, as the demo does. */
  constructor(private readonly gatewayId: string | null) {
    if (!gatewayId) return
    const stored = local.getJSON<Partial<Stored> | null>(draftsKey(gatewayId), null)
    for (const [id, text] of Object.entries(stored?.texts ?? {})) if (typeof text === 'string') this.entry(id).replace(text, [])
    for (const [id, quotes] of Object.entries(stored?.quotes ?? {})) if (Array.isArray(quotes)) this.entry(id).replace(this.entry(id).text, quotes)
    for (const [id, waiting] of Object.entries(stored?.outbox ?? {})) {
      const kept = Array.isArray(waiting) ? waiting.filter(keptMessage).map((item) => ({ ...item, isHeld: false })) : []
      if (kept.length > 0) this.outboxes.set(id, kept)
    }
  }

  /** What a chat holds to send once it's back, in order. */
  outbox(id: string): QueuedMessage[] {
    return this.outboxes.get(id) ?? []
  }

  /** Written as soon as it changes, as a message waiting to send is worth more than a word typed. */
  setOutbox(id: string, outbox: QueuedMessage[]) {
    if (JSON.stringify(outbox) === JSON.stringify(this.outbox(id))) return
    if (outbox.length === 0) this.outboxes.delete(id)
    else this.outboxes.set(id, outbox)
    this.pendingOutboxes.add(id)
    if (this.pendingSave !== null) clearTimeout(this.pendingSave)
    this.pendingSave = null
    this.write()
  }

  /** The draft of a chat or room, by contact ID. */
  entry(id: string): DraftEntry {
    let entry = this.entries.get(id)
    if (!entry) this.entries.set(id, (entry = new DraftEntry(this, id)))
    return entry
  }

  /** The text in `id`'s message box; empty when there is none. */
  text(id: string): string {
    return this.entries.get(id)?.text ?? ''
  }

  setText(id: string, text: string) {
    this.entry(id).setText(text)
  }

  quotes(id: string): DraftQuote[] {
    return this.entries.get(id)?.quotes ?? []
  }

  setQuotes(id: string, quotes: DraftQuote[]) {
    this.entry(id).setQuotes(quotes)
  }

  /** Writes a change that's still waiting, before the page goes away. */
  save() {
    if (this.pendingSave === null) return
    clearTimeout(this.pendingSave)
    this.pendingSave = null
    this.write()
  }

  /** The workspace can offer a local draft even when its session no longer appears in a listing. */
  pendingIds() {
    return [...new Set([...this.entries.keys(), ...this.outboxes.keys()])].filter(id =>
      !!this.text(id).trim() || this.quotes(id).length > 0 || this.outbox(id).length > 0)
  }

  private write() {
    if (!this.gatewayId) {
      this.pendingDrafts.clear()
      this.pendingOutboxes.clear()
      return
    }
    // A second tab may have edited another chat. Merge only changed keys and
    // never let an unrelated keystroke resurrect a sent message.
    const latest = local.getJSON<Partial<Stored> | null>(draftsKey(this.gatewayId), null)
    const kept: Stored = { texts: { ...latest?.texts }, quotes: { ...latest?.quotes } }
    const outboxes = { ...latest?.outbox }
    for (const id of this.pendingDrafts) {
      const entry = this.entries.get(id)
      if (entry?.text.trim()) kept.texts[id] = entry.text
      else delete kept.texts[id]
      if (entry?.quotes.length) kept.quotes[id] = entry.quotes
      else delete kept.quotes[id]
    }
    for (const id of this.pendingOutboxes) {
      const waiting = this.outboxes.get(id)
      if (waiting?.length) outboxes[id] = waiting
      else delete outboxes[id]
    }
    if (Object.keys(outboxes).length) kept.outbox = outboxes
    this.pendingDrafts.clear()
    this.pendingOutboxes.clear()
    const empty = !Object.keys(kept.texts).length && !Object.keys(kept.quotes).length && kept.outbox === undefined
    local.setJSON(draftsKey(this.gatewayId), empty ? undefined : kept)
  }

  /** Forgets everything on signing out. */
  clear() {
    if (this.pendingSave !== null) clearTimeout(this.pendingSave)
    this.pendingSave = null
    if (this.gatewayId) local.set(draftsKey(this.gatewayId), null)
    for (const entry of this.entries.values()) entry.replace('', [])
    this.outboxes.clear()
    this.pendingDrafts.clear()
    this.pendingOutboxes.clear()
  }

  /** A Bot renamed on the gateway keeps its draft, and what it held to send. */
  move(old: string, next: string) {
    const waiting = this.outboxes.get(old)
    if (waiting) {
      this.outboxes.delete(old)
      this.outboxes.set(next, [...this.outbox(next), ...waiting])
      this.pendingOutboxes.add(old)
      this.pendingOutboxes.add(next)
      this.saveSoon()
    }
    const from = this.entries.get(old)
    if (!from || from.isEmpty) return
    const to = this.entry(next)
    to.replace(to.text === '' ? from.text : to.text, to.quotes.length ? to.quotes : from.quotes)
    from.replace('', [])
    this.pendingDrafts.add(old)
    this.saveSoon(next)
  }

  /** Drops the draft of a Bot or room that's gone, and what it held to send. */
  forget(id: string) {
    if (this.outboxes.delete(id)) {
      this.pendingOutboxes.add(id)
      this.saveSoon()
    }
    const entry = this.entries.get(id)
    if (!entry || entry.isEmpty) return
    entry.replace('', [])
    this.saveSoon(id)
  }

  /** @internal Entries call this as you type. */
  saveSoon(id?: string) {
    if (id !== undefined) this.pendingDrafts.add(id)
    if (this.pendingSave !== null) return
    this.pendingSave = setTimeout(() => {
      this.pendingSave = null
      this.write()
    }, saveDelayMs)
  }
}
