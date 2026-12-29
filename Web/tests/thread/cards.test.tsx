// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ApprovalCard } from '@/features/thread/cards/ApprovalCard'
import { CardDeck, type CardSlot } from '@/features/thread/cards/CardDeck'
import { ConnectCard } from '@/features/thread/cards/ConnectCard'
import { QuestionCard } from '@/features/thread/cards/QuestionCard'
import { SecretCard, VaultCard } from '@/features/thread/cards/SecretCards'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ConnectionCard } from '@/model/chat/connectionRequest'
import type { ClarifyPrompt } from '@/model/chat/prompts'

const view = vi.hoisted(() => ({ isPhone: false, advancedView: false }))
vi.mock('@/features/shell/ShellContext', () => ({ useShell: () => view }))
vi.mock('@/features/settings/chatPreferences', () => ({ useChatPreferences: () => view }))
vi.mock('@/features/profile/ProfileParts', () => ({ UnencryptedConsent: () => null }))

let host: HTMLDivElement
let root: Root
const show = (card: ReactNode) => act(() => root.render(<TooltipProvider>{card}</TooltipProvider>))
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((item) => (item.getAttribute('aria-label') ?? item.textContent)?.includes(name))!
const press = (target: Element, key: string) => act(() => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
const type = (field: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, text)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  Object.assign(view, { isPhone: false, advancedView: false })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('approval card', () => {
  const approval = { command: 'rm -rf ./dist', description: 'Deletes files', choices: ['once', 'session', 'always', 'deny'] as const }

  it.each([false, true])('answers only with the button pressed (phone: %s)', (isPhone) => {
    Object.assign(view, { isPhone, advancedView: true })
    const answer = vi.fn()
    show(<ApprovalCard approval={approval} agentName="Forge" onAnswer={answer} />)
    expect(answer).not.toHaveBeenCalled()
    for (const name of ['Allow once', 'Don’t allow', 'Allow in this chat']) act(() => button(name).click())
    expect(answer.mock.calls.flat()).toEqual(['once', 'deny', 'session'])
  })

  it('asks before Always allow, and takes no card key while it asks', () => {
    view.advancedView = true
    const answer = vi.fn()
    show(<ApprovalCard approval={approval} agentName="Forge" onAnswer={answer} />)
    const dialog = () => document.querySelector('[role="alertdialog"]')
    act(() => button('Always allow').click())
    expect(dialog()?.textContent).toContain(approval.command)
    press(button('Cancel'), '1')
    act(() => button('Cancel').click())
    expect(dialog()).toBeNull()
    expect(answer).not.toHaveBeenCalled()

    act(() => button('Always allow').click())
    act(() => [...dialog()!.querySelectorAll('button')].at(-1)!.click())
    expect(answer).toHaveBeenCalledExactlyOnceWith('always')
  })

  it('has stopping and the settings in More, and says when a request can only be allowed once', () => {
    const [answer, stop, settings] = [vi.fn(), vi.fn(), vi.fn()]
    const card = (disabled: boolean) => <ApprovalCard approval={{ ...approval, choices: ['once', 'deny'] }} agentName="Forge" onAnswer={answer} onDenyAndStop={stop} onSettings={settings} disabled={disabled} />
    const item = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) => each.textContent?.includes(name))!
    show(card(false))
    expect(host.textContent).toContain('can only be allowed once')
    press(button('More'), 'Enter')
    act(() => item('Approval Settings').click())
    expect(settings).toHaveBeenCalledOnce()
    press(button('More'), 'Enter')
    act(() => item('Don’t Allow and Stop').click())
    expect(stop).toHaveBeenCalledOnce()
    expect(answer).not.toHaveBeenCalled()
  })

  it('shows the whole command from Show Command', () => {
    show(<ApprovalCard approval={approval} agentName="Forge" onAnswer={vi.fn()} />)
    expect(host.textContent).not.toContain(approval.command)
    act(() => button('Show Command').click())
    expect(host.textContent).toContain(approval.command)
    expect(button('Hide Command').getAttribute('aria-expanded')).toBe('true')
  })

  it('stops an open More menu from answering once the gateway is lost', () => {
    const answer = vi.fn()
    const card = (disabled: boolean) => <ApprovalCard approval={approval} agentName="Forge" onAnswer={answer} disabled={disabled} />
    show(card(false))
    press(button('More'), 'Enter')
    show(card(true))
    const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    expect(items).toHaveLength(2)
    for (const item of items) act(() => item.click())
    expect(answer).not.toHaveBeenCalled()
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Reconnecting')
  })
})

