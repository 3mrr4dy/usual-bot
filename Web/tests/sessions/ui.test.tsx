// @vitest-environment jsdom
import { act, type ReactNode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, type NavigateFunction, useLocation, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionGroups, sessionRow, shortWhen } from '@/features/sessions/sessionList'
import type { ShellUI } from '@/features/shell/ShellContext'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import { type SessionLabels, sessionLabels } from '@/model/chat/sessionLabels'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'

const mocks = vi.hoisted(() => ({ list: vi.fn(), askNewChat: vi.fn(), showContinueSession: vi.fn(), reader: vi.fn(), hits: new Map<string, unknown>() }))
vi.mock('@/model/chat/sessionCatalog', () => ({
  readSessionList: async () => ({ sessions: await mocks.list(), problem: null }),
  sessionListLimit: 500
}))
vi.mock('@/features/sessions/ContinueSession', () => ({ showContinueSession: mocks.showContinueSession }))
vi.mock('@/features/sessions/useHistorySearch', () => ({
  useHistorySearch: (...[, , , query]: string[]) => ({
    hits: query ? mocks.hits : new Map(), searching: false, problem: null, limits: [], retry: () => undefined,
    older: { more: 0, older: 0, phase: undefined, reads: 'chats', start: vi.fn(), stop: vi.fn() }
  })
}))
vi.mock('@/features/thread/NewChat', () => ({
  askNewChat: mocks.askNewChat,
  EarlierChatSheet: (props: Record<string, unknown>) => {
    mocks.reader(props)
    return null
  }
}))
import { showSessions, useSessionsOpening } from '@/features/sessions/Sessions'

const now = new Date(2026, 11, 29, 15)
const daysAgo = (days: number) => new Date(2026, 11, 29 - days, 12).getTime()
const entry = (id: string, more: Partial<SessionEntry> = {}): SessionEntry => ({ id, endedAt: daysAgo(0), startedAt: null, preview: null, current: false, source: 'gateway', ...more })

describe('the list', () => {
  it('groups the current chat, pins, then dates, and leaves archived ones to their view', () => {
    const rows = [
      sessionRow(entry('old', { endedAt: daysAgo(60) }), {}),
      sessionRow(entry('now', { current: true }), { archived: true }),
      sessionRow(entry('pin', { endedAt: daysAgo(90) }), { pinned: true }),
      sessionRow(entry('yesterday', { endedAt: daysAgo(1) }), {}),
      sessionRow(entry('gone'), { archived: true, pinned: true })
    ]
    const shape = (archivedOnly: boolean) => sessionGroups(rows, { query: '', archivedOnly, now, locale: 'en-US' }).map((group) => [group.title, group.rows.map((row) => row.entry.id)])
    expect(shape(false)).toEqual([
      ['Current chat', ['now']],
      ['Pinned', ['pin']],
      ['Yesterday', ['yesterday']],
      ['October 2026', ['old']]
    ])
    expect(shape(true)).toEqual([['Today', ['gone']]])
  })

  it('finds a chat by its name, gateway title or preview, past Arabic marks, archived or not', () => {
    const rows = [sessionRow(entry('a', { title: 'Launch', preview: 'خطة الإطلاق' }), { name: 'Work', archived: true }), sessionRow(entry('b', { preview: 'Other' }), {})]
    for (const query of ['work', 'LAUNCH', 'الاطلاق', 'خُطّة']) {
      expect(sessionGroups(rows, { query, archivedOnly: false, now }).flatMap((group) => group.rows.map((row) => row.entry.id)), query).toEqual(['a'])
    }
  })

  it('finds a chat by the day it was used, in English and Arabic', () => {
    const rows = [sessionRow(entry('today', { preview: 'مرحبا' }), {}), sessionRow(entry('yesterday', { preview: 'خطة السفر', endedAt: daysAgo(1) }), {}), sessionRow(entry('march', { preview: 'Marker', endedAt: new Date(2026, 2, 3).getTime() }), {})]
    const found = (query: string) => sessionGroups(rows, { query, archivedOnly: false, now, locale: 'en-US' }).flatMap((group) => group.rows.map((row) => row.entry.id))
    for (const query of ['yesterday', 'yest', 'أمس', 'امبارح', 'monday', 'الاثنين', 'امبارح سفر']) expect(found(query), query).toEqual(['yesterday'])
    expect(found('النهارده')).toEqual(['today'])
    expect(found('مارس 2026')).toEqual(['march'])
    expect(found('امبارح مرحبا')).toEqual([])
  })

  it('says when as briefly as it can', () => {
    const when = (days: number) => shortWhen(daysAgo(days), now, 'en-US')
    expect([when(0), when(1), when(3), when(60), when(400)]).toEqual(['12:00 PM', 'Yesterday', 'Saturday', 'Oct 30', 'Nov 24, 2025'])
    expect(shortWhen(0, now)).toBeNull()
  })

  it('names a chat by its label, then its title, then its last message', () => {
    const chat = entry('a', { title: 'Plan', preview: 'Done' })
    expect(sessionRow(chat, { name: 'Mine' })).toMatchObject({ title: 'Mine', preview: 'Done' })
    expect(sessionRow(chat, { name: '' }).title).toBe('Plan')
    expect(sessionRow({ ...chat, title: 'Bot Chat' }, {})).toMatchObject({ title: 'Done', preview: null })
  })
})

