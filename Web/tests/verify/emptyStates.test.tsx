// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectionNotice, connectionNextText } from '@/features/composer/ConnectionNotice'
import { TooltipProvider } from '@/components/ui/tooltip'
import { OutboxBubbles } from '@/features/thread/OutboxBubbles'
import { errorWords } from '@/gateway/errors'
import { type LinkState, linkStripDelayMs } from '@/gateway/linkStatus'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'

// The message's own text is another module's; its imports need a real browser.
vi.mock('@/features/thread/MessageText', () => ({ PlainText: ({ text }: { text: string }) => text }))
vi.mock('@/features/sidebar/ChatMenu', () => ({ ChatContextMenu: ({ children }: { children: React.ReactNode }) => children }))

let host: HTMLDivElement
let root: Root
const button = (label: string) => [...host.querySelectorAll('button')].find((each) => each.textContent === label)

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('ConnectionNotice', () => {
  const lost = (change: Partial<LinkState> = {}): LinkState => ({ applies: true, hasNetwork: true, isOnline: false, offlineSince: Date.now() - linkStripDelayMs - 1, kind: 'offline', problem: errorWords.timedOut, ...change })
  const show = (state: LinkState, onRetry = vi.fn()) => act(() => root.render(<ConnectionNotice state={state} subject="Forge’s chat" asOf={null} onRetry={onRetry} />))

  it('retries only when asked', () => {
    const onRetry = vi.fn()
    show(lost(), onRetry)
    expect(onRetry).not.toHaveBeenCalled()
    act(() => button('Retry')!.click())
    expect(onRetry).toHaveBeenCalledOnce()
  })

  it('offers no Retry without a network, and says it comes back by itself', () => {
    show(lost({ hasNetwork: false }))
    expect(button('Retry')).toBeUndefined()
    expect(host.textContent).toContain('It reconnects once your network is back.')
  })

  it('doesn’t promise a retry when you have to sign in again', () => {
    expect(connectionNextText(lost({ problem: errorWords.signInRequired }))).toBe(errorWords.signInRequired)
  })
})

describe('an unsent message', () => {
  it('says why on one line with Retry, and keeps Edit and Delete in its menu', () => {
    const message = { id: 'm1', text: 'Hello', outbox: 'failed' } as unknown as QueuedMessage
    const thread = { outboxStatus: () => ({ kind: 'notSent', reason: 'The gateway refused it.' }), retryUnsent: vi.fn(), editUnsent: vi.fn(), deleteUnsent: vi.fn() }
    act(() => root.render(<TooltipProvider><OutboxBubbles thread={thread as unknown as ChatThread} messages={[message]} /></TooltipProvider>))
    const label = [...host.querySelectorAll('span')].find((each) => each.textContent === 'Not sent')!
    expect(label.className).toContain('whitespace-nowrap')
    expect(host.textContent).toContain('The gateway refused it.')
    expect(thread.retryUnsent).not.toHaveBeenCalled()
    act(() => button('Retry')!.click())
    expect(thread.retryUnsent).toHaveBeenCalledExactlyOnceWith(message)
    // Edit and Delete are behind ⋯, which opens on a press, as a menu does.
    for (const [name, action] of [['Edit', thread.editUnsent], ['Delete', thread.deleteUnsent]] as const) {
      act(() => host.querySelector('[aria-label="Unsent message actions"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
      expect(document.querySelector('[role="menu"]')?.textContent).toContain('The gateway refused it.')
      const entry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) => each.textContent === name)!
      act(() => entry.click())
      expect(action).toHaveBeenCalledExactlyOnceWith(message)
    }
  })
})
