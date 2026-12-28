// @vitest-environment jsdom
/** The row above the message box: chips at rest, whole sentences on demand, and one line for what failed. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { composerAccessories } from '@/features/composer/accessories'
import { activityChip, planLimitChip } from '@/features/composer/activityChips'
import { ActivityRow } from '@/features/composer/ActivityRow'
import type { ComposerBar } from '@/features/composer/ComposerBars'
import '@/features/pause/Pausing'
import { PlanLimitNotice, usePlanLimitCrossed, usePlanLimitShown } from '@/features/usage/PlanLimits'
import { pausesOf } from '@/model/bots/pauses'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { chatWarningText, type PlanLimitWarning } from '@/model/usage/planLimit'

const contact = { id: 'tutor', name: 'Tutor', kind: 'agent' } as Contact
const warningAt = (usedPercent: number): PlanLimitWarning => ({
  provider: 'Anthropic',
  limit: { label: 'Current week', usedPercent, resetsAt: Date.now() + 3 * 86_400_000, scope: 'account' },
  dismissKey: `anthropic|Current week|${usedPercent}|-`
})

describe('the row above the message box', () => {
  let host: HTMLDivElement
  let root: Root
  let gateway: GatewayModel
  let thread: ChatThread

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    gateway = { id: 'demo', isDemo: true, sidebarChanged: () => {}, events: { on: () => {} } } as unknown as GatewayModel
    thread = { queuedOnGateway: [], isHeldByStop: () => false, canSend: true, resumeQueue: vi.fn(), stop: vi.fn(), stopFailure: null } as unknown as ChatThread
    pausesOf(gateway).showDemo({ tutor: { since: Date.now(), heldRoutines: [] } })
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  const bar = (kind: string): ComposerBar => {
    const props = { gateway, contact, thread }
    const accessory = composerAccessories().find((item) => item.id === kind)
    return { key: kind, kind, chip: activityChip(kind, props, () => {})!, node: accessory ? <accessory.render {...props} /> : null }
  }
  const limitBar = (warning: PlanLimitWarning): ComposerBar => {
    const text = chatWarningText(warning, 'Tutor')
    return { key: 'planLimit', kind: 'planLimit', chip: planLimitChip(warning, text), node: <PlanLimitNotice warning={warning} text={text} /> }
  }
  const show = (...bars: ComposerBar[]) => act(() => root.render(<ActivityRow bars={bars} phone={false} place="/" />))
  const button = (name: string) => [...document.querySelectorAll('button')].find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name)
  const dialog = () => document.querySelector('[role=dialog]')

  it('opens the whole sentence from its chip, and only one panel at a time', () => {
    const warning = warningAt(91.6)
    const text = chatWarningText(warning, 'Tutor')
    show(limitBar(warning), bar('paused'))
    expect(button(text)!.textContent).toBe('Plan limit91%')
    expect(dialog()).toBeNull()

    act(() => button(text)!.click())
    expect(dialog()!.textContent).toContain(text)
    act(() => host.querySelector<HTMLElement>('[data-status=paused]')!.click())
    expect(document.querySelectorAll('[role=dialog][data-state=open]')).toHaveLength(1)
    expect(button('Resume Tutor')).toBeDefined()
  })

  it('hides a limit warning only from its Hide, and a used-up one never', () => {
    const Limit = ({ warning }: { warning: PlanLimitWarning }) => <ActivityRow bars={usePlanLimitShown(warning) ? [limitBar(warning)] : []} phone={false} place="/" />
    const warning = warningAt(96)
    act(() => root.render(<Limit warning={warning} />))
    act(() => button(chatWarningText(warning, 'Tutor'))!.click())
    act(() => button('Hide this warning')!.click())
    expect(host.querySelector('[data-status]:not([data-leaving])')).toBeNull()

    act(() => root.render(<Limit key="used-up" warning={warningAt(100)} />))
    expect(host.textContent).toBe('Anthropic’s weekly limit is used up')
    act(() => host.querySelector<HTMLElement>('.status-words')!.click())
    expect(button('Hide this warning')).toBeUndefined()
  })

  it('says nothing about a limit until it’s urgent, or passes 90% while the chat is open', () => {
    const Limit = ({ warning }: { warning: PlanLimitWarning | null }) => <ActivityRow bars={usePlanLimitShown(warning, usePlanLimitCrossed('tutor', true, warning)) ? [limitBar(warning!)] : []} phone={false} place="/" />
    act(() => root.render(<Limit warning={warningAt(91)} />))
    expect(host.textContent).toBe('')
    act(() => root.render(<Limit key="clear" warning={null} />))
    act(() => root.render(<Limit key="clear" warning={warningAt(92)} />))
    expect(host.textContent).toBe('Plan limit92%')
  })

  it('folds work under way into one chip, and opens each from its list', () => {
    Object.assign(thread, { backgroundTasks: [{ id: 't', task: 'Compare costs' }], runningProcesses: [{ id: 'p' }] })
    show({ ...bar('processes'), node: 'Command panel' }, { ...bar('backgroundTasks'), node: 'Task panel' }, bar('paused'))
    expect([...host.querySelectorAll('.status-chip')].map((item) => item.textContent)).toEqual(['Paused', 'In progress2'])
    act(() => button('In progress: Task 1, Running 1')!.click())
    act(() => button('1 background command')!.click())
    expect(dialog()!.textContent).toBe('BackCommand panel')
    act(() => button('Back')!.click())
    expect(button('1 background task')).toBeDefined()
  })

  it('says a failed Resume in a line of its own with Resume beside it, and why in its panel', () => {
    pausesOf(gateway).setProblem('tutor', 'The gateway didn’t answer.')
    show(limitBar(warningAt(92)), bar('paused'))
    expect(host.querySelector('.status-line')!.textContent).toBe('Couldn’t resume TutorResume')
    act(() => host.querySelector<HTMLElement>('.status-words')!.click())
    expect(dialog()!.textContent).toContain('The gateway didn’t answer.')
  })

  it('shows one line at a time, the most pressing, and keeps the other as a chip', () => {
    Object.assign(thread, { stopFailure: 'Timed out', queuedOnGateway: [{ id: 'a', text: 'Later', isHeld: true }] })
    show(bar('queue'), bar('stopFailed'))
    expect(host.querySelectorAll('.status-line')).toHaveLength(1)
    act(() => button('Retry Stop')!.click())
    expect(thread.stop).toHaveBeenCalledOnce()
    expect(host.querySelector('.status-chip')!.textContent).toBe('Held1')

    show(bar('queue'))
    act(() => button('Resume the held messages')!.click())
    expect(thread.resumeQueue).toHaveBeenCalledOnce()
  })
})
