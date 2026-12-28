// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ChatHeader } from '@/features/shell/ChatHeader'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

const mocks = vi.hoisted(() => ({ exportChat: vi.fn(), openWindow: vi.fn(), copyLink: vi.fn(), openScreen: vi.fn(), setTerminalShown: vi.fn(), thread: { isCatchingUp: false, phase: 'ready' } }))
vi.mock('@/components/avatar/AgentAvatar', () => ({ ContactAvatar: () => null }))
vi.mock('@/features/shell/ShellContext', () => ({ useShell: () => ({ isPhone: false, terminalShown: false, setTerminalShown: mocks.setTerminalShown }) }))
vi.mock('@/features/shell/navigation', () => ({ useShellNavigation: () => ({ openScreen: mocks.openScreen, toggleDetails: vi.fn() }) }))
vi.mock('@/features/shell/useShortcuts', () => ({ useShortcut: () => undefined }))
vi.mock('@/features/shell/LinkNotes', () => ({ LinkNoteLine: () => null, useDelayedNote: () => null }))
vi.mock('@/features/shell/chatLinks', () => ({
  chatLinkEntries: () => [
    { kind: 'item', label: 'Open in New Window', onSelect: mocks.openWindow },
    { kind: 'item', label: 'Copy Link', onSelect: mocks.copyLink }
  ]
}))
vi.mock('@/features/sessions/Sessions', () => ({ showSessions: vi.fn() }))
vi.mock('@/features/thread/ChatOutline', () => ({ showChatOutline: vi.fn() }))
vi.mock('@/features/thread/chatFinder', () => ({ useLoadedFinder: () => ({}) }))
vi.mock('@/features/thread/chatMore', () => ({ useChatMoreEntries: () => () => [] }))
vi.mock('@/features/thread/ExportChatSheet', () => ({ askExportChat: mocks.exportChat }))
vi.mock('@/features/thread/NewChat', () => ({ askNewChat: vi.fn() }))
vi.mock('@/features/screen/ScreenView', () => ({ useScreenButtons: () => ({ browser: { working: true }, computer: { working: false } }) }))
vi.mock('@/features/terminal/TerminalDrawer', () => ({ useTerminalButton: () => ({ working: false }) }))
vi.mock('@/model/react', () => ({ useThread: (id: string | null) => (id ? mocks.thread : null) }))

const gateway = { id: 'demo', isDemo: true, linkState: 'online' } as unknown as GatewayModel
const contact = (kind: 'agent' | 'room') => ({ id: 'atlas', name: 'Atlas', kind, memberIds: [] }) as unknown as Contact

describe('ChatHeader', () => {
  let host: HTMLDivElement
  let root: Root
  const show = (kind: 'agent' | 'room') =>
    act(() =>
      root.render(
        <TooltipProvider>
          <ChatHeader gateway={gateway} contact={contact(kind)} members={[]} panelShown={false} />
        </TooltipProvider>
      )
    )
  const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
  const openShare = () => act(() => button('Share')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    Element.prototype.scrollIntoView ??= () => undefined
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
  })

  it('keeps every tool reachable by name, and marks the one in use so it stays in sight', () => {
    show('agent')
    for (const label of ['Sessions', 'Go To', 'Atlas’s Browser', 'Atlas’s Computer', 'Atlas’s Terminal', 'Share']) expect(button(label), label).not.toBeNull()
    expect(button('Atlas’s Browser')!.hasAttribute('data-working')).toBe(true)
    expect(button('Atlas’s Computer')!.hasAttribute('data-working')).toBe(false)
    act(() => button('Atlas’s Terminal')!.click())
    expect(mocks.setTerminalShown).toHaveBeenCalledWith(true)
  })

  it('shares only by link, window or export', () => {
    show('agent')
    openShare()
    expect(items().map((item) => item.textContent)).toEqual(['Open in New Window', 'Copy Link', 'Export Chat…'])
    act(() => items()[2].click())
    expect(mocks.exportChat).toHaveBeenCalledOnce()
  })

  it('has no export or tools for a room', () => {
    show('room')
    expect(button('Atlas’s Terminal')).toBeNull()
    openShare()
    expect(items().map((item) => item.textContent)).toEqual(['Open in New Window', 'Copy Link'])
  })
})
