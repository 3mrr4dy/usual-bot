// @vitest-environment jsdom
/** What a finished turn did, folded before a session's answer (src/features/thread/turnWork.ts, TurnWorkLine.tsx, usedTools.ts). A Bot's is in replyTools.test.tsx. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bubbleJoins } from '@/features/thread/bubbleGroups'
import { foldedItems, rowShowing, transcriptRows } from '@/features/thread/transcriptRows'
import { TurnWorkLine, type TurnWorkLineProps } from '@/features/thread/TurnWorkLine'
import { finishedWork, type TurnWorkOptions, workEntries, workLine } from '@/features/thread/turnWork'
import { receiptLine, type UsedTool, usedTools } from '@/features/thread/usedTools'
import { goalStep } from '@/model/chat/gatewayTurn'
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'

// jsdom has none, and the theme asks as it loads.
vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as never
})

const step = (name: string, more: Partial<ToolStep> = {}): ToolStep => ({ id: `${name}-${Math.random()}`, name, context: '', state: 'done', ...more })
const transcript = (...contents: TranscriptItem['content'][]): TranscriptItem[] => contents.map((content, id) => ({ id, content, rowId: null, reactions: [], date: null }))
const user = { kind: 'user', text: 'Go' } as const
const says = (text: string) => ({ kind: 'assistant', text }) as const
const used = (...names: string[]) => ({ kind: 'activity', steps: names.map((name) => step(name)) }) as const
const notice = (text: string) => ({ kind: 'notice', text }) as const
const progress: TranscriptItem['content'] = { kind: 'progress', todos: [{ id: 'a', text: 'Check SECRET', status: 'done' }], helpers: [] }
const approvals = { kind: 'approvals', answers: [] } as unknown as TranscriptItem['content']

const finished = (items: TranscriptItem[], more: Partial<TurnWorkOptions> = {}) => finishedWork(items, { running: false, turnStart: items.length, times: {}, showsTools: false, session: true, ...more })
/** Which items each turn's line stands before and folds. */
const folds = (items: TranscriptItem[], more?: Partial<TurnWorkOptions>) => finished(items, more).map(({ at, folded }) => [at, folded])
const timed = (seconds: number) => ({ seconds, steps: [] })

