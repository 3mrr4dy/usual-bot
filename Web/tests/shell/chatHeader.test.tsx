// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ChatHeader } from '@/features/shell/ChatHeader'
import { quietLink } from '@/gateway/linkStatus'
import { chatApproval } from '@/model/chat/approvalModes'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

const mocks = vi.hoisted(() => ({ exportChat: vi.fn(), openWindow: vi.fn(), copyLink: vi.fn(), showApprovals: vi.fn(), openScreen: vi.fn(), setTerminalShown: vi.fn(), shell: { isPhone: false }, pins: [] as { excerpt: string }[], goToPin: vi.fn(), thread: { isCatchingUp: false, phase: 'ready' } }))
vi.mock('@/components/avatar/AgentAvatar', () => ({ ContactAvatar: () => null }))
vi.mock('@/features/shell/ShellContext', () => ({ useShell: () => ({ ...mocks.shell, terminalShown: false, setTerminalShown: mocks.setTerminalShown }) }))
vi.mock('@/features/shell/navigation', () => ({ useShellNavigation: () => ({ openScreen: mocks.openScreen, toggleDetails: vi.fn() }) }))
vi.mock('@/features/shell/useShortcuts', () => ({ useShortcut: () => undefined }))
vi.mock('@/features/shell/LinkNotes', () => ({ LinkNoteLine: () => null, useDelayedNote: () => null }))
vi.mock('@/features/shell/chatLinks', () => ({
  chatLinkEntries: () => [
    { kind: 'item', label: 'Open in New Window', onSelect: mocks.openWindow },
    { kind: 'item', label: 'Copy Link', onSelect: mocks.copyLink }
  ]
}))
vi.mock('@/features/sessions/Sessions', () => ({ showSessions: vi.fn(), useSessionsOpening: vi.fn() }))
vi.mock('@/features/thread/ChatOutline', () => ({ showChatOutline: vi.fn() }))
vi.mock('@/features/thread/chatFinder', () => ({ useLoadedFinder: () => ({ goToPin: mocks.goToPin }) }))
const keeps = vi.hoisted(() => ({ subscribe: () => () => {}, version: 0, getSnapshot: () => 0 }))
vi.mock('@/model/chat/chatKeeps', () => ({ chatKeeps: () => ({ ...keeps, pins: () => mocks.pins, setPins: (_: string, next: { excerpt: string }[]) => (mocks.pins = next) }) }))
vi.mock('@/model/observable', async (original) => ({ ...(await original<object>()), useModel: (model: unknown) => model }))
vi.mock('@/features/thread/ApprovalSettings', () => ({ showApprovalSettings: mocks.showApprovals }))
vi.mock('@/features/thread/chatMore', () => ({ useChatMoreEntries: () => () => [] }))
vi.mock('@/features/thread/ExportChatSheet', () => ({ askExportChat: mocks.exportChat }))
vi.mock('@/features/thread/NewChat', () => ({ askNewChat: vi.fn() }))
vi.mock('@/features/screen/ScreenView', () => ({ useScreenButtons: () => ({ browser: { working: true }, computer: { working: false } }) }))
vi.mock('@/features/terminal/TerminalDrawer', () => ({ useTerminalButton: () => ({ working: false }) }))
vi.mock('@/model/react', () => ({ useThread: (id: string | null) => (id ? mocks.thread : null) }))

const gateway = { id: 'demo', isDemo: true, events: { on: () => {} }, linkState: quietLink } as unknown as GatewayModel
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
    mocks.shell.isPhone = false
    mocks.pins = []
    vi.unstubAllGlobals()
  })

  it('keeps every tool reachable by name, and marks the one in use', () => {
    show('agent')
    for (const label of ['Sessions', 'Go To', 'Atlas’s Browser', 'Atlas’s Computer', 'Atlas’s Terminal', 'Share']) expect(button(label), label).not.toBeNull()
    expect(button('Atlas’s Browser')!.getAttribute('aria-description')).toBe('In use')
    expect(button('Atlas’s Computer')!.hasAttribute('aria-description')).toBe(false)
    act(() => button('Atlas’s Terminal')!.click())
    expect(mocks.setTerminalShown).toHaveBeenCalledWith(true)
  })

  it('says when the Bot isn’t asking, and only then', async () => {
    const setting = chatApproval(gateway, contact('agent'))
    show('agent')
    expect(button('Atlas isn’t asking in this chat')).toBeNull()
    await setting.set('on')
    show('agent')
    act(() => button('Atlas isn’t asking in this chat')!.click())
    expect(mocks.showApprovals).toHaveBeenCalledWith(expect.anything(), gateway, 'atlas')
    show('room')
    expect(button('Atlas isn’t asking in this chat')).toBeNull()
    await setting.set('off')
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

  it('lists what’s pinned, newest first, shows one and unpins another', () => {
    mocks.pins = [{ excerpt: 'First' }, { excerpt: 'Second' }]
    show('agent')
    act(() => button('2 Pinned Messages')!.click())
    const rows = () => [...document.querySelectorAll('.pinned-row')]
    expect(rows().map((row) => row.textContent)).toEqual(['Second', 'First'])
    act(() => rows()[1].querySelector<HTMLButtonElement>('[aria-label="Unpin"]')!.click())
    expect(mocks.pins).toEqual([{ excerpt: 'Second' }])
    act(() => rows()[0].querySelector('button')!.click())
    expect(mocks.goToPin).toHaveBeenCalledWith({ excerpt: 'Second' })
    expect(rows()).toEqual([])
  })

  it('keeps a phone’s bar to Back, the name and one menu with the Bot’s tools in it', () => {
    mocks.shell.isPhone = true
    mocks.pins = [{ excerpt: 'First' }]
    show('agent')
    expect([...host.querySelectorAll('button')].map((one) => one.getAttribute('aria-label') ?? one.textContent)).toEqual(['Chats', 'Atlas', 'More'])
    expect(button('More')!.getAttribute('aria-description')).toBe('Browser in use')
    act(() => button('More')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    expect(items().map((item) => item.textContent)).toEqual(['View Profile', 'Voice Call', 'BrowserIn use', 'Computer', 'Pinned Messages…'])
  })
})
