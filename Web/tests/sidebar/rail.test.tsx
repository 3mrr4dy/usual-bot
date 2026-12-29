// @vitest-environment jsdom
/** The rail and the list, as rendered (src/features/sidebar/Sidebar.tsx). */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { makeDemoGateway } from '@/demo'
import { type ShellUI, ShellProvider } from '@/features/shell/ShellContext'
import type { UpdateWatch } from '@/features/shell/updates'
import { Sidebar } from '@/features/sidebar/Sidebar'
import type { AppModel } from '@/model/AppModel'
import { AppProvider } from '@/model/react'

vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia
})

let root: Root
let page: HTMLElement
const setPalette = vi.fn()

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no network')))
  page = document.body.appendChild(document.createElement('div'))
  root = createRoot(page)
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
  vi.unstubAllGlobals()
  setPalette.mockReset()
})

async function show(startsRail: boolean, canLeaveRail = true) {
  const gateway = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true }, Date.now(), new URLSearchParams())
  gateway.start()
  const observable = { subscribe: () => () => undefined, snapshot: () => 0 }
  const app = { ...observable, gateways: [], signedIn: [], gatewaysWithNews: new Set(), canAddGateway: false, active: gateway, gateway: () => gateway, model: () => gateway } as unknown as AppModel
  const watch = { ...observable, isStale: false, update: null } as unknown as UpdateWatch
  const render = async (rail: boolean) => {
    const shell = { setPalette, toggleSidebar: () => void render(!rail), isPhone: false, isRail: rail } as unknown as ShellUI
    const size = { width: rail ? 87 : 280, isRail: rail, canLeaveRail: rail && canLeaveRail, drag() {}, settle() {} }
    root.render(
      <MemoryRouter>
        <AppProvider app={app}>
          <TooltipProvider>
            <ShellProvider value={shell}>
              <Sidebar app={app} gateway={gateway} watch={watch} size={size} selected="atlas" numbers={new Map()} numberKey="⌥" />
            </ShellProvider>
          </TooltipProvider>
        </AppProvider>
      </MemoryRouter>
    )
  }
  await act(() => render(startsRail))
}
const button = (name: string) => page.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)
const footer = () => [...page.querySelectorAll('footer button')].map((item) => item.getAttribute('aria-label'))

it('keeps only expand and account on the rail and moves Search into the account menu', async () => {
  await show(true)
  expect(footer()).toEqual(['Expand Sidebar', 'Gateway Work, Connected'])
  await open(button('Gateway Work, Connected')!)
  const search = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) => item.textContent?.startsWith('Search'))
  await act(async () => search!.click())
  expect(setPalette).toHaveBeenCalledWith(true)
})

const open = (trigger: HTMLElement) => act(async () => void trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
const items = () => [...document.querySelectorAll('[role^="menuitem"]')].map((item) => item.textContent ?? '')

it('keeps every page a button away in the rail, even one that can’t expand', async () => {
  await show(true, false)
  expect(footer()).toEqual(['Gateway Work, Connected'])
  await open(button('Gateway Work, Connected')!)
  expect(items()).toContain('New Bot or Room')
  expect(items()).toContain('Apps')
  const more = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) => item.textContent === 'More')
  await open(more!)
  expect(items().map((text) => /^(Library|Routines|Plugins|Waiting on you)/.exec(text)?.[0])).toEqual(expect.arrayContaining(['Library', 'Routines', 'Plugins', 'Waiting on you']))
})

it('has Settings in the rail’s gateway menu', async () => {
  await show(true)
  await open(button('Gateway Work, Connected')!)
  expect(items().some((text) => text.startsWith('Settings'))).toBe(true)
})

it('keeps the focus on the toggle, and one chat selected, across both', async () => {
  await show(false)
  const selected = () => [...page.querySelectorAll('[data-selection-plate]')].map((plate) => plate.closest('[data-contact-id]')?.getAttribute('data-contact-id'))
  expect(selected()).toEqual(['atlas'])
  await act(async () => button('Collapse Sidebar')!.click())
  expect(document.activeElement).toBe(button('Expand Sidebar'))
  expect(selected()).toEqual(['atlas'])
  await act(async () => button('Expand Sidebar')!.click())
  expect(document.activeElement).toBe(button('Collapse Sidebar'))
})