describe('what a finished turn folds', () => {
  it('is its tools, progress and what it said between them, before the whole of its answer', () => {
    const items = transcript(user, used('read_file'), says('Looking'), used('terminal'), says('Done'), says('One more thing'), progress, user, says('Hi'))
    expect(folds(items)).toEqual([[4, [1, 2, 3, 6]]])
    const rows = transcriptRows(items, items.length, 0, [], true, finished(items, { showsTools: true }))
    expect(rows.map((row) => (row.kind === 'item' ? row.index : row.kind))).toEqual([0, 'work', 4, 5, 7, 8, 'live', 'cards'])
  })

  it('leaves out what you wrote and approved, notices and errors', () => {
    const items = transcript(user, used('patch'), approvals, notice('Switched to another model'), user, used('terminal'), says('Done'), notice('The reply failed.'))
    expect(folds(items)).toEqual([[1, [1]], [6, [5]]])
    const kept = transcriptRows(items, items.length, 0, [], false, finished(items)).flatMap((row) => (row.kind === 'item' ? [row.index] : []))
    expect(kept).toEqual([0, 2, 3, 4, 6, 7])
  })

  it('keeps an answer that a tool follows, and a long one with a word after it', () => {
    expect(folds(transcript(user, used('read_file'), says('Here it is'), used('memory')))).toEqual([[2, [1, 3]]])
    expect(folds(transcript(user, used('read_file'), says('Long. '.repeat(100)), used('memory'), says('Saved.')))).toEqual([[2, [1, 3]]])
  })

  it('keeps files and what you reacted to', () => {
    expect(folds(transcript(user, says('MEDIA:/tmp/plan.pdf'), used('memory'), says('Sent')))).toEqual([[1, [2]]])
    const items = transcript(user, says('Look'), used('memory'), says('Done'))
    items[1] = { ...items[1], reactions: [{ emoji: '👍', byAgent: false }] }
    expect(folds(items)).toEqual([[1, [2]]])
  })

  it('stands where the work was when a stopped turn said nothing', () => {
    const items = transcript(user, used('terminal'), notice('Stopped'))
    expect(folds(items)).toEqual([[1, [1]]])
    expect(finished(items, { times: { 1: timed(40) } })[0].time?.seconds).toBe(40)
  })

  it('never takes a turn’s answer for the next one’s work', () => {
    // Hermes goes on by itself, with a line for it, a report, or nothing at all.
    expect(folds(transcript(user, used('patch'), says('A'), notice(goalStep), used('patch'), says('B')))).toEqual([[2, [1]], [5, [4]]])
    expect(folds(transcript(user, used('patch'), says('A'), { kind: 'result', title: 'Done', detail: 'ok' }, used('patch'), says('B')))).toEqual([[2, [1]], [5, [4]]])
    const items = transcript(user, used('patch'), says('A'), used('patch'), says('B'))
    expect(folds(items, { times: { 2: timed(9) } })).toEqual([[2, [1]], [4, [3]]])
    expect(folds(items, { turnsAfter: new Set([2]) })).toEqual([[2, [1]], [4, [3]]])
  })

  it('waits for the running turn, also one joined halfway', () => {
    const items = transcript(user, used('patch'), says('A'), user, used('patch'), says('Still at it'))
    expect(folds(items, { running: true, turnStart: 4 })).toEqual([[2, [1]]])
    expect(folds(items.slice(0, 5), { running: true, turnStart: 5 })).toEqual([[2, [1]]])
  })

  it('has nothing for a turn that only talked, or in Simple for one that only reasoned', () => {
    expect(folds(transcript(user, says('Hi')))).toEqual([])
    expect(folds(transcript(user, used('think'), progress, says('Hi')))).toEqual([])
    expect(folds(transcript(user, says('Hi')), { showsTools: true, times: { 1: timed(46) } })).toEqual([[1, []]])
  })

  it('shows a jump to a folded message at the line, and parts the answer from what came before', () => {
    const items = transcript(user, says('Looking'), used('patch'), says('Done'))
    const works = finished(items)
    expect(rowShowing(transcriptRows(items, 4, 0, [], false, works), items, 1)).toBe(works[0].id)
    expect(bubbleJoins(items, 3, { dates: new Map(), newLine: null, showingTools: false, folded: foldedItems(works), worksAt: new Set([3]) })).toEqual({ above: false, below: false })
  })
})

describe('its line', () => {
  const line = (items: TranscriptItem[], more?: Partial<TurnWorkOptions>) => workLine(finished(items, more)[0], items)

  it('has a time only when the turn was timed', () => {
    const items = transcript(user, used('patch', 'terminal'), says('Done')).map((item, at) => ({ ...item, date: at * 134_000 }))
    expect(line(items, { times: { 2: timed(134.6) } })).toEqual({ title: 'Worked for 2m 14s', note: null, spoken: 'Worked for 2 minutes, 14 seconds' })
    // Dates aren't a timing.
    expect(line(items).title).toBe('Worked on files and ran commands')
  })

  it('says what didn’t work', () => {
    const items = transcript(user, { kind: 'activity', steps: [step('patch'), step('terminal', { state: 'failed' })] }, says('Done'))
    expect(line(items, { times: { 2: timed(60) } }).note).toBe('1 call didn’t work')
  })
})

describe('what is behind it', () => {
  it('tells it in order, and only Advanced has to-dos and thinking', () => {
    const [read, run] = [step('read_file'), step('terminal')]
    const items = transcript(user, { kind: 'activity', steps: [read, run] }, says('Looking'), used('patch'), says('Done'), progress)
    const time = { seconds: 60, steps: [{ id: 't0', seconds: 4, failed: false }, { id: read.id, tool: { name: 'read_file', context: '' }, seconds: 1, failed: false }, { id: 't1', seconds: 9, failed: false }, { id: run.id, tool: { name: 'terminal', context: '' }, seconds: 1, failed: false }] }
    const kinds = (showsTools: boolean) => workEntries(finished(items, { times: { 4: time }, showsTools })[0], items, showsTools).map((entry) => (entry.kind === 'tools' ? entry.steps.length : entry.kind))
    expect(kinds(false)).toEqual([2, 'words', 1])
    expect(kinds(true)).toEqual(['thought', 1, 'thought', 1, 'words', 1, 'progress'])
  })
})

