// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { sessionLabels } from '@/model/chat/sessionLabels'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'

const mocks = vi.hoisted(() => ({ list: vi.fn(), showSessions: vi.fn(), askNewChat: vi.fn(), showEarlierChat: vi.fn(), shell: {}, thread: null as unknown }))
vi.mock('@/model/chat/sessionCatalog', () => ({ readSessionList: mocks.list, sessionListLimit: 500 }))
vi.mock('@/features/sessions/Sessions', () => ({ showSessions: mocks.showSessions }))
vi.mock('@/features/thread/NewChat', () => ({ askNewChat: mocks.askNewChat, showEarlierChat: mocks.showEarlierChat }))
vi.mock('@/features/shell/ShellContext', () => ({ useShell: () => mocks.shell }))
vi.mock('@/model/react', () => ({ useThread: () => mocks.thread }))
import { profileSectionExtensions } from '@/features/profile/extensions'
import '@/features/profile/EarlierChatsSection'

const contact = { id: 'scout', name: 'Scout', kind: 'agent' } as Contact
const chat = (id: string, day: number) => ({ id, endedAt: new Date(2026, 10, day).getTime(), startedAt: null, preview: `Chat ${id}` })
let root: Root
let gateway: GatewayModel

function render(options: { running?: boolean } = {}) {
  mocks.thread = {
    contactId: 'scout',
    storedSessionId: 'now',
    phase: 'ready',
    isAttached: true,
    state: { isRunning: options.running ?? false },
    queue: []
  } as unknown as ChatThread
  const section = profileSectionExtensions().find((found) => found.id === 'earlier-chats')!
  act(() => root.render(section.render({ gateway, contact } as Parameters<typeof section.render>[0])))
}
const buttons = () => [...document.querySelectorAll('button')]
const button = (name: string) => buttons().find((found) => found.textContent?.includes(name))!
const previews = () => buttons().filter((found) => found.getAttribute('aria-description') === 'Opens it read-only').map((found) => found.querySelector('[dir]')?.textContent)

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.clearAllMocks()
  gateway = Object.assign(new Observable(), { id: 'gw', isDemo: true, onlineLink: null, events: { on: () => undefined } }) as unknown as GatewayModel
  root = createRoot(document.body.appendChild(document.createElement('div')))
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

it('opens every session from a Bot with no earlier chats, without reading the list first', () => {
  render()
  act(() => button('All Sessions…').click())
  expect(mocks.showSessions).toHaveBeenCalledExactlyOnceWith(mocks.shell, gateway, contact, mocks.thread)
  expect(mocks.list).not.toHaveBeenCalled()
})

it('previews three chats, pinned then newest, each once and without the current one', () => {
  chatKeeps(gateway).setEarlier('scout', [chat('b', 3), chat('now', 9), chat('d', 5), chat('c', 4), chat('d', 5), chat('a', 2)])
  sessionLabels(gateway).set('scout', 'a', { pinned: true })
  render()
  expect(previews()).toEqual(['Chat a', 'Chat d', 'Chat c'])
  expect(button('Chat a').querySelector('[aria-label="Pinned"]')).not.toBeNull()
  act(() => button('Chat d').click())
  expect(mocks.showEarlierChat.mock.calls[0][3]).toMatchObject({ id: 'd' })
})

it('follows a new name, Arabic included, and hides a chat once it is archived', () => {
  chatKeeps(gateway).setEarlier('scout', [chat('a', 2), chat('b', 1)])
  render()
  act(() => sessionLabels(gateway).set('scout', 'a', { name: 'خطة السفر' }))
  expect(previews()).toEqual(['خطة السفر', 'Chat b'])
  expect(button('خطة السفر').querySelector('[dir="rtl"]')?.textContent).toBe('خطة السفر')
  act(() => sessionLabels(gateway).set('scout', 'a', { archived: true }))
  expect(previews()).toEqual(['Chat b'])
})

it('says why New Chat can’t start, and still opens the sessions', () => {
  render({ running: true })
  expect(button('New Chat…').disabled).toBe(true)
  expect(document.body.textContent).toContain('Scout is still working.')
  expect(button('All Sessions…').disabled).toBe(false)
})
