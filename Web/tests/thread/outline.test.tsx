// @vitest-environment jsdom
/** Go To: a chat's days, your messages and its replies' headings, and going to one. */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ShellUI } from '@/features/shell/ShellContext'
import { ChatFinder, ChatFinderContext, useFinding } from '@/features/thread/chatFinder'
import { showChatOutline } from '@/features/thread/ChatOutline'
import { chatOutline, filterOutline, outlineDay, outlineHeadings } from '@/features/thread/outline'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'

const now = new Date(2026, 9, 14, 12)
const yesterday = new Date(2026, 9, 13, 9).getTime()
const item = (id: number, content: Content, date: number | null = null): TranscriptItem => ({ id, content, date, rowId: null, reactions: [] })
const chat = [
  item(1, { kind: 'user', text: 'Plan the launch' }, yesterday),
  item(2, { kind: 'assistant', text: '# Plan\nWords\n## Next steps\n# Plan' }, yesterday),
  item(3, { kind: 'notice', text: 'Stopped' }, now.getTime()),
  item(4, { kind: 'user', text: 'ما هي الخطوة التالية؟' }, now.getTime())
]

describe('the outline', () => {
  it('lists each day with your messages and the replies’ headings', () => {
    const outline = chatOutline(chat, now, 'en-US')
    expect(outline.map((section) => [section.title, section.day?.item, section.marks.map((mark) => mark.title)])).toEqual([
      ['Yesterday', 1, ['Plan the launch', 'Plan', 'Next steps', 'Plan']],
      ['Today', 4, ['ما هي الخطوة التالية؟']]
    ])
  })

  it('keeps messages without a date, and names one that is only a file', () => {
    const [section] = chatOutline([item(1, { kind: 'user', text: '' })], now)
    expect(section.day).toBeNull()
    expect(section.marks[0].title).toBe('Attachment')
  })

  it('reads headings without their marks, and not the comments in code', () => {
    expect(outlineHeadings('## **Set** up ##\n```sh\n# not this\n```\n#hashtag\n# About C#\n# Set up')).toEqual([
      { text: 'Set up', level: 2, occurrence: 0 },
      { text: 'About C#', level: 1, occurrence: 0 },
      { text: 'Set up', level: 1, occurrence: 1 }
    ])
  })

  it('finds every word, in either language, and a whole day by its name', () => {
    const outline = chatOutline(chat, now, 'en-US')
    const found = (query: string) => filterOutline(outline, query).flatMap((section) => section.marks.map((mark) => mark.item))
    expect(found('launch PLAN')).toEqual([1])
    expect(found('الخطوة')).toEqual([4])
    expect(found('yesterday')).toEqual([1, 2, 2, 2])
    expect(found('nothing')).toEqual([])
  })

  it('finds words past where a long message is cut', () => {
    const outline = chatOutline([item(1, { kind: 'user', text: `${'a'.repeat(100)} needle` })], now)
    expect(outline[0].marks[0].title).toBe(`${'a'.repeat(80)}…`)
    expect(filterOutline(outline, 'needle')).toHaveLength(1)
  })

  it('names days as the Mac does', () => {
    expect(outlineDay(new Date(2026, 9, 10), now, 'en-US')).toBe('Saturday')
    expect(outlineDay(new Date(2026, 9, 1), now, 'en-US')).toBe('Thu, Oct 1')
    expect(outlineDay(new Date(2025, 9, 1), now, 'en-US')).toBe('Oct 1, 2025')
  })
})

describe('Go To', () => {
  let root: Root
  let host: HTMLElement
  let finder: ChatFinder
  let closed: boolean
  let scrolled: Element[]

  class Thread extends Observable {
    transcriptLoad = 0
    hasFullHistory = false
    state = { items: chat }
  }

  function Loaded({ children }: { children: ReactNode }) {
    useFinding('atlas', chat, () => true)
    return (
      <div role="log">
        <div data-row-id="2">
          <h1>Plan</h1>
          <h2>Next steps</h2>
          <h1 id="second">Plan</h1>
        </div>
        {children}
      </div>
    )
  }

  const open = (loaded = true) => {
    let sheet: ReactNode = null
    const close = () => {
      closed = true
    }
    const shell = { showDialog: (render: (close: () => void) => ReactNode) => (sheet = render(close)) } as unknown as ShellUI
    showChatOutline(shell, {} as GatewayModel, { id: 'atlas', name: 'Atlas' } as Contact, new Thread() as unknown as ChatThread)
    act(() => root.render(loaded ? <ChatFinderContext.Provider value={finder}><Loaded>{sheet}</Loaded></ChatFinderContext.Provider> : sheet))
  }
  const field = () => document.querySelector<HTMLInputElement>('[role="dialog"] input')!
  const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')]
  const press = (key: string) => act(() => void field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    scrolled = []
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this)
    }
    closed = false
    finder = new ChatFinder()
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  it('goes to a message with the arrow keys and Return', () => {
    open()
    expect(document.body.textContent).toContain('only recent messages are loaded')
    press('ArrowDown')
    press('Enter')
    expect(closed).toBe(true)
    expect(finder.jump).toBe(1)
  })

  it('goes to the heading picked, once the conversation has taken the jump', async () => {
    open()
    const plans = options().filter((option) => option.textContent === 'Heading: Plan')
    act(() => plans[1].click())
    expect(finder.jump).toBe(2)
    scrolled = []
    act(() => finder.jumpTaken())
    await vi.waitFor(() => expect(scrolled.map((element) => element.id)).toContain('second'))
  })

  it('reads each message its own way', () => {
    open()
    const directions = options().map((option) => option.querySelector('[dir]')?.getAttribute('dir'))
    expect(directions).toContain('rtl')
    expect(directions).toContain('ltr')
  })

  it('offers nothing to pick until the chat has loaded', () => {
    open(false)
    expect(options()).toHaveLength(0)
    expect(document.querySelector('[role="status"]')?.textContent).toContain('isn’t loaded yet')
  })
})
