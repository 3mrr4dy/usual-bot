/**
 * Port of the row logic in UsualUI/Thread/TranscriptView.swift (`rows`, `joins`, `cardsIndex`,
 * `shown`, `spokenTexts`), Bubbles.swift's `WorkingRow.words`, TranscriptWindow.swift and
 * WidgetSuccession.swift: what a conversation shows, in order, without the views.
 */
import type { BotExchange } from '@/model/chat/botTalk'
import { parseHelperReport } from '@/model/chat/resultReports'
import { deliveredSpeech, speechTranscripts } from '@/model/chat/spokenAudio'
import { replySources, type WebSource } from '@/model/chat/webSources'
import type { ThreadState } from '@/model/chat/threadState'
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'
import { widgetOpening } from '@/model/chat/widgetDirective'
import { doing, stepTarget } from '@/features/thread/activitySummary'
import { audioPaths, messageBlocks } from '@/features/thread/markdownBlocks'
import { fileKind } from '@/features/files/fileKind'
import type { TurnWork } from '@/features/thread/turnWork'

/** A part of the transcript: an item, an exchange with another Bot folded into one line, what's live, or the cards waiting on you. */
export type Row =
  | { kind: 'item'; index: number; id: number }
  | { kind: 'exchange'; exchange: BotExchange; id: number }
  /** A finished turn's work, in the place of the items it folds (`finishedWork`), unless it's told beside its reply. */
  | { kind: 'work'; work: TurnWork; id: number }
  | { kind: 'live'; id: -1 }
  | { kind: 'cards'; id: -2 }
  /** What you wrote while the chat couldn't reach the gateway (`OutboxBubbles`): last, as it goes last. */
  | { kind: 'outbox'; id: -3 }

/** The items a row covers, `[start, end)`; `null` for live and cards. */
function rangeOf(row: Row): [number, number] | null {
  if (row.kind === 'item') return [row.index, row.index + 1]
  if (row.kind === 'exchange') return [row.exchange.start, row.exchange.end]
  // Where its line stands: with the answer, whatever came before the items it folds.
  if (row.kind === 'work') return [row.work.at, row.work.at + 1]
  return null
}

/**
 * A line about the Bot's tools, which Settings can hide: tool calls, a turn's progress, and helpers'
 * reports. A background command ending stays (ToolActivity.swift): it can end hours after the reply
 * that started it, and the bar above the message box said it was running.
 */
export function isToolActivity(item: TranscriptItem): boolean {
  const content = item.content
  // Not answered approvals: what you decided stays in both views (`AnsweredApprovalsLine` leaves the command out of the Simple one).
  if (content.kind === 'activity' || content.kind === 'progress') return true
  if (content.kind === 'result') return parseHelperReport(content.detail) !== null
  return false
}

/**
 * The items from `start` in order with the cards at `split`, each of `exchanges` as one row. What's
 * live follows the newest message, so it sits above cards nothing has followed yet. The cards show
 * wherever they sit, after the whole of an exchange they came in. Without `showingTools`, tool
 * activity outside an exchange gets no row. Each of `works` is one row, before its answer, or none when
 * it's told beside it.
 */
export function transcriptRows(items: readonly TranscriptItem[], split: number, start = 0, exchanges: readonly BotExchange[] = [], showingTools = true, works: readonly TurnWork[] = []): Row[] {
  const rows: Row[] = []
  const worksAt = new Map(works.map((work) => [work.at, work]))
  const folded = foldedItems(works)
  let index = 0
  while (index < items.length) {
    const exchange = exchanges.find((found) => found.start === index && found.end > found.start)
    if (exchange) {
      rows.push({ kind: 'exchange', exchange, id: items[index].id })
      index = exchange.end
    } else {
      const work = worksAt.get(index)
      if (work && !work.beside) rows.push({ kind: 'work', work, id: work.id })
      if (!folded.has(index) && (showingTools || !isToolActivity(items[index]))) rows.push({ kind: 'item', index, id: items[index].id })
      index += 1
    }
  }
  const cut = rows.findIndex((row) => (rangeOf(row)?.[0] ?? 0) >= split)
  const live: Row = { kind: 'live', id: -1 }
  const cards: Row = { kind: 'cards', id: -2 }
  const all = cut < 0 ? [...rows, live, cards] : [...rows.slice(0, cut), cards, ...rows.slice(cut), live]
  return all.filter((row) => (rangeOf(row)?.[1] ?? Number.MAX_SAFE_INTEGER) > start)
}