describe('question card', () => {
  const prompt: ClarifyPrompt = { id: 'q', sessionId: 's', questions: [{ id: 'one', text: 'أي نسخة ننشر اليوم؟', choices: ['Stable', 'Beta', 'Nightly'], allowsMultiple: false }] }

  it('moves between choices with the arrows without answering', () => {
    const answer = vi.fn()
    show(<QuestionCard prompt={prompt} agentName="Scribe" answersFromBox onAnswer={answer} onSkip={vi.fn()} />)
    button('Stable').focus()
    press(button('Stable'), 'ArrowDown')
    expect(document.activeElement).toBe(button('Beta'))
    press(button('Beta'), 'End')
    press(button('Nightly'), 'ArrowDown')
    expect(document.activeElement).toBe(button('Nightly'))
    expect(answer).not.toHaveBeenCalled()
    act(() => button('Nightly').click())
    expect(answer).toHaveBeenCalledExactlyOnceWith({ one: ['Nightly'] })
    expect(host.querySelector('h3')?.getAttribute('dir')).toBe('rtl')
  })

  it('answers with a letter or number only while the focus is on a choice', () => {
    const answer = vi.fn()
    show(<QuestionCard prompt={prompt} agentName="Scribe" answersFromBox onAnswer={answer} onSkip={vi.fn()} />)
    press(host.querySelector('section')!, 'b')
    press(button('Skip the question'), '2')
    expect(answer).not.toHaveBeenCalled()
    press(button('Stable'), 'b')
    expect(answer).toHaveBeenCalledExactlyOnceWith({ one: ['Beta'] })
  })

  it('shows your own words replacing a single choice, and lets one press pick it again', () => {
    const answer = vi.fn()
    show(<QuestionCard prompt={prompt} agentName="Scribe" answersFromBox={false} onAnswer={answer} onSkip={vi.fn()} />)
    expect(button('Send').disabled).toBe(true)
    act(() => button('Beta').click())
    type(host.querySelector('textarea')!, 'Neither')
    expect(button('Beta').getAttribute('aria-pressed')).toBe('false')
    act(() => button('Beta').click())
    expect(button('Beta').getAttribute('aria-pressed')).toBe('true')
    act(() => button('Send').click())
    expect(answer).toHaveBeenCalledExactlyOnceWith({ one: ['Beta'] })
  })
})

it('keeps a secret masked and clears it as it goes', () => {
  const answer = vi.fn()
  const message = 'Needed to publish. '.repeat(40).trim()
  show(<SecretCard prompt={{ id: 'x', sessionId: 's', prompt: { kind: 'secret', name: 'API_KEY', message } } as never} agentName="Forge" isUnencrypted={false} onAnswer={answer} onSkip={vi.fn()} />)
  const field = host.querySelector('input')!
  expect(field.type).toBe('password')
  type(field, 'made-up')
  expect(host.textContent).not.toContain('made-up')
  act(() => button('Send').click())
  expect(answer).toHaveBeenCalledExactlyOnceWith('made-up')
  expect(field.value).toBe('')
})

it('says why connecting failed and waits while offline', () => {
  const target = { name: 'gmail', kind: 'connector', action: 'connect', state: 'expired', needsCredentials: false, title: 'Gmail' }
  const card = { request: { id: 'c', sessionId: 's', seq: 1, deadline: 0, targets: [target], suggested: null, ending: null }, opened: [], busy: [], problem: 'The answer didn’t go through.' } as unknown as ConnectionCard
  show(<ConnectCard thread={{ isAttached: false } as ChatThread} card={card} agentName="Scribe" />)
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(card.problem)
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Reconnecting')
  expect(button('Try connecting Gmail again').disabled).toBe(true)
  expect(button('Not now').disabled).toBe(true)
})

