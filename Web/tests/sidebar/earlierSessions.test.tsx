// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeDemoGateway } from '@/demo'
import { type ShellUI, ShellProvider } from '@/features/shell/ShellContext'
import { CommandPalette } from '@/features/sidebar/CommandPalette'
import { earlierSessionLimit, findEarlierSessions } from '@/features/sidebar/EarlierSessionsSearch'
import type { AppModel } from '@/model/AppModel'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { EarlierChat } from '@/model/chat/earlierChat'
import { sessionLabels } from '@/model/chat/sessionLabels'
import { AppProvider } from '@/model/react'

// The Bot's tools bring the screen viewer, which needs a real page.
vi.mock('@/features/shell/ChatTools', () => ({ useTools: () => [] }))

// The theme asks for it as it's imported, and jsdom has none.
vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

const chat = (id: string, preview: string | null, day = 1): EarlierChat => ({ id, preview, endedAt: Date.UTC(2026, 10, day, 12), startedAt: null })

function demo() {
  const gateway = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
  gateway.start()
  const bots = gateway.sidebarContacts.filter((contact) => contact.kind === 'agent')
  const other = bots.find((contact) => contact.id !== 'atlas')!
  const find = (query: string) => findEarlierSessions(gateway, gateway.sidebarContacts, query)
  const ids = (query: string) => find(query).hits.map((hit) => hit.chat.id)
  return { gateway, other, find, ids }
}

describe('finding earlier chats', () => {
  it('finds any Bot’s by last message or by the name you gave it', () => {
    const { gateway, other, ids } = demo()
    chatKeeps(gateway).setEarlier('atlas', [chat('a', 'Zebra crossing plan')])
    chatKeeps(gateway).setEarlier(other.id, [chat('b', 'Something else', 2)])
    sessionLabels(gateway).set(other.id, 'b', { name: 'Zebra budget' })
    expect(ids('zebra')).toEqual(['b', 'a'])
    expect(ids('something')).toEqual(['b'])
    expect(ids('zebra nowhere')).toEqual([])
    expect(ids('  ')).toEqual([])
  })

  it('narrows by the Bot’s name, which alone finds none', () => {
    const { gateway, other, ids } = demo()
    chatKeeps(gateway).setEarlier('atlas', [chat('a', 'Zebra plan')])
    chatKeeps(gateway).setEarlier(other.id, [chat('b', 'Zebra plan')])
    expect(ids('atlas zebra')).toEqual(['a'])
    expect(ids('atlas')).toEqual([])
  })

  it('matches Arabic typed without its exact letters', () => {
    const { gateway, ids } = demo()
    chatKeeps(gateway).setEarlier('atlas', [chat('a', 'خطة الميزانية الأولى')])
    expect(ids('الميزانيه الاولي')).toEqual(['a'])
  })

  it('caps the list, pinned first and archived last, and counts the rest', () => {
    const { gateway, find } = demo()
    chatKeeps(gateway).setEarlier('atlas', Array.from({ length: 9 }, (_, index) => chat(`c${index}`, 'Zebra', index + 1)))
    sessionLabels(gateway).set('atlas', 'c0', { pinned: true })
    sessionLabels(gateway).set('atlas', 'c8', { archived: true })
    const { hits, total } = find('zebra')
    expect(total).toBe(9)
    expect(hits).toHaveLength(earlierSessionLimit)
    expect(hits.map((hit) => hit.chat.id)).toEqual(['c0', 'c7', 'c6', 'c5', 'c4', 'c3'])
  })

  it('leaves out the chat in use and entries it can’t read', () => {
    const { gateway, ids } = demo()
    gateway.thread('atlas').storedSessionId = 'live'
    const broken = [null, { id: '', preview: 'Zebra', endedAt: 1 }, { id: 'x', preview: 7, endedAt: 1 }, { id: 'y', preview: 'Zebra' }] as unknown as EarlierChat[]
    chatKeeps(gateway).setEarlier('atlas', [chat('live', 'Zebra'), ...broken, chat('a', 'Zebra')])
    expect(ids('zebra')).toEqual(['a'])
  })
})

describe('in the palette', () => {
  let root: Root
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    Element.prototype.scrollIntoView = () => undefined
    root = createRoot(document.body.appendChild(document.createElement('div')))
  })
  afterEach(() => {
    act(() => root.unmount())
    document.body.replaceChildren()
    vi.unstubAllGlobals()
  })

  it('lists them without a request, keeps the actions, and opens the one chosen read-only', async () => {
    const { gateway } = demo()
    chatKeeps(gateway).setEarlier('atlas', [chat('a', 'ملاحظات theme'), chat('b', 'Other', 2)])
    sessionLabels(gateway).set('atlas', 'a', { name: 'خطة theme' })
    const request = vi.fn(() => Promise.reject(new Error('no network')))
    vi.stubGlobal('fetch', request)
    const showDialog = vi.fn<ShellUI['showDialog']>()
    const setPalette = vi.fn()
    const shell = { palette: true, setPalette, showDialog, isPhone: false, isRail: false, calling: null } as unknown as ShellUI
    const app = { signedIn: [], gatewaysWithNews: new Set(), canAddGateway: false, active: gateway, subscribe: () => () => undefined, snapshot: () => 0, gateway: () => gateway, model: () => gateway } as unknown as AppModel
    const page = (children: React.ReactNode) => (
      <MemoryRouter>
        <AppProvider app={app}>
          <ShellProvider value={shell}>{children}</ShellProvider>
        </AppProvider>
      </MemoryRouter>
    )
    await act(async () => root.render(page(<CommandPalette app={app} gateway={gateway} numbers={new Map()} />)))
    const input = document.querySelector('input')!
    for (const typed of ['t', 'th', 'theme']) {
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, typed)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    expect(request).not.toHaveBeenCalled()
    expect(document.body.textContent).toContain('Theme: Dark')
    const items = [...document.querySelectorAll<HTMLElement>('[data-value^="earlier:"]')]
    expect(items.map((item) => item.dataset.value)).toEqual(['earlier:atlas:a'])
    expect(items[0].textContent).toContain('Atlas')
    expect(items[0].querySelector('[dir="rtl"]')?.textContent).toBe('خطة theme')
    act(() => items[0].click())
    expect(setPalette).toHaveBeenCalledWith(false)
    expect(showDialog).toHaveBeenCalledOnce()
    const reader = showDialog.mock.calls[0][0](() => undefined)
    expect(reader).toMatchObject({ props: { earlier: { id: 'a' }, contact: { id: 'atlas' } } })
  })
})