describe('the dialog', () => {
  let root: Root
  let labels: SessionLabels
  let show: (render: (close: () => void) => ReactNode) => void
  const contact = { id: 'scout', name: 'Scout', kind: 'agent' } as Contact

  let search = ''
  let go: NavigateFunction
  let linked: { gateway: GatewayModel; thread: ChatThread } | null = null

  function Host() {
    const [render, setRender] = useState<((close: () => void) => ReactNode) | null>(null)
    show = (next) => setRender(() => next)
    search = useLocation().search
    go = useNavigate()
    return (
      <>
        {linked && <Linked {...linked} />}
        {render?.(() => setRender(null))}
      </>
    )
  }
  function Linked({ gateway, thread }: { gateway: GatewayModel; thread: ChatThread }) {
    useSessionsOpening({ isPhone: false, showDialog: show } as unknown as ShellUI, gateway, contact, thread)
    return null
  }
  const draw = (at = '/chat') =>
    root.render(
      <MemoryRouter key={at} initialEntries={[at]}>
        <Host />
      </MemoryRouter>
    )

  async function open(options: { running?: boolean; offline?: boolean; empty?: boolean; link?: string } = {}) {
    const gateway = Object.assign(new Observable(), { id: 'gw', isDemo: !options.offline, onlineLink: null, events: { on: () => undefined } }) as unknown as GatewayModel
    labels = sessionLabels(gateway)
    const thread = Object.assign(new Observable(), {
      contactId: 'scout',
      storedSessionId: 'now',
      phase: 'ready',
      isAttached: true,
      state: { isRunning: options.running ?? false },
      queue: [],
      sidebar: { line: null }
    }) as unknown as ChatThread
    if (!options.empty) chatKeeps(gateway).setEarlier('scout', [{ id: 'kept', endedAt: daysAgo(40), startedAt: null, preview: 'Kept here' }])
    if (options.link) {
      linked = { gateway, thread }
      await act(async () => draw(options.link))
      return settle()
    }
    await act(async () => showSessions({ isPhone: false, showDialog: show } as unknown as ShellUI, gateway, contact, thread))
  }

  const dialog = () => document.querySelector('[role="dialog"]')
  const button = (name: string) => {
    const found = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find((item) => (item.getAttribute('aria-label') ?? item.textContent ?? '').includes(name))
    if (!found) throw new Error(`No button “${name}”`)
    return found
  }
  const click = (name: string) => act(async () => button(name).click())
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 5)))
  const key = (target: Element, name: string) => act(async () => void target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })))
  const type = (field: HTMLInputElement, text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text)
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
  const choose = async (row: string, item: string) => {
    await key(button(`More for ${row}`), 'Enter')
    await settle()
    await click(item)
    await settle()
  }

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    Element.prototype.scrollIntoView = () => undefined
    vi.clearAllMocks()
    mocks.list.mockResolvedValue([entry('now', { title: 'Now talking', current: true }), entry('one', { title: 'رحلة' })])
    root = createRoot(document.body.appendChild(document.createElement('div')))
    linked = null
    mocks.hits = new Map()
    act(() => draw())
  })
  afterEach(() => {
    act(() => root.unmount())
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  const readerProps = () => mocks.reader.mock.lastCall?.[0] as { earlier: SessionEntry; find: string; close: () => void; onUseContext: (text: string) => void }
  const openRow = (id: string) => act(async () => document.querySelector<HTMLElement>(`[data-session-open="${id}"]`)!.click())

  it('marks the current chat, and reads an earlier one over the list, with Back to return', async () => {
    await open()
    expect(document.querySelector('[aria-current="true"]')?.textContent).toContain('Now talking')
    expect([...document.querySelectorAll('[dir="rtl"]')].map((found) => found.textContent)).toEqual(['رحلة'])
    expect(search).toBe('?sessions=')
    await openRow('one')
    expect(readerProps().earlier).toMatchObject({ id: 'one' })
    expect(search).toBe('?sessions=one')
    await act(async () => void go(-1))
    expect(search).toBe('?sessions=')
    expect(dialog()).not.toBeNull()
    await act(async () => void go(-1))
    expect(search).toBe('')
    expect(dialog()).toBeNull()
  })

  it('opens the chat a link names, and closes to the chat behind it', async () => {
    await open({ link: '/chat?sessions=one' })
    expect(readerProps().earlier).toMatchObject({ id: 'one' })
    await act(async () => readerProps().close())
    expect(search).toBe('?sessions=')
    await click('Close')
    expect(search).toBe('')
    expect(dialog()).toBeNull()
  })

  it('shows what was said in a chat its name doesn’t match, and finds it there once opened', async () => {
    mocks.hits = new Map([['one', { sessionId: 'one', author: 'you', snippet: 'Ask about the visa', matches: [{ start: 14, end: 18 }], count: 1 }]])
    await open()
    const field = document.querySelector<HTMLInputElement>('[type="search"]')!
    await type(field, 'visa')
    expect(document.querySelector('[aria-label="Messages in earlier chats"]')?.textContent).toContain('You: Ask about the visa')
    // Return opens the first result.
    await key(field, 'Enter')
    expect(readerProps()).toMatchObject({ earlier: { id: 'one' }, find: 'visa' })
    await act(async () => readerProps().close())
    expect(document.querySelector<HTMLInputElement>('[type="search"]')!.value).toBe('visa')
    await act(async () => readerProps().onUseContext('some words'))
    await settle()
    expect(mocks.showContinueSession.mock.calls[0].slice(4)).toMatchObject([{ id: 'one' }, 'some words'])
    expect(dialog()).toBeNull()
  })

  it('reads the index only once when the browser has no earlier chats', async () => {
    mocks.list.mockResolvedValue([entry('now', { current: true })])
    await open({ empty: true })
    await settle()
    expect(mocks.list).toHaveBeenCalledOnce()
  })

  it('says when the list stops at the most recent chats', async () => {
    await open()
    expect(dialog()?.textContent).not.toContain('most recent sessions')
    await act(async () => draw('/again'))
    mocks.list.mockResolvedValue(Array.from({ length: 500 }, (_, index) => entry(`${index}`, { current: index === 0 })))
    await open()
    expect(dialog()?.textContent).toContain('Only the 500 most recent sessions')
  })

  it('keeps showing this browser’s chats when the gateway can’t list them, and tries again', async () => {
    mocks.list.mockRejectedValueOnce(new Error('Not reachable.'))
    await open()
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('Not reachable.')
    expect(dialog()?.textContent).toContain('Kept here')
    await click('Try Again')
    expect(document.querySelector('[role="alert"]')).toBeNull()
    expect(dialog()?.textContent).toContain('رحلة')
    // The gateway's list holds the kept chats itself, perhaps under a newer ID.
    expect(dialog()?.textContent).not.toContain('Kept here')
  })

  it('says when it’s offline', async () => {
    await open({ offline: true })
    expect(dialog()?.textContent).toContain('You’re offline.')
  })

  it('archives a chat out of the list and restores it from Archived', async () => {
    await open()
    await choose('رحلة', 'Archive')
    expect(labels.get('scout', 'one')).toMatchObject({ archived: true })
    expect(dialog()?.textContent).not.toContain('رحلة')
    await click('Show archived')
    await choose('رحلة', 'Restore')
    expect(labels.get('scout', 'one')).toEqual({})
  })

  it('renames in place, and Escape leaves the name and the dialog alone', async () => {
    await open()
    await choose('رحلة', 'Rename')
    const field = () => document.querySelector<HTMLInputElement>('[aria-label="Session name"]')
    expect(document.activeElement).toBe(field())
    await type(field()!, 'Lost')
    await key(field()!, 'Escape')
    await settle()
    expect(field()).toBeNull()
    expect(dialog()?.textContent).toContain('رحلة')
    expect(document.activeElement).toBe(button('More for رحلة'))
    await choose('رحلة', 'Rename')
    await type(field()!, 'Trip')
    await click('Save')
    expect(labels.get('scout', 'one')).toMatchObject({ name: 'Trip' })
  })

  it('hands New Chat to its confirmation, and turns it off with the reason while the Bot works', async () => {
    await open()
    await click('New Chat')
    await settle()
    expect(mocks.askNewChat).toHaveBeenCalledOnce()
    expect(dialog()).toBeNull()
    await open({ running: true })
    expect(button('New Chat').getAttribute('aria-disabled')).toBe('true')
    await click('New Chat')
    expect(mocks.askNewChat).toHaveBeenCalledOnce()
    expect(document.querySelector('[role="status"]')?.textContent).toContain('Scout is still working.')
  })

  it('closes, gives focus back to what opened it, then continues the chosen chat', async () => {
    const opener = document.body.appendChild(document.createElement('button'))
    opener.focus()
    await open()
    let focused: Element | null = null
    let shown: Element | null = document.body
    mocks.showContinueSession.mockImplementation(() => {
      focused = document.activeElement
      shown = dialog()
    })
    await choose('رحلة', 'Continue in Current Chat')
    expect(mocks.showContinueSession.mock.calls[0][4]).toMatchObject({ id: 'one' })
    expect(shown).toBeNull()
    expect(focused).toBe(opener)
  })
})
