/**
 * What a finished turn did on the way to its answer. In a session its tools, its progress and what it
 * said between them fold into one line just before the answer (TurnWorkLine.tsx). In a Bot's chat what
 * it said stays a message, and the rest is behind a small mark beside the last one (ReplyTools.tsx).
 * Only those fold. What you wrote or approved, notices, errors, files and the answer keep their own rows.
 */
import type { BotExchange } from '@/model/chat/botTalk'
import { goalStep } from '@/model/chat/gatewayTurn'
import type { Helper, Todo } from '@/model/chat/liveActivity'
import { type ReplyTime, shownSeconds, spokenSeconds } from '@/model/chat/replyTime'
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'
import { widgetOpening } from '@/model/chat/widgetDirective'
import { failedNote, receiptLine, toldSteps, usedTools } from '@/features/thread/usedTools'

export interface TurnWork {
  /** Its row's: the first item it folds, or below zero for an answer that folds none. */
  id: number
  /** The item its line stands before: the answer, or the first one it folds when the turn had none. */
  at: number
  /** The items it folds, by place, in order. */
  folded: readonly number[]
  /** Told beside the message at `at`, which stays, so it has no row of its own. */
  beside: boolean
  /** Measured while this page watched the turn run (`replyTime.ts`); `null` when nobody did. */
  time: ReplyTime | null
}

export interface TurnWorkOptions {
  running: boolean
  /** Where the running turn began, in the items (`ThreadState.turnStartIndex`). */
  turnStart: number
  times: Readonly<Record<number, ReplyTime>>
  exchanges?: readonly BotExchange[]
  /** The items right before turns this page saw begin: one Hermes starts itself can come without a message. */
  turnsAfter?: ReadonlySet<number>
  /** The Advanced view. */
  showsTools: boolean
  /** An independent session, not a Bot's chat. */
  session: boolean
}

/** What Hermes leaves where a message would be, when it goes on by itself (`gatewayTurnContent`). */
const goesOn = new Set([goalStep, 'Picked up an interrupted reply'])

function startsTurn({ content }: TranscriptItem): boolean {
  switch (content.kind) {
    case 'user':
    case 'routine':
    case 'botMessage':
    case 'botAnswer':
    case 'result':
      return true
    case 'notice':
      return goesOn.has(content.text)
    default:
      return false
  }
}

/** From this many characters a message on the way says something of its own. */
const longWords = 400

/** Whether a message on the way is worth more than a line in a fold: it has files, a widget or a reaction, or it's the long one and what came after it only a word more. */
function standsAlone(item: TranscriptItem, answer: string): boolean {
  if (item.content.kind !== 'assistant') return false
  const { text } = item.content
  return text.includes('MEDIA:') || text.includes(widgetOpening) || item.reactions.length > 0 || (text.length >= longWords && text.length > answer.length)
}

const textOf = (item: TranscriptItem) => (item.content.kind === 'assistant' ? item.content.text : '')

function workOf(items: readonly TranscriptItem[], from: number, to: number, { times, session }: TurnWorkOptions): TurnWork | null {
  let time: ReplyTime | null = null
  const replies: number[] = []
  for (let at = from; at < to; at++) {
    time = times[items[at].id] ?? time
    if (items[at].content.kind === 'assistant') replies.push(at)
  }
  // The answer is what it said last, all of it with no tool in between. A tool can follow it.
  let answer = replies.at(-1) ?? -1
  for (const at of session ? replies.toReversed() : []) {
    if (items.slice(at, answer).some(({ content }) => content.kind === 'activity')) break
    answer = at
  }
  if (session && answer >= 0) {
    const words = replies.filter((at) => at >= answer).map((at) => textOf(items[at])).join('')
    answer = replies.find((at) => at < answer && standsAlone(items[at], words)) ?? answer
  }
  const folded: number[] = []
  for (let at = from; at < to; at++) {
    const { kind } = items[at].content
    if (kind === 'activity' || kind === 'progress' || (session && kind === 'assistant' && at < answer)) folded.push(at)
  }
  const beside = !session && answer >= 0
  if (folded.length === 0) return time && answer >= 0 ? { id: -10 - items[answer].id, at: answer, folded, beside, time } : null
  return { id: items[folded[0]].id, at: answer >= 0 ? answer : folded[0], folded, beside, time }
}

