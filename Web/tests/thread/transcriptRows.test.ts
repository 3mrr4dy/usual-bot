/**
 * Port of UsualUITests/CardPlacementTests.swift, TranscriptWindowTests.swift and WorkingRowTests:
 * which rows a conversation shows, in what order (src/features/thread/transcriptRows.ts).
 */
import { describe, expect, it } from 'vitest'
import { allExchanges } from '@/model/chat/botTalk'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { cardsIndex, isToolActivity, joins, newestPage, rowShowing, rowsUntil, showingEarlier, showingLater, transcriptRows, windowAfterReload, windowAround, windowBounds, windowFirst, windowNear, windowPage, windowStart, workingWords } from '@/features/thread/transcriptRows'

const item = (id: number, content: Content = { kind: 'assistant', text: String(id) }): TranscriptItem => ({ id, content, rowId: null, reactions: [], date: null })
const items = (ids: number[]) => ids.map((id) => item(id))
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => from + index)
const ids = (rows: { id: number }[]) => rows.map((row) => row.id)

describe('cards', () => {
  it('sit at the end under the reply being written while nothing follows them', () => {
    const list = items([0, 1, 2])
    expect(cardsIndex(list, null)).toBe(3)
    expect(cardsIndex(list, 2)).toBe(3)
    expect(ids(transcriptRows(list, 3))).toEqual([0, 1, 2, -1, -2])
  })

  it('stay above a message sent while they wait', () => {
    // The card came after item 1; you wrote 2 and the Bot answered 3.
    const list = items([0, 1, 2, 3])
    const split = cardsIndex(list, 1)
    expect(split).toBe(2)
    expect(ids(transcriptRows(list, split))).toEqual([0, 1, -2, 2, 3, -1])
  })

  it('keep their place when the message before them goes', () => {
    // Undo took back items 1 and 2; an item inserted earlier keeps a newer ID.
    expect(cardsIndex(items([0, 3]), 1)).toBe(1)
    expect(cardsIndex(items([0, 7, 1, 2]), 1)).toBe(3)
    expect(cardsIndex(items([4, 5]), 1)).toBe(0)
    expect(cardsIndex(items([0, 1]), -1)).toBe(0)
  })

  it('stay when the window starts after them', () => {
    const list = items([0, 1, 2, 3, 4])
    expect(ids(transcriptRows(list, 5, 3))).toEqual([3, 4, -1, -2])
    expect(ids(transcriptRows(list, 1, 3))).toEqual([-2, 3, 4, -1])
  })
})

describe('exchanges with other Bots', () => {
  it('fold into one row, with a card that came during one after the whole of it', () => {
    const list = items([0, 1, 2, 3, 4])
    list[1] = item(1, { kind: 'botMessage', from: 'CMO', text: 'Move the routines.', isNote: false })
    const exchanges = allExchanges(list)
    expect(exchanges.map((exchange) => [exchange.start, exchange.end])).toEqual([[1, 5]])
    expect(ids(transcriptRows(list, 5, 0, exchanges))).toEqual([0, 1, -1, -2])
    expect(ids(transcriptRows(list, 3, 0, exchanges))).toEqual([0, 1, -1, -2])
    // A window starting inside it still shows it.
    expect(ids(transcriptRows(list, 5, 3, exchanges))).toEqual([1, -1, -2])
  })
})

describe('hidden tool activity', () => {
  it('leaves only what was said', () => {
    const list = items(range(0, 7))
    list[1] = item(1, { kind: 'activity', steps: [] })
    list[2] = item(2, { kind: 'progress', todos: [], helpers: [] })
    list[3] = item(3, { kind: 'routine', name: 'Inbox', output: 'Nothing new.' })
    list[5] = item(5, { kind: 'botMessage', from: 'CMO', text: 'Move the routines.', isNote: false })
    list[6] = item(6, { kind: 'activity', steps: [] })
    const exchanges = allExchanges(list)
    expect(ids(transcriptRows(list, 7, 0, exchanges))).toEqual([0, 1, 2, 3, 4, 5, -1, -2])
    expect(ids(transcriptRows(list, 7, 0, exchanges, false))).toEqual([0, 3, 4, 5, -1, -2])
  })

  it('keeps a background command’s report and other results as words', () => {
    expect(isToolActivity(item(0, { kind: 'result', title: 'Done', detail: 'The weekly report is ready.' }))).toBe(false)
    const report = '[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: make test\nOutput:\nok]'
    expect(isToolActivity(item(1, { kind: 'result', title: 'Background Process Finished', detail: report }))).toBe(false)
  })

  it('lets replies join across a hidden tool line, but not across a shown one or a date', () => {
    const list = items([0, 1, 2, 3])
    list[1] = item(1, { kind: 'activity', steps: [] })
    list[3] = item(3, { kind: 'activity', steps: [] })
    const hidden = joins(list, 2, new Map(), false)
    expect(hidden).toEqual({ above: true, below: false })
    expect(joins(list, 0, new Map(), false).below).toBe(true)
    expect(joins(list, 2, new Map(), true)).toEqual({ above: false, below: false })
    expect(joins(list, 2, new Map([[2, 'Today']]), false).above).toBe(false)
  })
})