/** The closed line as it reads. */
const reads = (tools: UsedTool[], session: boolean) => {
  const { title, note } = receiptLine(tools, session)
  return note ? `${title} · ${note}` : title
}

describe('what it says', () => {
  const line = (session: boolean, ...names: string[]) => reads(usedTools(names.map((name) => step(name))), session)

  it.each([
    [false, ['web_search'], 'Searched the web'],
    [false, ['web_search', 'web_search'], 'Searched the web · 2 times'],
    [false, ['web_search', 'terminal', 'patch', 'write_file'], 'Used 3 tools'],
    [true, ['web_search', 'terminal'], 'Searched the web and ran commands'],
    [true, ['web_search', 'terminal', 'patch', 'read_file'], 'Used 4 tools'],
    [true, ['skill_view', 'mcp__harbor__search'], 'Used a skill and Harbor'],
    // However many of its tools, a service is one.
    [false, ['mcp__harbor__search', 'mcp__harbor__open_page'], 'Used Harbor · 2 times'],
    [false, ['mcp_github_create_issue'], 'Used github create issue'],
    [false, ['constructor'], 'Used constructor'],
    [false, ['run /Users/me --token=abc'], 'Used another tool']
  ])('session %s, %j: %s', (session, names, said) => {
    expect(line(session, ...names)).toBe(said)
  })

  it.each([
    // A server's tool: the service, then what it was asked to do.
    ['mcp__harbor__search_site_catalog', 'Used Harbor', ['Search site catalog']],
    ['mcp__google_drive__listFiles', 'Used Google Drive', ['List files']],
    ['mcp__harbor__harbor_search', 'Used Harbor', ['Search']],
    ['mcp__harbor_5ff01a37__search', 'Used Harbor', ['Search']],
    // A key, or anything that isn't a name, never shows.
    ['mcp__harbor__run_sk1234567890abcdef', 'Used Harbor', ['Run']],
    ['mcp__harbor__open /Users/me/notes', 'Used another tool', []],
    ['https://example.com/?token=abc', 'Used another tool', []]
  ])('%s: %s, %j', (name, said, asked) => {
    const [tool] = usedTools([step(name)])
    expect(tool.label).toBe(said)
    expect(tool.actions.map(({ label }) => label)).toEqual(asked)
  })

  it('says it looked for tools only when it used none', () => {
    expect(line(false, 'tool_search', 'tool_describe', 'tool_describe')).toBe('Looked for tools')
    expect(line(false, 'tool_search', 'tool_describe', 'mcp__harbor__search')).toBe('Used Harbor')
    expect(line(true, 'tool_search', 'web_search', 'terminal')).toBe('Searched the web and ran commands')
  })

  /** Each tool's name, with `!` for a call that failed. */
  const outcome = (session: boolean, ...calls: string[]) =>
    reads(usedTools(calls.map((call) => step(call.replace('!', ''), { state: call.endsWith('!') ? 'failed' : 'done' }))), session)

  it.each([
    [false, ['patch!'], 'Couldn’t edit files'],
    [false, ['patch!', 'write_file!'], 'Couldn’t edit files · tried 2 times'],
    [false, ['patch!', 'patch', 'patch'], 'Worked on files · 1 of 3 didn’t work'],
    [false, ['mcp__harbor__search!'], 'Couldn’t use Harbor'],
    [false, ['tool_search!', 'tool_describe!'], 'Couldn’t look for tools'],
    [false, ['web_search', 'patch!'], 'Used 2 tools · 1 call didn’t work'],
    [false, ['web_search!', 'patch!'], 'Tried 2 tools · none worked'],
    [true, ['web_search!', 'patch!'], 'Tried 2 tools · none worked'],
    [true, ['web_search', 'patch!'], 'Searched the web and couldn’t edit files'],
    [true, ['web_search', 'patch!', 'patch'], 'Searched the web and worked on files · 1 call didn’t work'],
    [true, ['web_search', 'patch!', 'terminal!', 'terminal!'], 'Used 3 tools · 3 calls didn’t work']
  ])('never says a failed call worked: session %s, %j: %s', (session, calls, said) => {
    expect(outcome(session, ...calls)).toBe(said)
  })

  it('never claims a result the loaded history can’t vouch for', () => {
    // History sends every call back as done, a failed one too.
    expect(line(false, 'patch')).toBe('Worked on files')
    expect(line(false, 'image_generate')).toBe('Worked on an image')
  })

  it('leaves out reasoning that comes as a tool', () => {
    expect(usedTools([step('think'), step('sequential_thinking')])).toEqual([])
  })
})