describe('while the gateway is away', () => {
  const question = (choices: string[]): ClarifyPrompt => ({ id: 'q', sessionId: 's', questions: [{ id: 'one', text: 'Which one?', choices, allowsMultiple: false }] })
  const submit = () => act(() => void host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))

  it('neither answers nor skips a one-press question', () => {
    const answer = vi.fn()
    const skip = vi.fn()
    show(<QuestionCard prompt={question(['Stable'])} agentName="Scribe" answersFromBox disabled onAnswer={answer} onSkip={skip} />)
    act(() => button('Stable').click())
    act(() => button('Skip the question').click())
    expect(answer).not.toHaveBeenCalled()
    expect(skip).not.toHaveBeenCalled()
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Reconnecting')
  })

  it('keeps a typed answer, and sends it only when you press Send after reconnecting', () => {
    const answer = vi.fn()
    const card = (disabled: boolean) => <QuestionCard prompt={question([])} agentName="Scribe" answersFromBox={false} disabled={disabled} onAnswer={answer} onSkip={vi.fn()} />
    show(card(false))
    type(host.querySelector('textarea')!, 'Mine')
    show(card(true))
    expect(button('Send').disabled).toBe(true)
    expect(button('Skip').disabled).toBe(true)
    show(card(false))
    expect(host.querySelector('textarea')!.value).toBe('Mine')
    expect(answer).not.toHaveBeenCalled()
    act(() => button('Send').click())
    expect(answer).toHaveBeenCalledExactlyOnceWith({ one: ['Mine'] })
  })

  it.each(['secret', 'vault'])('keeps what you typed in a %s card and sends nothing by itself', (kind) => {
    const answer = vi.fn(() => true)
    const skip = vi.fn()
    const shared = { agentName: 'Forge', isUnencrypted: false, onAnswer: answer, onSkip: skip }
    const card = (disabled: boolean) =>
      kind === 'secret' ? (
        <SecretCard prompt={{ id: 'x', sessionId: 's', prompt: { kind: 'secret', name: 'API_KEY' } } as never} disabled={disabled} {...shared} />
      ) : (
        <VaultCard prompt={{ id: 'x', sessionId: 's', prompt: { kind: 'unlock', displayName: 'Vault' } } as never} disabled={disabled} {...shared} />
      )
    show(card(false))
    type(host.querySelector('input')!, 'made-up')
    show(card(true))
    submit()
    act(() => button(kind === 'secret' ? 'Skip' : 'Keep Locked').click())
    show(card(false))
    expect(host.querySelector('input')!.value).toBe('made-up')
    expect(answer).not.toHaveBeenCalled()
    expect(skip).not.toHaveBeenCalled()
    submit()
    expect(answer).toHaveBeenCalledOnce()
  })
})

describe('several cards', () => {
  const slot = (id: string, isPrivate = false): CardSlot => ({ id, isPrivate, card: <section>{`Card ${id}`}</section> })

  it('takes an answered card away without folding when motion is reduced', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    show(<CardDeck cards={[slot('a'), slot('b')]} />)
    show(<CardDeck cards={[slot('b')]} />)
    expect(host.querySelector('[inert]')?.textContent).toBe('Card a')
    await act(() => new Promise((done) => setTimeout(done, 5)))
    expect(host.textContent).toBe('Card b')
  })

  it('never keeps a private card on the page while its place folds', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    Element.prototype.animate ??= () => ({ finished: new Promise(() => {}), cancel() {} }) as unknown as Animation
    show(<CardDeck cards={[slot('secret', true), slot('b')]} />)
    show(<CardDeck cards={[slot('b')]} />)
    expect(host.textContent).toBe('Card b')
  })
})
