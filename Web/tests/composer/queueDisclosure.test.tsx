// @vitest-environment jsdom
/** The queue as its popover shows it: what each group says, and buttons that explain why they can't act. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { QueuedMessages } from '@/features/composer/QueuedMessages'
import type { ChatThread } from '@/model/chat/ChatThread'
import { queuedMessage, type QueuedMessage } from '@/model/chat/queuedMessage'

const file = { kind: 'file', path: '/tmp/policy.md', name: 'policy.md' } as unknown as NonNullable<QueuedMessage['files']>[number]

describe('the queue’s panel', () => {
  let host: HTMLDivElement
  let root: Root
  const removeQueued = vi.fn()
  const sendNow = vi.fn()
  const resumeQueue = vi.fn()

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  const show = (queuedOnGateway: QueuedMessage[], canSend = true) => {
    const thread = {
      queuedOnGateway,
      canSend,
      isAttached: canSend,
      state: { isRunning: true },
      isHeldByStop: () => false,
      canSendNow: (item: QueuedMessage) => canSend && !item.files?.length,
      removeQueued,
      sendNow,
      resumeQueue
    } as unknown as ChatThread
    act(() => root.render(<TooltipProvider><QueuedMessages thread={thread} /></TooltipProvider>))
  }
  const buttons = (name: string) => [...host.querySelectorAll<HTMLButtonElement>(`button[aria-label="${name}"]`)]
  const sent = (id: string, fields: Partial<QueuedMessage> = {}) => queuedMessage(id, `Message ${id}`, { admissionId: id, ...fields })

  it('sends one with words, and says why one with files can’t go yet', () => {
    show([sent('a'), sent('b', { files: [file] })])
    const [words, withFile] = buttons('Send Now')
    act(() => words!.click())
    expect(sendNow).toHaveBeenCalledTimes(1)

    expect(withFile!.getAttribute('aria-disabled')).toBe('true')
    act(() => withFile!.click())
    expect(sendNow).toHaveBeenCalledTimes(1)
    expect(host.querySelectorAll('li')[1]!.textContent).toContain('a running reply can’t take files')
  })

  it('keeps Resume from acting until the chat is back, while a held message can still be removed', () => {
    show([sent('a', { isHeld: true })], false)
    act(() => buttons('Resume the held messages')[0]!.click())
    expect(resumeQueue).not.toHaveBeenCalled()
    act(() => buttons('Remove')[0]!.click())
    expect(removeQueued).toHaveBeenCalledTimes(1)

    show([sent('a', { isHeld: true })])
    act(() => buttons('Resume the held messages')[0]!.click())
    expect(resumeQueue).toHaveBeenCalledTimes(1)
  })

  it('moves focus to the next message when the one you were on leaves', () => {
    show([sent('a'), sent('b')])
    act(() => buttons('Remove')[0]!.focus())
    show([sent('b')])
    expect(document.activeElement).toBe(buttons('Remove')[0])
  })
})