describe('opened', () => {
  let root: Root | undefined
  afterEach(() => {
    vi.useRealTimers()
    act(() => root?.unmount())
    document.body.replaceChildren()
  })

  function draw(calls: string[], more: Partial<TurnWorkLineProps> = {}) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const page = document.body.appendChild(document.createElement('div'))
    root = createRoot(page)
    const secret = { context: 'SECRET', summary: 'SECRET', command: 'SECRET', output: 'SECRET' }
    const steps = calls.map((call) => step(call.replace('!', ''), { ...secret, state: call.endsWith('!') ? 'failed' : 'done' }))
    const items = transcript(user, says('Looking around'), { kind: 'activity', steps }, says('Done'), progress)
    const props = { items, showsTools: false, name: 'work', work: finished(items)[0], ...more }
    act(() => root!.render(<TurnWorkLine {...props} />))
    return { page, line: page.querySelector('button')!, again: (next: Partial<TurnWorkLineProps>) => act(() => root!.render(<TurnWorkLine {...props} {...next} />)) }
  }

  it('is closed until you press it, and gone again after', () => {
    vi.useFakeTimers()
    const { page, line } = draw(['web_search'])
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(page.textContent).not.toContain('Looking around')
    act(() => line.click())
    expect(line.getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById(line.getAttribute('aria-controls')!)?.textContent).toContain('Looking around')
    act(() => line.click())
    expect(line.getAttribute('aria-expanded')).toBe('false')
    act(() => vi.advanceTimersByTime(1000))
    expect(page.textContent).not.toContain('Looking around')
  })

  it('folds from what was on screen as the turn ends', () => {
    vi.useFakeTimers()
    const { page, line } = draw(['web_search'], { folds: true })
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(page.querySelector('[role="group"]')?.hasAttribute('inert')).toBe(true)
    act(() => vi.advanceTimersByTime(1000))
    expect(page.querySelector('[role="group"]')).toBeNull()
  })

  it('opens at a message a jump goes to, each time', () => {
    const { page, line, again } = draw(['web_search'])
    again({ reveals: { id: 1 } })
    expect(page.querySelector('[data-work-item="1"]')?.hasAttribute('data-found-bubble')).toBe(true)
    act(() => line.click())
    expect(line.getAttribute('aria-expanded')).toBe('false')
    again({ reveals: { id: 1 } })
    expect(line.getAttribute('aria-expanded')).toBe('true')
  })

  it('names the tools in Simple, never what they were given or gave back', async () => {
    const { page, line } = draw(['mcp__harbor__search', 'mcp__harbor__search!', 'mcp__harbor__open_page!', 'patch!', 'terminal', 'terminal'])
    await act(async () => line.click())
    const rows = [...page.querySelectorAll('ul[aria-label="Tools used"] > li')]
    expect(rows).toHaveLength(3)
    expect([...rows[0].querySelectorAll('li')].map((row) => row.textContent)).toEqual(['Search · 1 of 2 didn’t work', 'Open page · didn’t work'])
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(['Couldn’t edit files', 'Ran commands · 2 times'])
    expect(page.innerHTML).not.toContain('SECRET')
  })

  it('has every step in Advanced', () => {
    const { page, line } = draw(['terminal'], { showsTools: true })
    act(() => line.click())
    expect(page.querySelector('.activity-step')?.textContent).toContain('SECRET')
  })
})
