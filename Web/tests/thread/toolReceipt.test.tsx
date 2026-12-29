// @vitest-environment jsdom
/** The tools behind a finished reply, in the Simple view (src/features/thread/usedTools.ts, ToolReceipt.tsx). */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { receiptLine, receiptSteps, usedTools } from '@/features/thread/usedTools'
import { ToolReceipt } from '@/features/thread/ToolReceipt'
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
const receipts = (items: TranscriptItem[]) => items.map((_, index) => receiptSteps(items, index).map(({ name }) => name))

describe('which reply has the receipt', () => {
  it('is the one after the last tool, with every tool of its turn and none of another’s', () => {
    const items = transcript(user, used('read_file'), says('Looking'), used('terminal', 'patch'), says('Done'), says('One more thing'), user, says('Hi'))
    expect(receipts(items)).toEqual([[], [], [], [], ['read_file', 'terminal', 'patch'], [], [], []])
  })

  it('is none for a turn that only talked', () => {
    expect(receipts(transcript(user, says('Hi'))).flat()).toEqual([])
  })
})

describe('what it says', () => {
  const line = (session: boolean, ...names: string[]) => receiptLine(usedTools(names.map((name) => step(name))), session)

  it.each([
    [false, ['web_search'], 'Searched the web'],
    [false, ['web_search', 'web_search'], 'Searched the web · 2 times'],
    [false, ['web_search', 'terminal', 'patch', 'write_file'], 'Used 3 tools'],
    [true, ['web_search', 'terminal'], 'Searched the web and ran commands'],
    [true, ['web_search', 'terminal', 'patch', 'read_file'], 'Searched the web, ran commands and 2 more'],
    [false, ['mcp_github_create_issue'], 'Used github create issue'],
    [false, ['constructor'], 'Used constructor'],
    [false, ['run /Users/me --token=abc'], 'Used another tool']
  ])('session %s, %j: %s', (session, names, said) => {
    expect(line(session, ...names)).toBe(said)
  })

  it.each([
    // A server's tool: the service, then what it does.
    ['mcp__harbor__search_site_catalog', 'Used Harbor (search site catalog)'],
    ['mcp__google_drive__listFiles', 'Used Google Drive (list files)'],
    ['mcp__harbor__harbor_search', 'Used Harbor (search)'],
    ['mcp__harbor_5ff01a37__search', 'Used Harbor (search)'],
    // A key, or anything that isn't a name, never shows.
    ['mcp__harbor__run_sk1234567890abcdef', 'Used Harbor (run)'],
    ['mcp__harbor__open /Users/me/notes', 'Used another tool'],
    ['https://example.com/?token=abc', 'Used another tool']
  ])('%s: %s', (name, said) => {
    expect(line(false, name)).toBe(said)
  })

  it('says it looked for tools only when it used none', () => {
    expect(line(false, 'tool_search', 'tool_describe', 'tool_describe')).toBe('Looked for tools')
    expect(line(false, 'tool_search', 'tool_describe', 'mcp__harbor__search')).toBe('Used Harbor (search)')
    expect(line(true, 'tool_search', 'web_search', 'terminal')).toBe('Searched the web and ran commands')
  })

  /** Each tool's name, with `!` for a call that failed. */
  const outcome = (session: boolean, ...calls: string[]) =>
    receiptLine(usedTools(calls.map((call) => step(call.replace('!', ''), { state: call.endsWith('!') ? 'failed' : 'done' }))), session)

  it.each([
    [false, ['patch!'], 'Couldn’t edit files'],
    [false, ['patch!', 'write_file!'], 'Couldn’t edit files · tried 2 times'],
    [false, ['patch!', 'patch', 'patch'], 'Worked on files · 1 of 3 didn’t work'],
    [false, ['mcp__harbor__search!'], 'Couldn’t use Harbor (search)'],
    [false, ['tool_search!', 'tool_describe!'], 'Couldn’t look for tools'],
    [false, ['web_search', 'patch!'], 'Used 2 tools · 1 call didn’t work'],
    [false, ['web_search!', 'patch!'], 'Tried 2 tools · none worked'],
    [true, ['web_search!', 'patch!'], 'Tried 2 tools · none worked'],
    [true, ['web_search', 'patch!'], 'Searched the web and couldn’t edit files'],
    [true, ['web_search', 'patch!', 'patch'], 'Searched the web and worked on files · 1 call didn’t work'],
    [true, ['web_search', 'patch!', 'terminal!', 'terminal!'], 'Searched the web, couldn’t edit files and 1 more · 2 calls didn’t work']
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

  it('shows nothing a tool was given or gave back', () => {
    const secret = { context: 'SECRET', summary: 'SECRET', command: 'SECRET', output: 'SECRET', progress: 'SECRET', spokenText: 'SECRET' }
    const markup = renderToStaticMarkup(<ToolReceipt session={false} steps={[step('terminal', secret), step('web_search', { ...secret, state: 'failed' })]} />)
    expect(markup).toContain('Used 2 tools')
    expect(markup).toContain('aria-expanded="false"')
    expect(markup).not.toContain('SECRET')
  })

  it('has nothing to open for one kind of tool', () => {
    expect(renderToStaticMarkup(<ToolReceipt session={false} steps={[step('web_search')]} />)).not.toContain('<button')
  })
})
