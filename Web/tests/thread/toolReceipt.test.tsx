// @vitest-environment jsdom
/** The tools behind a finished reply, in the Simple view (src/features/thread/usedTools.ts, ToolReceipt.tsx). */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { receiptLine, receiptSteps, type UsedTool, usedTools } from '@/features/thread/usedTools'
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

  it('shows nothing a tool was given or gave back', () => {
    const secret = { context: 'SECRET', summary: 'SECRET', command: 'SECRET', output: 'SECRET', progress: 'SECRET', spokenText: 'SECRET' }
    const markup = renderToStaticMarkup(<ToolReceipt session={false} steps={[step('terminal', secret), step('web_search', { ...secret, state: 'failed' })]} />)
    expect(markup).toContain('Used 2 tools')
    expect(markup).toContain('aria-expanded="false"')
    expect(markup).not.toContain('SECRET')
  })
})

describe('opened', () => {
  let root: Root | undefined
  afterEach(() => {
    act(() => root?.unmount())
    document.body.replaceChildren()
  })

  async function open(...calls: string[]) {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    const page = document.body.appendChild(document.createElement('div'))
    root = createRoot(page)
    const steps = calls.map((call) => step(call.replace('!', ''), { state: call.endsWith('!') ? 'failed' : 'done', context: '/Users/me/SECRET' }))
    act(() => root!.render(<ToolReceipt session steps={steps} />))
    const line = page.querySelector('button')!
    expect(line.getAttribute('aria-expanded')).toBe('false')
    expect(page.querySelector('ul')).toBeNull()
    await act(async () => line.click())
    expect(line.getAttribute('aria-expanded')).toBe('true')
    expect(page.textContent).not.toContain('SECRET')
    return [...page.querySelectorAll('ul[aria-label="Tools used"] > li')]
  }

  it('shows a single tool too', async () => {
    const rows = await open('web_search')
    expect(rows.map((row) => row.textContent)).toEqual(['Searched the web'])
    expect(rows[0].querySelector('svg')).not.toBeNull()
  })

  it('lists what each service was asked to do, how often and what didn’t work', async () => {
    const rows = await open('mcp__harbor__search', 'mcp__harbor__search!', 'mcp__harbor__open_page!', 'patch!', 'terminal', 'terminal')
    expect(rows).toHaveLength(3)
    expect([...rows[0].querySelectorAll('li')].map((row) => row.textContent)).toEqual(['Search · 1 of 2 didn’t work', 'Open page · didn’t work'])
    expect(rows.slice(1).map((row) => row.textContent)).toEqual(['Couldn’t edit files', 'Ran commands · 2 times'])
  })
})
