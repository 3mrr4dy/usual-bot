// @vitest-environment jsdom
/** The tools behind a Bot's reply, beside it (src/features/thread/replyToolsModel.ts, ReplyTools.tsx). */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReplyTools } from '@/features/thread/ReplyTools'
import { replyTools } from '@/features/thread/replyToolsModel'
import { transcriptRows } from '@/features/thread/transcriptRows'
import { finishedWork, type TurnWorkOptions } from '@/features/thread/turnWork'
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'

// jsdom has neither, and the theme and the popover ask.
vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as never
  window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as never
})

const secret = { context: 'SECRET', summary: 'SECRET', command: 'SECRET', output: 'SECRET' }
/** `!` after a name: that call failed. */
const used = (...calls: string[]): TranscriptItem['content'] => ({ kind: 'activity', steps: calls.map((call, at): ToolStep => ({ id: `${call}-${at}`, name: call.replace('!', ''), ...secret, state: call.endsWith('!') ? 'failed' : 'done' })) })
const says = (text: string) => ({ kind: 'assistant', text }) as const
const user = { kind: 'user', text: 'Go' } as const
const progress: TranscriptItem['content'] = { kind: 'progress', todos: [{ id: 'a', text: 'Check', status: 'done' }], helpers: [] }
const transcript = (...contents: TranscriptItem['content'][]): TranscriptItem[] => contents.map((content, id) => ({ id, content, rowId: null, reactions: [], date: null }))

const finished = (items: TranscriptItem[], more: Partial<TurnWorkOptions> = {}) => finishedWork(items, { running: false, turnStart: items.length, times: {}, showsTools: false, session: false, ...more })
const shown = (items: TranscriptItem[], showsTools = false) =>
  transcriptRows(items, items.length, 0, [], showsTools, finished(items, { showsTools })).flatMap<number | 'work'>((row) => (row.kind === 'item' ? [row.index] : row.kind === 'work' ? ['work'] : []))

describe('in a Bot’s chat', () => {
  it('every message stays, and the turn’s tools go with the last one', () => {
    const items = transcript(user, used('read_file'), says('Looking'), used('terminal'), says('Done'), progress, user, says('Hi'))
    expect(finished(items).map(({ at, folded, beside }) => ({ at, folded, beside }))).toEqual([{ at: 4, folded: [1, 3, 5], beside: true }])
    expect(shown(items)).toEqual([0, 2, 4, 6, 7])
    expect(shown(items, true)).toEqual([0, 2, 4, 6, 7])
  })

  it('a turn that ended without a reply keeps its tools in their place', () => {
    const items = transcript(user, used('terminal'), { kind: 'notice', text: 'Stopped' })
    expect(shown(items)).toEqual([0, 'work', 2])
  })

  it('never says how long a reply took', () => {
    const items = transcript(user, used('terminal'), says('Done'))
    const [work] = finished(items, { times: { 2: { seconds: 134, steps: [] } } })
    expect(replyTools(work, items, false).label).toBe('Ran commands')
  })
})

describe('the mark', () => {
  const mark = (...calls: string[]) => {
    const items = transcript(user, used(...calls), says('Done'))
    return replyTools(finished(items)[0], items, false)
  }

  it('has each icon once, and three at most', () => {
    expect(mark('mcp__harbor__search', 'mcp__linear__list').icons).toHaveLength(1)
    expect(mark('read_file', 'terminal', 'web_search', 'memory', 'cronjob').icons).toHaveLength(3)
  })

  it('says in words what failed', () => {
    expect(mark('web_search', 'terminal')).toMatchObject({ failed: false, label: 'Used 2 tools' })
    expect(mark('web_search', 'terminal!')).toMatchObject({ failed: true, label: 'Used 2 tools, 1 call didn’t work' })
  })
})

describe('opened', () => {
  let root: Root | undefined
  afterEach(() => {
    act(() => root?.unmount())
    document.body.replaceChildren()
  })

  async function open(showsTools: boolean) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const items = transcript(user, used('read_file', 'terminal!'), says('Looking'), used('read_file'), says('Done'), progress)
    const page = document.body.appendChild(document.createElement('div'))
    const menu = vi.fn()
    root = createRoot(page)
    const tools = replyTools(finished(items, { showsTools })[0], items, showsTools)
    act(() => root!.render(<div onContextMenu={menu}><ReplyTools used={tools} /></div>))
    const button = page.querySelector('button')!
    await act(async () => button.click())
    expect(button.getAttribute('aria-expanded')).toBe('true')
    return { dialog: document.querySelector('[role="dialog"]')!, menu }
  }

  it('names each tool once in Simple, never what it was given or gave back', async () => {
    const { dialog } = await open(false)
    expect([...dialog.querySelectorAll('li')].map((row) => row.textContent)).toEqual(['Looked at files · 2 times', 'Couldn’t run commands'])
    expect(document.body.innerHTML).not.toContain('SECRET')
  })

  it('has every step and the to-do list in Advanced', async () => {
    const { dialog } = await open(true)
    expect(dialog.querySelectorAll('.activity-step')).toHaveLength(3)
    expect(dialog.textContent).toContain('SECRET')
    expect(dialog.textContent).toMatch(/1 of 1|to-do|Check/)
  })

  it('doesn’t open the message’s own menu on a right-click inside', async () => {
    const { dialog, menu } = await open(false)
    act(() => void dialog.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })))
    expect(menu).not.toHaveBeenCalled()
  })
})