describe('the window of built messages', () => {
  it('opens a long conversation on its newest page', () => {
    const list = items(range(0, 100))
    expect(windowStart(list, newestPage(list))).toBe(100 - windowFirst)
    const short = items(range(0, 10))
    expect(windowStart(short, newestPage(short))).toBe(0)
  })

  it('doesn’t push the top messages out as new ones come', () => {
    const first = newestPage(items(range(0, 100)))
    expect(windowStart(items(range(0, 130)), first)).toBe(100 - windowFirst)
  })

  it('adds pages scrolling up until the first message', () => {
    const list = items(range(0, windowFirst + windowPage + 3))
    let first = newestPage(list)
    expect(windowStart(list, first)).toBe(windowPage + 3)
    first = showingEarlier(list, first)
    expect(windowStart(list, first)).toBe(3)
    first = showingEarlier(list, first)
    expect(windowStart(list, first)).toBe(0)
    expect(showingEarlier(list, first)).toBeNull()
  })

  it('keeps a message a search jumped to shown', () => {
    const list = items(range(0, 100))
    const first = newestPage(list)
    expect(windowStart(list, first, 12)).toBe(12)
    expect(windowStart(list, showingEarlier(list, first, windowPage, 12), 12)).toBe(Math.max(12 - windowPage, 0))
  })

  it('starts at the next message when the first one shown is undone', () => {
    const first = newestPage(items(range(0, windowFirst + 10)))
    expect(first).toBe(10)
    expect(windowStart(items([...range(0, 10), 11, 12]), first)).toBe(10)
  })
})

describe('the window around a message far back', () => {
  const list = items(range(0, 5000))
  const newest = { first: newestPage(list), last: null }

  it('builds only what is around it, and nothing new for one it shows already', () => {
    const far = windowAround(list, newest, 100)
    expect(windowBounds(list, far)).toEqual({ start: 70, end: 141 })
    expect(windowAround(list, far, 110)).toBe(far)
    // By its edge there's too little beside it to put it in the middle.
    expect(windowBounds(list, windowAround(list, far, 139))).toEqual({ start: 109, end: 180 })
    expect(windowBounds(list, windowAround(list, far, 0))).toEqual({ start: 0, end: 41 })
  })

  it('goes down to the end for one near it', () => {
    const near = 5000 - windowNear
    expect(windowAround(list, newest, near)).toEqual({ first: near, last: null })
    expect(windowAround(list, windowAround(list, newest, 100), 4999)).toEqual(newest)
    expect(windowAround(list, newest, near - 1).last).not.toBeNull()
    expect(windowAround(items(range(0, 100)), { first: 88, last: null }, 3)).toEqual({ first: 3, last: null })
  })

  it('leaves out of its count what gets no row', () => {
    const { start, end } = windowBounds(list, windowAround(list, newest, 1000, (one) => one.id % 10 === 0))
    expect([start, end]).toEqual([700, 1401])
  })

  it('takes pages below until it joins the end', () => {
    const far = windowAround(list, newest, 100)
    expect(windowBounds(list, showingLater(list, far))).toEqual({ start: 70, end: 141 + windowPage })
    expect(showingLater(list, { first: 4900, last: 4980 })).toEqual({ first: 4900, last: null })
  })

  it('holds as messages arrive or go', () => {
    const far = { first: 70, last: 140 }
    expect(windowBounds(items(range(0, 5010)), far)).toEqual({ start: 70, end: 141 })
    expect(windowBounds(items(range(0, 120)), far)).toEqual({ start: 70, end: 120 })
    expect(windowBounds(items(range(0, 50)), far)).toEqual({ start: 50 - windowFirst, end: 50 })
  })

  it('finds the same messages in a copy with more above', () => {
    const longer = items(range(0, 5200))
    expect(windowAfterReload(longer, { count: 5000, start: 70, end: 141 })).toEqual({ first: 270, last: 340 })
    // The last few of a chat that opened first never stand for all of it.
    expect(windowAfterReload(longer, { count: 3, start: 0, end: 3 })).toEqual({ first: 5200 - windowFirst, last: null })
    expect(windowAfterReload(items(range(0, 20)), { count: 5000, start: 70, end: 141 })).toEqual({ first: 8, last: null })
  })

  it('keeps what is live out of sight, and cards only between messages it shows', () => {
    const short = items(range(0, 10))
    const away = (split: number, start: number, end: number) => rowsUntil(transcriptRows(short, split, start), end).map(({ row, away }) => [row.id, away])
    expect(away(10, 2, 5)).toEqual([[2, false], [3, false], [4, false], [-1, true], [-2, true]])
    expect(away(4, 2, 5)).toEqual([[2, false], [3, false], [-2, false], [4, false], [-1, true]])
    expect(away(1, 2, 4)).toEqual([[-2, true], [2, false], [3, false], [-1, true]])
    expect(rowsUntil(transcriptRows(short, 10, 8), null).map(({ away }) => away)).toEqual([false, false, false, false])
  })

  it('finds the row a hidden line or a folded message is shown by', () => {
    const short = items(range(0, 6))
    short[2] = item(2, { kind: 'activity', steps: [] })
    expect(rowShowing(transcriptRows(short, 6, 0, [], false), short, 2)).toBe(1)
    const folded = transcriptRows(short, 6, 0, [{ start: 3, end: 5 } as Parameters<typeof transcriptRows>[3] extends readonly (infer E)[] | undefined ? E : never])
    expect(rowShowing(folded, short, 4)).toBe(3)
  })
})