/** The places of every item folded into a line. */
export const foldedItems = (works: readonly TurnWork[]): ReadonlySet<number> => new Set(works.flatMap(({ folded }) => folded))

/** Whether a reply joins the replies shown either side of it: a date between them parts them, and a hidden tool line doesn't. */
export function joins(items: readonly TranscriptItem[], index: number, dates: ReadonlyMap<number, string>, showingTools = true): { above: boolean; below: boolean } {
  const isReply = (item: TranscriptItem | undefined) => item?.content.kind === 'assistant'
  if (!isReply(items[index])) return { above: false, below: false }
  const shown = (item: TranscriptItem) => showingTools || !isToolActivity(item)
  const above = items.slice(0, index).findLast(shown)
  const below = items.slice(index + 1).find(shown)
  return {
    above: isReply(above) && !dates.has(items[index].id),
    below: below !== undefined && isReply(below) && !dates.has(below.id)
  }
}

/** Where the waiting cards sit: after the items there were when they appeared, so a message you send while one waits, and the answer, come after it like any other message. */
export function cardsIndex(items: readonly TranscriptItem[], anchor: number | null): number {
  if (anchor === null) return items.length
  // Undo can remove the anchor itself; an item from another device can land before it.
  const last = items.findLastIndex((item) => item.id <= anchor)
  return last + 1
}

/** The item as the chat shows it: a reply with its turn's voice files attached (`deliveredSpeech`). */
export function shownItem(items: readonly TranscriptItem[], index: number): TranscriptItem {
  const item = items[index]
  if (item.content.kind !== 'assistant') return item
  const text = deliveredSpeech(item.content.text, items, index)
  return text === item.content.text ? item : { ...item, content: { kind: 'assistant', text } }
}

const noSources: readonly WebSource[] = []
const keptSources = new Map<string, readonly WebSource[]>()

/**
 * The pages behind the reply at `index` (`replySources`), the same list each time while they don't
 * change, so a row that didn't change isn't built again.
 */
export function sourcesOf(items: readonly TranscriptItem[], index: number): readonly WebSource[] {
  const found = replySources(items, index)
  if (found.length === 0) return noSources
  const key = JSON.stringify(found)
  const known = keptSources.get(key)
  if (known) return known
  if (keptSources.size >= 100) keptSources.delete(keptSources.keys().next().value!)
  keptSources.set(key, found)
  return found
}

/** The voice memo transcripts for a reply's audio, by path; empty for the rest. */
export function spokenTexts(shown: TranscriptItem, items: readonly TranscriptItem[], index: number): Record<string, string> {
  if (shown.content.kind !== 'assistant' || !shown.content.text.includes('MEDIA:')) return noTranscripts
  const audio = audioPaths(messageBlocks(shown.content.text), (path) => fileKind(path) === 'audio')
  return audio.length === 0 ? noTranscripts : speechTranscripts(items, index, audio)
}

/** One empty set for every message without voice memos, so a row that didn't change isn't built again. */
const noTranscripts: Record<string, string> = Object.freeze({}) as Record<string, string>

/** Progress announced in the waiting row, with optional tool details. */
export interface WorkingWords {
  text: string
  spoken?: string
  /** When the reply began (ms), for how long it has gone (`useReplyElapsed`); absent when unknown. */
  since?: number | null
  /** What it's working on, quieter after the words, and how far along it is ("60%"). */
  target?: string
  progress?: string
}

export const typingWords = 'Typing…'
export const thinkingWords = 'Thinking…'
export const reconnectingWords = 'Reconnecting…'
export const stoppingWords = 'Stopping…'
export const continuingWords = 'Waiting for more…'

