// @vitest-environment jsdom
import { act, Fragment, type ReactNode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { snippetsKey, snippetsOf } from '@/features/snippets/snippetLibrary'
import { ItemView } from '@/features/thread/ItemView'
import { type MessageActions, MessageActionsContext } from '@/features/thread/messageActions'
import type { AppModel } from '@/model/AppModel'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'
import { AppProvider } from '@/model/react'

const shell = vi.hoisted(() => {
  // jsdom has none, and the theme reads it on import.
  window.matchMedia = () => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList
  return { isPhone: false, showDialog: vi.fn() }
})
vi.mock('@/features/shell/ShellContext', () => ({ useShell: () => shell }))

class FakeGateway extends Observable {
  readonly isDemo = false
  constructor(readonly id: string) {
    super()
  }
}
class FakeApp extends Observable {
  active: FakeGateway | null = new FakeGateway('one')
  use(gateway: FakeGateway | null) {
    this.active = gateway
    this.changed()
  }
}

const act_ = { reply: vi.fn(), edit: vi.fn(), retry: vi.fn(), undo: vi.fn(), quote: vi.fn(), react: vi.fn() }
const actions: MessageActions = {
  agentName: 'Bot',
  canReact: () => false,
  canEdit: () => false,
  canRetry: () => false,
  canRewind: () => false,
  rewindUnavailable: () => null,
  markUnread: null,
  ...act_
}

/** Draws what a row opened, as the shell does. */
function Dialogs({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<((close: () => void) => ReactNode) | null>(null)
  shell.showDialog.mockImplementation((render: (close: () => void) => ReactNode) => setShown(() => render))
  return (
    <>
      {children}
      <Fragment>{shown?.(() => setShown(null))}</Fragment>
    </>
  )
}

describe('Save as Prompt… on a message', () => {
  let root: Root
  let host: HTMLElement
  let app: FakeApp
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)))
  const show = async (content: Content) => {
    const item: TranscriptItem = { id: 1, content, rowId: null, reactions: [], date: null }
    await act(async () =>
      root.render(
        <AppProvider app={app as unknown as AppModel}>
          <TooltipProvider>
            <MessageActionsContext.Provider value={actions}>
              <Dialogs>
                <ItemView item={item} agentName="Bot" scope="chat" />
              </Dialogs>
            </MessageActionsContext.Provider>
          </TooltipProvider>
        </AppProvider>
      )
    )
  }
  const button = (name: string) => [...document.querySelectorAll<HTMLElement>('button')].find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name)!
  const click = async (element: HTMLElement) => {
    await act(async () => element.click())
    await settle()
  }
  const openMore = async () => {
    await act(async () => void button('More').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
    await settle()
  }
  const openContextMenu = async () => {
    await act(async () => void document.querySelector('article')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    await settle()
  }
  const entry = (name: string) => [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) => item.textContent === name)
  const textarea = () => document.querySelector('textarea')
  const type = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea(), value)
      textarea()!.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  const saved = () => snippetsOf(app.active as unknown as GatewayModel).items.map((item) => item.text)

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    Element.prototype.scrollIntoView = () => undefined
    window.localStorage.clear()
    app = new FakeApp()
    snippetsOf(app.active as unknown as GatewayModel).clear()
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it.each([
    ['the More menu', openMore],
    ['the context menu', openContextMenu]
  ])('saves the edited words from %s, only on Save', async (_, open) => {
    await show({ kind: 'user', text: 'لخص هذا' })
    await open()
    await click(entry('Save as Prompt…')!)
    expect(textarea()!.value).toBe('لخص هذا')
    await type('لخص هذا الملف')
    expect(saved()).toEqual([])
    await click(button('Save'))
    expect(saved()).toEqual(['لخص هذا الملف'])
    expect(textarea()).toBeNull()
    // Nothing else is stored, a draft included, and nothing is done to the chat.
    expect(Object.keys(window.localStorage)).toEqual([`usualbot.${snippetsKey('one')}`])
    for (const action of Object.values(act_)) expect(action).not.toHaveBeenCalled()
  })

  it('leaves out attachments and what the message quotes', async () => {
    await show({ kind: 'user', text: '> Bot: private words\n\nReview this\n\n@file:/Users/me/secret.txt' })
    await openMore()
    await click(entry('Save as Prompt…')!)
    expect(textarea()!.value).toBe('Review this')
  })

  it.each<[string, Content]>([
    ['a Bot’s reply', { kind: 'assistant', text: 'Hello' }],
    ['a command’s output', { kind: 'output', text: 'done' }],
    ['a message with only an attachment', { kind: 'user', text: '@file:/tmp/a.txt' }]
  ])('isn’t offered on %s', async (_, content) => {
    await show(content)
    await openMore()
    expect(entry('Copy')).toBeTruthy()
    expect(entry('Save as Prompt…')).toBeUndefined()
  })

  it('asks before dropping changes', async () => {
    await show({ kind: 'user', text: 'before' })
    await openMore()
    await click(entry('Save as Prompt…')!)
    await type('after')
    await click(button('Cancel'))
    await click(button('Keep Editing'))
    expect(textarea()!.value).toBe('after')
    await click(button('Cancel'))
    await click(button('Discard'))
    expect(textarea()).toBeNull()
    expect(saved()).toEqual([])
  })

  it('closes when the gateway is no longer in use', async () => {
    await show({ kind: 'user', text: 'words' })
    await openMore()
    await click(entry('Save as Prompt…')!)
    await act(async () => app.use(new FakeGateway('two')))
    expect(textarea()).toBeNull()
  })
})
