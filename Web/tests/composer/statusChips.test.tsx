// @vitest-environment jsdom
/** The pause and plan-limit notices above the message box: chips at rest, whole sentences on demand, and full bars when they block you or failed. */
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composerAccessories } from '@/features/composer/accessories'
import { type ComposerBar, ComposerBars } from '@/features/composer/ComposerBars'
import '@/features/pause/Pausing'
import { PlanLimitNotice } from '@/features/usage/PlanLimits'
import { pausesOf } from '@/model/bots/pauses'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { chatWarningText, type PlanLimitWarning } from '@/model/usage/planLimit'

const contact = { id: 'tutor', name: 'Tutor', kind: 'agent' } as Contact
const pausedText = 'Tutor is paused. Its routines are off; what you send still reaches it.'
const warningAt = (usedPercent: number): PlanLimitWarning => ({
  provider: 'Anthropic',
  limit: { label: 'Current week', usedPercent, resetsAt: Date.now() + 3 * 86_400_000, scope: 'account' },
  dismissKey: `anthropic|Current week|${usedPercent}|-`
})

describe('the status chips above the message box', () => {
  let host: HTMLDivElement
  let root: Root
  let gateway: GatewayModel

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    gateway = { id: 'demo', isDemo: true, sidebarChanged: () => {}, events: { on: () => {} } } as unknown as GatewayModel
    pausesOf(gateway).showDemo({ tutor: { since: Date.now(), heldRoutines: [] } })
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  const pausedBar = (): ComposerBar => {
    const paused = composerAccessories().find((item) => item.id === 'paused')!
    return { key: 'paused', kind: 'paused', node: <paused.render gateway={gateway} contact={contact} thread={{} as never} /> }
  }
  const limitBar = (warning: PlanLimitWarning): ComposerBar => ({ key: 'planLimit', kind: 'planLimit', node: <PlanLimitNotice warning={warning} text={chatWarningText(warning, 'Tutor')} /> })
  const other = (kind: string, node: ReactNode): ComposerBar => ({ key: kind, kind, node })
  const show = (bars: ComposerBar[], phone = false) => act(() => root.render(<ComposerBars bars={bars} phone={phone} chatId="tutor" />))
  const statuses = () => [...host.querySelectorAll<HTMLElement>('[role=status]')]
  const button = (name: string) => [...document.querySelectorAll('button')].find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name)

  it.each([false, true])('pairs both in one row with their actions (phone: %s)', (phone) => {
    const warning = warningAt(91.6)
    show([limitBar(warning), pausedBar()], phone)
    const [paused, limit] = statuses()
    expect(paused!.textContent).toContain(pausedText)
    expect(limit!.textContent).toContain(chatWarningText(warning, 'Tutor'))
    expect(limit!.textContent).toContain('91% used')
    expect(paused!.parentElement!.parentElement).toBe(limit!.parentElement!.parentElement)
    expect(button('Resume Tutor')).toBeDefined()
    expect(button('Hide this warning')).toBeDefined()
    expect(button('1 more')).toBeUndefined()
  })

  it('opens the whole sentence from the chip’s words', () => {
    const warning = warningAt(92)
    show([limitBar(warning)])
    act(() => button('Anthropic92% used')!.click())
    expect(document.querySelector('[role=dialog]')!.textContent).toBe(chatWarningText(warning, 'Tutor'))
  })

  it('hides a warning only when you press its ✕', () => {
    show([pausedBar(), limitBar(warningAt(93))])
    act(() => button('Hide this warning')!.click())
    expect(statuses()).toHaveLength(1)
    expect(statuses()[0]!.textContent).toContain(pausedText)
  })

  it('keeps a used-up limit in full, with no ✕', () => {
    const warning = warningAt(100)
    show([pausedBar(), limitBar(warning)])
    const full = host.querySelector('[data-notice-full]')!
    expect(full.querySelector('p')!.textContent).toBe(chatWarningText(warning, 'Tutor'))
    expect(button('Hide this warning')).toBeUndefined()
  })

  it('shows why Resume failed, in full, with Resume still there', () => {
    show([pausedBar()])
    act(() => pausesOf(gateway).setProblem('tutor', 'The gateway didn’t answer.'))
    expect(host.querySelector('[data-notice-full]')!.textContent).toContain('The gateway didn’t answer.')
    expect(button('Resume Tutor')).toBeDefined()
  })

  it('keeps the phone’s fold when something else is there too', () => {
    show([limitBar(warningAt(94)), pausedBar(), other('stopFailed', <p>Stop failed</p>)], true)
    expect(host.textContent).toContain('Stop failed')
    expect(statuses()).toHaveLength(0)
    act(() => button('2 more')!.click())
    expect(statuses()).toHaveLength(2)
  })
})