/** A line of the Bot's reasoning as words: models write it with Markdown marks, and this line shows none. */
const plainThought = (line: string) => line.replace(/^[\s>#]*(?:[-*+]\s+)?/, '').replace(/\*\*|__|`/g, '').trim()

type ActivitySnapshot = Pick<ThreadState, 'draft' | 'live' | 'items'> & Partial<Pick<ThreadState, 'replyClock' | 'turnStartIndex'>>

/**
 * Waiting for the model is a single stable state. Terminal faces and randomly chosen verbs
 * never become chat text. The advanced view adds tool targets and shared reasoning.
 */
export function workingWords(state: ActivitySnapshot, showsTools = false): WorkingWords {
  const words = workingActivity(state, showsTools)
  const since = state.replyClock?.began
  return since === undefined ? words : { ...words, since }
}

/** Independent tools can finish out of order, with a steer, notice or progress
 * event between them. Only inspect the current turn, never older history. */
function workingActivity(state: ActivitySnapshot, showsTools: boolean): WorkingWords {
  const { live, items } = state
  if (live.status) return { text: live.status }
  const start = state.turnStartIndex ?? 0
  let count = 0
  let step: ToolStep | undefined
  let calls = 0
  for (let i = items.length - 1; i >= start; i--) {
    const part = items[i].content
    if (part.kind !== 'activity') continue
    for (let j = part.steps.length - 1; j >= 0; j--) {
      calls++
      if (part.steps[j].state !== 'running') continue
      count++
      step ??= part.steps[j]
    }
  }
  if (count > 1) return { text: `Running ${count} tools…`, ...(showsTools && step && { target: doing(step.name) }) }
  if (step && showsTools) return { text: doing(step.name), target: stepTarget(step), progress: step.progress }
  if (step) return { text: `${doing(step.name)}…` }
  if (state.draft !== '') return { text: typingWords }
  const helpers = live.helpers?.filter(helper => helper.status === 'running').length ?? 0
  if (helpers) return { text: helpers === 1 ? '1 helper working…' : `${helpers} helpers working…` }
  const thought = showsTools && plainThought(live.thought ?? '')
  if (thought) return { text: thought }
  const todos = live.countedTodos
  if (todos?.some(todo => todo.status === 'active')) {
    return { text: 'Working…', progress: `${todos.filter(todo => todo.status === 'done').length} of ${todos.length} done` }
  }
  if (calls) return { text: 'Reviewing results…' }
  return { text: thinkingWords }
}

/**
 * The part of a long conversation that's built. A conversation shows its newest messages and adds
 * earlier ones as you scroll up to them, so a chat of a few hundred opens at once.
 */
export const windowFirst = 12
export const windowPage = 30

/** Where the shown items start. `firstId` is the earliest item shown (`null`: the newest page); `target` stays in view, such as one a search jumped to. */
export function windowStart(items: readonly TranscriptItem[], firstId: number | null, target: number | null = null): number {
  const newest = Math.max(items.length - windowFirst, 0)
  let start = newest
  if (firstId !== null) {
    // Undo can remove the first item shown; the one after it takes its place.
    const exact = items.findIndex((item) => item.id === firstId)
    const after = items.findIndex((item) => item.id > firstId)
    start = exact >= 0 ? exact : after >= 0 ? after : newest
  }
  if (target !== null) {
    const index = items.findIndex((item) => item.id === target)
    if (index >= 0) start = Math.min(start, index)
  }
  return start
}

/** The first item ID after adding `count` earlier items; `null` when there are none left to add. */
export function showingEarlier(items: readonly TranscriptItem[], firstId: number | null, count = windowPage, target: number | null = null): number | null {
  const start = windowStart(items, firstId, target)
  if (start <= 0) return null
  return items[Math.max(start - count, 0)].id
}

/** Back to the newest page, held there so messages arriving at the end don't push the top ones out from under the reader. */
export function newestPage(items: readonly TranscriptItem[]): number | null {
  return items.length === 0 ? null : items[Math.max(items.length - windowFirst, 0)].id
}

/** Up to this many messages from the end, a jump builds everything from its message on, as reading up to it would. */
export const windowNear = 120
/** Rows built before the ones far behind the reader are let go, away from the end. */
export const windowMost = 240
/** What a jump further back builds around its message, counting what gets a row. */
const farBefore = 30
const farAfter = 40
/** Fewer than this beside a message can't put it in the middle. */
const farEdge = 10

/** The messages built, by ID. `first` null: the newest page. `last` null: down to the end of the conversation, with what's live. */
export interface TranscriptWindow {
  first: number | null
  last: number | null
}

/** The items a window shows, `[start, end)`. */
export function windowBounds(items: readonly TranscriptItem[], { first, last }: TranscriptWindow): { start: number; end: number } {
  if (last === null) return { start: windowStart(items, first), end: items.length }
  const exact = items.findIndex((item) => item.id === last)
  // Undo can remove the last item shown; the one before it takes its place.
  const end = (exact >= 0 ? exact : items.findLastIndex((item) => item.id < last)) + 1
  return { start: Math.min(windowStart(items, first), Math.max(end - 1, 0)), end }
}

/** The window of `[start, end)`. */
function windowOf(items: readonly TranscriptItem[], start: number, end: number): TranscriptWindow {
  return { first: items[start]?.id ?? null, last: end >= items.length ? null : items[end - 1].id }
}

/**
 * The window that shows `target`: `current` when it does already, one down to the end when it's near
 * that, and otherwise only the messages around it. `counts` leaves out items that get no row.
 */
export function windowAround(items: readonly TranscriptItem[], current: TranscriptWindow, target: number, counts: (item: TranscriptItem) => boolean = () => true): TranscriptWindow {
  const index = items.findIndex((item) => item.id === target)
  if (index < 0) return current
  const { start, end } = windowBounds(items, current)
  const hasRoom = end === items.length || ((start === 0 || index - start >= farEdge) && end - index > farEdge)
  if (index >= start && index < end && hasRoom) return current
  if (items.length - index <= windowNear) return { first: items[Math.min(index, windowStart(items, null))].id, last: null }
  let from = index
  for (let left = farBefore; from > 0 && left > 0; from--) if (counts(items[from - 1])) left--
  let to = index + 1
  for (let left = farAfter; to < items.length && left > 0; to++) if (counts(items[to])) left--
  return windowOf(items, from, to)
}

/** The window with a page more after it; it goes down to the end of the conversation once it gets there. */
export function showingLater(items: readonly TranscriptItem[], current: TranscriptWindow, count = windowPage): TranscriptWindow {
  const { start, end } = windowBounds(items, current)
  return windowOf(items, start, end + count)
}

/** The same messages in another copy of the transcript that ends as the last one did, where they're numbered afresh and may have more above. */
export function windowAfterReload(items: readonly TranscriptItem[], before: { count: number; start: number; end: number }): TranscriptWindow {
  const more = items.length - before.count
  const end = before.end + more
  if (end <= 0) return { first: newestPage(items), last: null }
  const start = Math.max(before.start + more, 0)
  return windowOf(items, end >= items.length ? Math.min(start, windowStart(items, null)) : start, end)
}

/**
 * The rows of a window that ends at `end`, before the conversation does. What's live, waiting on you
 * or unsent belongs after messages that aren't built: it's `away`, kept with what you typed in it but
 * out of sight. Cards between two of the messages stay. `end` null: all of them, down to the end.
 */
export function rowsUntil(rows: readonly Row[], end: number | null): { row: Row; away: boolean }[] {
  if (end === null) return rows.map((row) => ({ row, away: false }))
  const kept = rows.filter((row) => (rangeOf(row)?.[0] ?? 0) < end)
  const first = kept.findIndex((row) => rangeOf(row) !== null)
  const last = kept.findLastIndex((row) => rangeOf(row) !== null)
  return kept.map((row, index) => ({ row, away: rangeOf(row) === null && !(first >= 0 && index > first && index < last) }))
}

/** The row that shows `target`: its own, the exchange or the work it's folded into, or the one before a line that's hidden. */
export function rowShowing(rows: readonly Row[], items: readonly TranscriptItem[], target: number): number | null {
  const index = items.findIndex((item) => item.id === target)
  const work = rows.find((row) => row.kind === 'work' && row.work.folded.includes(index))
  if (work) return work.id
  return (rows.findLast((row) => (rangeOf(row)?.[0] ?? Infinity) <= index) ?? rows.find((row) => rangeOf(row) !== null))?.id ?? null
}

/**
 * The newest message showing each widget file. A Bot can write a new message's widget to a file
 * an earlier message already showed. The gateway keeps only the newest page, so the earlier widget
 * would turn into the new one: it stops reading its file once a later message shows it.
 */
export function widgetSuccession(items: readonly TranscriptItem[], authorOf: (item: TranscriptItem) => { author: string | null; text: string } | null = replyOf): Map<string, number> {
  const newest = new Map<string, number>()
  for (const item of items) {
    const reply = authorOf(item)
    // Most messages have none; this runs as the chat changes.
    if (!reply || !reply.text.includes(widgetOpening)) continue
    for (const block of messageBlocks(reply.text)) if (block.kind === 'widget') newest.set(successionKey(reply.author, block.directive.file), item.id)
  }
  return newest
}

export function successionKey(author: string | null, file: string): string {
  return `${author ?? ''}\u0000${file}`
}

function replyOf(item: TranscriptItem): { author: string | null; text: string } | null {
  switch (item.content.kind) {
    case 'assistant':
      return { author: null, text: item.content.text }
    case 'member':
      return { author: item.content.id, text: item.content.text }
    case 'background':
      return { author: null, text: item.content.result }
    default:
      return null
  }
}

/** Whether a later message shows `file` again. */
export function isReplaced(succession: ReadonlyMap<string, number>, file: string, item: number, author: string | null): boolean {
  const newest = succession.get(successionKey(author, file))
  return newest !== undefined && newest !== item
}