/** The work of each finished turn that has any to tell. The running one's shows as it goes. */
export function finishedWork(items: readonly TranscriptItem[], options: TurnWorkOptions): TurnWork[] {
  const { running, turnStart, times, exchanges = [], turnsAfter, showsTools } = options
  const works: TurnWork[] = []
  const finish = (from: number, to: number, last: boolean) => {
    if (running && from >= turnStart) return
    let end = to
    if (running && last && !(turnStart > 0 && turnsAfter?.has(items[turnStart - 1]?.id))) {
      // A chat opened while its turn runs has the turn's first part from history, up to `turnStart`. It
      // may be a finished turn's too, when the running one came without a message: then it ends in words.
      end = Math.min(to, turnStart)
      if (items.slice(from, end).findLast(({ content }) => content.kind === 'activity' || content.kind === 'assistant')?.content.kind !== 'assistant') return
    }
    const work = workOf(items, from, end, options)
    if (work && (showsTools || tellsSimply(work, items))) works.push(work)
  }
  let from = 0
  /** A turn whose time is known ended there; its progress and notices still follow. */
  let timed = false
  for (let at = 0; at < items.length; at++) {
    const exchange = exchanges.find(({ start, end }) => start === at && end > start)
    if (exchange) {
      finish(from, at, false)
      at = exchange.end - 1
      from = exchange.end
      timed = false
      continue
    }
    const { kind } = items[at].content
    if (at > from && (startsTurn(items[at]) || turnsAfter?.has(items[at - 1].id) || (timed && (kind === 'activity' || kind === 'assistant')))) {
      finish(from, at, false)
      from = at
      timed = false
    }
    if (times[items[at].id]) timed = true
  }
  if (from < items.length) finish(from, items.length, true)
  return works
}

export const stepsOf = ({ folded }: TurnWork, items: readonly TranscriptItem[]) =>
  folded.flatMap((at) => {
    const { content } = items[at]
    return content.kind === 'activity' ? content.steps : []
  })

/** Whether the Simple view, which keeps to-dos, helpers and reasoning to the Advanced one, has something behind the line. */
const tellsSimply = (work: TurnWork, items: readonly TranscriptItem[]) => work.folded.some((at) => items[at].content.kind === 'assistant') || toldSteps(stepsOf(work, items)).length > 0

// MARK: - Its line

export interface WorkLine {
  title: string
  /** After it: what didn't work, or how often. */
  note: string | null
  spoken: string
}

/** For a session: "Worked for 2m 14s" when the time was measured, and what it did when it wasn't: dates in the history don't say when a turn began. */
export function workLine(work: TurnWork, items: readonly TranscriptItem[]): WorkLine {
  const tools = usedTools(stepsOf(work, items))
  if (work.time) {
    const note = failedNote(tools.reduce((sum, tool) => sum + tool.failed, 0))
    const spoken = `Worked for ${spokenSeconds(work.time.seconds)}`
    return { title: `Worked for ${shownSeconds(work.time.seconds)}`, note, spoken: note ? `${spoken}, ${note}` : spoken }
  }
  const { title, note } = tools.length > 0 ? receiptLine(tools, true) : { title: 'Worked on it', note: null }
  return { title, note, spoken: note ? `${title}, ${note}` : title }
}

// MARK: - Behind it

export type WorkEntry =
  | { kind: 'words'; id: number; text: string }
  | { kind: 'tools'; id: string; steps: readonly ToolStep[] }
  | { kind: 'thought'; id: string; seconds: number }
  | { kind: 'progress'; id: number; todos: readonly Todo[]; helpers: readonly Helper[] }

/** What happened, in order. Simple gets what was said and the tools; to-dos, helpers and how long it thought are the Advanced view's. */
export function workEntries(work: TurnWork, items: readonly TranscriptItem[], showsTools: boolean): WorkEntry[] {
  const entries: WorkEntry[] = []
  const told = showsTools ? null : new Set(toldSteps(stepsOf(work, items)))
  /** What was timed, up to the calls listed so far. */
  const timed = showsTools ? (work.time?.steps ?? []) : []
  let next = 0
  const thoughtsUntil = (end: number) => {
    for (; next < end; next++) if (!timed[next].tool && timed[next].seconds !== null) entries.push({ kind: 'thought', id: timed[next].id, seconds: timed[next].seconds! })
  }
  for (const at of work.folded) {
    const { id, content } = items[at]
    if (content.kind === 'assistant') entries.push({ kind: 'words', id, text: content.text })
    else if (content.kind === 'progress' && showsTools) entries.push({ kind: 'progress', id, todos: content.todos, helpers: content.helpers })
    else if (content.kind === 'activity') {
      let run: ToolStep[] = []
      for (const step of content.steps) {
        if (told && !told.has(step)) continue
        const place = timed.findIndex((one, index) => index >= next && one.id === step.id)
        if (place >= 0) {
          if (timed.slice(next, place).some((one) => !one.tool)) run = []
          thoughtsUntil(place)
          next = place + 1
        }
        if (run.length === 0) entries.push({ kind: 'tools', id: step.id, steps: run })
        run.push(step)
      }
    }
  }
  thoughtsUntil(timed.length)
  return entries
}