describe('workingWords', () => {
  const state = (overrides: Partial<{ start: number; helpers: string[]; draft: string; status: string | null; thought: string | null; mood: { face: string; verb: string } | null; items: TranscriptItem[] }>) =>
    ({
      turnStartIndex: overrides.start ?? 0,
      draft: overrides.draft ?? '',
      items: overrides.items ?? [],
      live: { helpers: overrides.helpers?.map(status => ({ status })), status: overrides.status ?? null, thought: overrides.thought ?? null, mood: overrides.mood ?? null }
    }) as unknown as Parameters<typeof workingWords>[0]

  it('says a reply is being typed once its words come in', () => {
    expect(workingWords(state({}))).toEqual({ text: 'Thinking…' })
    expect(workingWords(state({ draft: 'Hel' }))).toEqual({ text: 'Typing…' })
  })

  it('counts simultaneous calls across messages and ignores earlier turns', () => {
    const items = [0, 1, 2].map(id => item(id, { kind: 'activity', steps: [{ id: String(id), name: 'read_file', context: '', state: 'running' }] }))
    items.splice(2, 0, item(5, { kind: 'notice', text: 'One moment' }))
    expect(workingWords(state({ start: 1, items }))).toEqual({ text: 'Running 2 tools…' })
    expect(workingWords(state({ start: 2, items }))).toEqual({ text: 'Reading…' })
    expect(workingWords(state({ start: 4, items }))).toEqual({ text: 'Thinking…' })
  })

  it('shows delays over a partial draft and counts only active helpers', () => {
    expect(workingWords(state({ status: 'Reconnecting…', draft: 'Hel' }))).toEqual({ text: 'Reconnecting…' })
    expect(workingWords(state({ helpers: ['running', 'stopped', 'running'] }))).toEqual({ text: '2 helpers working…' })
    expect(workingWords(state({ helpers: ['stopped', 'running'] }))).toEqual({ text: '1 helper working…' })
  })

  it('keeps an ordinary wait stable across gateway moods, and preserves useful activity', () => {
    expect(workingWords(state({ mood: { face: '(¬‿¬)', verb: 'pondering' } }))).toEqual({ text: 'Thinking…' })
    expect(workingWords(state({ mood: { face: '(°□°)', verb: 'musing' } }), true)).toEqual({ text: 'Thinking…' })
    const reading = item(0, { kind: 'activity', steps: [{ id: '1', name: 'read_file', context: 'notes.md', state: 'running' }] })
    expect(workingWords(state({ items: [reading] }))).toEqual({ text: 'Reading…' })
    expect(workingWords(state({ thought: 'Check the logs next.' }))).toEqual({ text: 'Thinking…' })
    expect(workingWords(state({ thought: '- **Check** the `logs` next' }), true)).toEqual({ text: 'Check the logs next' })
  })

  it('goes on naming the running tool, and what it works on, after you write another message', () => {
    const reading = item(0, { kind: 'activity', steps: [{ id: '1', name: 'read_file', context: '/home/me/notes.md', state: 'running' }] })
    const asked = item(1, { kind: 'user', text: 'And the logs?' } as Content)
    expect(workingWords(state({ items: [reading, asked], thought: 'Hm' }), true)).toMatchObject({ text: 'Reading', target: 'notes.md' })
  })
})
