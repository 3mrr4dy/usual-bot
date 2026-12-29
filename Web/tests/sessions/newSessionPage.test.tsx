// @vitest-environment jsdom
/** New session as the page does it: buttons, keys, tabs, Back and a phone, on the demo gateway. The conversation itself is left out. */
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { BrowserRouter, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { makeDemoGateway } from '@/demo'
import { parseRoute } from '@/features/shell/routes'
import { type ShellUI, ShellProvider } from '@/features/shell/ShellContext'
import type { UpdateWatch } from '@/features/shell/updates'
import { ModeSwitch, Workspace } from '@/features/sessionWorkspace/Workspace'
import { sessionTabsOf } from '@/features/sessionWorkspace/sessionTabs'
import type { AppModel } from '@/model/AppModel'
import { workspaceOf } from '@/model/chat/workspace'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { AppProvider } from '@/model/react'

vi.hoisted(() => {
  window.matchMedia = ((query: string) => ({ matches: query === '(pointer: fine)', addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})
vi.mock('@/features/thread/ThreadPane', () => ({ ThreadPane: ({ contactId }: { contactId: string }) => <div data-thread={contactId} /> }))
vi.mock('@/features/sessionWorkspace/SessionFooter', () => ({ SessionFooter: () => null }))

let root: Root
let page: HTMLElement
let gateway: GatewayModel
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no network')))
  // Slides end at once.
  Element.prototype.animate = function () {
    const animation = { cancel() {}, onfinish: null as (() => void) | null }
    queueMicrotask(() => act(() => animation.onfinish?.()))
    return animation as unknown as Animation
  }
  window.history.replaceState(null, '', '/g/demo-work/sessions')
  gateway = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
  gateway.start()
  page = document.body.appendChild(document.createElement('div'))
})
afterEach(() => {
  act(() => root.unmount())
  gateway.stop()
  document.body.replaceChildren()
  localStorage.clear()
  vi.unstubAllGlobals()
})

async function show(phone = false) {
  const observable = { subscribe: () => () => undefined, snapshot: () => 0 }
  const app = { ...observable, gateways: [], active: gateway } as unknown as AppModel
  const watch = { ...observable, isStale: false, update: null } as unknown as UpdateWatch
  function At() {
    const route = parseRoute(useLocation().pathname)
    return route.kind === 'workspace' ? <Workspace gateway={gateway} selected={route.session} phone={phone} watch={watch} /> : <ModeSwitch gateway={gateway} phone={phone} />
  }
  root = createRoot(page)
  await act(async () => root.render(
    <BrowserRouter><AppProvider app={app}><TooltipProvider><ShellProvider value={{ showDialog() {}, isPhone: phone } as unknown as ShellUI}><At /></ShellProvider></TooltipProvider></AppProvider></BrowserRouter>
  ))
}
const button = (name: string) => page.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
const click = (name: string) => act(async () => button(name).click())
const box = () => page.querySelector<HTMLTextAreaElement>('textarea[aria-label="First message"]')
const open = () => page.querySelector<HTMLElement>('[data-thread]')?.dataset.thread
const tabs = () => [...page.querySelectorAll('[data-session-tab]')].map((tab) => tab.textContent)
const type = (text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(box(), text)
  box()!.dispatchEvent(new Event('input', { bubbles: true }))
})
const enter = () => act(async () => void box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })))
const back = () => act(async () => {
  const moved = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }))
  window.history.back()
  await moved
})
const made = () => workspaceOf(gateway).rows.length
async function send(text: string) {
  await type(text)
  await enter()
}

it('opens one page however often it is asked for, ready to type, and makes nothing', async () => {
  await show()
  const before = window.history.length
  const kept = localStorage.length
  for (let press = 0; press < 5; press++) await click('New session')
  expect([made(), sessionTabsOf(gateway).ids, tabs(), open()]).toEqual([0, [], [], undefined])
  expect([window.history.length, localStorage.length]).toEqual([before, kept])
  expect(document.activeElement).toBe(box())
  expect(button('Send first message').getAttribute('aria-disabled')).toBe('true')
  await click('Send first message')
  await send('  \n ')
  expect([made(), window.location.pathname]).toEqual([0, '/g/demo-work/sessions'])
})

it('makes one session from two Enters, and New session after it keeps that tab and its own draft', async () => {
  await show()
  await click('New session')
  await type('خطة السفر')
  await act(async () => {
    for (let press = 0; press < 2; press++) box()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  })
  const [first] = workspaceOf(gateway).rows
  expect([made(), open()]).toEqual([1, 'session:' + first.id])
  for (let press = 0; press < 3; press++) await click('New session')
  expect([made(), sessionTabsOf(gateway).ids, tabs()]).toEqual([1, [first.id], [first.title, 'New tab']])
  await type('Half a thought')
  // To the session and back, by the tab, by Back and by the button.
  await act(async () => page.querySelector<HTMLElement>(`[data-session-tab="${first.id}"]`)!.click())
  expect(open()).toBe('session:' + first.id)
  await back()
  expect([box()?.value, tabs().at(-1)]).toEqual(['Half a thought', 'New tab'])
  await click('Close tab: New tab')
  expect(open()).toBe('session:' + first.id)
  await click('New session')
  expect(box()?.value).toBe('Half a thought')
  await enter()
  expect([made(), sessionTabsOf(gateway).ids.length]).toEqual([2, 2])
})

it('finds the page as it was after a reload, and after a look at Bots', async () => {
  await show()
  await click('New session')
  await send('First')
  await click('New session')
  await type('Unsent')
  act(() => root.unmount())
  await show()
  expect([box()?.value, tabs().at(-1), made()]).toEqual(['Unsent', 'New tab', 1])
  await click('Bots')
  await click('Sessions')
  expect([box()?.value, tabs().at(-1), made()]).toEqual(['Unsent', 'New tab', 1])
})

it('stays where you went while it starts, and sends all the same', async () => {
  await show()
  await click('New session')
  await send('First')
  const first = open()
  await click('New session')
  await type('Second')
  const space = workspaceOf(gateway)
  const create = space.create.bind(space)
  let go!: () => void
  vi.spyOn(space, 'create').mockImplementation(async (...given) => {
    await new Promise<void>((resolve) => { go = resolve })
    return create(...given)
  })
  await enter()
  await act(async () => page.querySelector<HTMLElement>('[data-session-tab]')!.click())
  await act(async () => go())
  expect([open(), made()]).toEqual([first, 2])
  await click('New session')
  expect(box()?.value).toBe('')
})

it('is a page of its own on a phone, which Back leaves with the draft kept', async () => {
  await show(true)
  expect(box()).toBeNull()
  for (let press = 0; press < 3; press++) await click('New session')
  expect([made(), box() !== null]).toEqual([0, true])
  await type('على الموبايل')
  await click('Back to sessions')
  await vi.waitFor(() => expect(box()).toBeNull())
  await click('New session')
  expect(box()?.value).toBe('على الموبايل')
  await back()
  await vi.waitFor(() => expect(box()).toBeNull())
  await click('New session')
  await enter()
  expect([made(), open()]).toEqual([1, 'session:' + workspaceOf(gateway).rows[0].id])
  await back()
  await vi.waitFor(() => expect(open()).toBeUndefined())
  expect(box()).toBeNull()
})
