// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AppsHub } from '@/features/apps/AppsHub'
import { type Connector, ConnectorList } from '@/model/apps/ConnectorList'
import { makeServer } from '@/model/apps/mcpServer'
import { MCPServerList } from '@/model/apps/MCPServerList'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })

let page: HTMLElement
let root: Root
beforeEach(() => {
  page = document.body.appendChild(document.createElement('div'))
  root = createRoot(page)
})
afterEach(async () => {
  await act(async () => root.unmount())
  document.body.replaceChildren()
})

const offer = (index: number, category?: string): Connector => ({ slug: `app${index}`, name: `App ${index}`, category, isConnected: false, accountIds: [] })

async function show(connectors: Connector[], { online = true, phase = 'ready' as ConnectorList['phase'], query = '' } = {}) {
  const accounts = new ConnectorList('default', () => null)
  accounts.connectors = connectors
  accounts.phase = phase
  const apps = new MCPServerList('default', { http: () => null, rpc: () => null, sessionId: () => null, isUnencrypted: () => false })
  apps.servers = [makeServer({ name: 'docs', url: 'https://mcp.example.com/mcp' })]
  apps.phase = 'ready'
  await act(async () => root.render(<TooltipProvider><AppsHub accounts={accounts} apps={apps} botName="Atlas" online={online} initialQuery={query} /></TooltipProvider>))
  return { accounts, apps }
}
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name)
const connects = () => [...page.querySelectorAll('button[aria-label^="Connect "]')].length

it('shows a few of each kind, all of one on demand, and one kind alone', async () => {
  await show([...Array.from({ length: 6 }, (_, index) => offer(index, 'email')), offer(10, 'files')])
  expect(connects()).toBe(5)
  await act(async () => button('Show all 6 in Email')!.click())
  expect(connects()).toBe(7)
  await act(async () => button('Files')!.click())
  expect(button('Files')!.getAttribute('aria-pressed')).toBe('true')
  expect(connects()).toBe(1)
})

it('searches what the Bot has and could have, and clears a search with no matches', async () => {
  await show([offer(1), offer(2)], { query: 'nothing here' })
  expect(page.textContent).toContain('No apps match “nothing here”.')
  await act(async () => button('Clear Search')!.click())
  expect(button('Docs app details')).toBeDefined()
  expect(connects()).toBe(2)
})

it('keeps the apps in view offline, but out of reach', async () => {
  await show([offer(1)], { online: false })
  expect(button('Connect App 1')!.closest('[inert]')).not.toBeNull()
  expect(page.querySelector('[role=searchbox]')!.closest('[inert]')).toBeNull()
})

it('says why there are no accounts, and still offers to add a server', async () => {
  await show([], { phase: 'unavailable' })
  expect(page.textContent).toContain('They need a Nous Portal sign-in')
  await act(async () => [...page.querySelectorAll<HTMLButtonElement>('[data-tile]')].at(-1)!.click())
  expect(document.querySelector('[role=dialog]')?.textContent).toContain('Web address')
})

it('asks the gateway again after a failed load', async () => {
  const { accounts } = await show([], { phase: 'failed' })
  const refresh = vi.spyOn(accounts, 'refresh').mockResolvedValue()
  await act(async () => button('Try Again')!.click())
  expect(refresh).toHaveBeenCalledOnce()
})
