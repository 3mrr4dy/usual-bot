// @vitest-environment jsdom
/** What stands above the message box: a line for each thing under way, with its own action, and chips for what only tells you something. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { composerAccessories } from '@/features/composer/accessories'
import { activityChip, planLimitChip } from '@/features/composer/activityChips'
import { ActivityRow } from '@/features/composer/ActivityRow'
import type { ComposerBar } from '@/features/composer/ComposerBars'
import { QueuedMessages } from '@/features/composer/QueuedMessages'
import { PauseStatus } from '@/features/pause/Pausing'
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

describe('the strips above the message box', () => {
  let host: HTMLDivElement
  let root: Root
  let gateway: GatewayModel
  let thread: ChatThread

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    gateway = { id: 'demo', isDemo: true, sidebarChanged: () => {}, events: { on: () => {} } } as unknown as GatewayModel
    thread = { queuedOnGateway: [], isHeldByStop: () => false, canSend: true, canSendNow: () => true, isAttached: true, state: { isRunning: true }, resumeQueue: vi.fn(), removeQueued: vi.fn(), stop: vi.fn(), stopGoal: vi.fn(), stopFailure: null } as unknown as ChatThread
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
  const show = (...bars: ComposerBar[]) => act(() => root.render(<TooltipProvider><ActivityRow bars={bars} phone={false} place="/" /></TooltipProvider>))
  const strip = (key: string) => host.querySelector<HTMLElement>(`.status-strip[data-status=${key}]`)
  const button = (name: string) => [...document.querySelectorAll('button')].find((item) => (item.getAttribute('aria-label') ?? item.textContent) === name)
  const dialog = () => document.querySelector('[role=dialog]')

  it('makes a notice a chip and work a line, and opens only one panel at a time', () => {
    const text = chatWarningText(warningAt(91.6), 'Tutor')
    Object.assign(thread, { backgroundTasks: [{ id: 'a', task: 'Review' }] })
    show(limitBar(warningAt(91.6)), { ...bar('backgroundTasks'), node: 'Task panel' })
    expect(button(text)!.textContent).toBe('Plan limit91%')
    expect(strip('planLimit')).toBeNull()
    expect(strip('paused')).toBeNull()
    expect(composerAccessories().some(item => item.id === 'paused')).toBe(false)
    expect(dialog()).toBeNull()

    act(() => button(text)!.click())
    expect(dialog()!.textContent).toContain(text)
    act(() => strip('backgroundTasks')!.querySelector<HTMLElement>('.status-words')!.click())
    expect(document.querySelectorAll('[role=dialog][data-state=open]')).toHaveLength(1)
  })

  it('hides a limit warning from its panel, and a used-up one never', () => {
    const Limit = ({ warning }: { warning: PlanLimitWarning }) => <ActivityRow bars={usePlanLimitShown(warning) ? [limitBar(warning)] : []} phone={false} place="/" />
    const warning = warningAt(96)
    act(() => root.render(<Limit warning={warning} />))
    expect(host.textContent).toBe('Plan limit96%')
    act(() => button(chatWarningText(warning, 'Tutor'))!.click())
    act(() => button('Hide this warning')!.click())
    expect(host.querySelector('[data-status]:not([data-leaving])')).toBeNull()

    act(() => root.render(<Limit key="used-up" warning={warningAt(100)} />))
    expect(host.textContent).toBe('Anthropic’s weekly limit is used up')
    expect(button('Hide this warning')).toBeUndefined()
  })

  it('says nothing about a limit until it’s urgent, or passes 90% while the chat is open', () => {
    const Limit = ({ warning }: { warning: PlanLimitWarning | null }) => <ActivityRow bars={usePlanLimitShown(warning, usePlanLimitCrossed('tutor', true, warning)) ? [limitBar(warning!)] : []} phone={false} place="/" />
    act(() => root.render(<Limit warning={warningAt(91)} />))
    expect(host.textContent).toBe('')
    act(() => root.render(<Limit key="clear" warning={null} />))
    act(() => root.render(<Limit key="clear" warning={warningAt(92)} />))
    expect(host.textContent).toContain('92%')
  })

  it('names a goal and its turns with Stop beside it, and what works in the background', () => {
    Object.assign(thread, {
      goal: { text: 'Free 20 GB', turnsUsed: 3, turnsAllowed: 20 },
      goalPhase: 'working',
      canChangeGoal: true,
      isChangingGoal: false,
      backgroundTasks: [{ id: 'a', task: 'Compare costs' }, { id: 'b', task: 'ابحث عن وحدات التخزين' }]
    })
    show({ ...bar('goal'), node: 'Goal panel' }, { ...bar('backgroundTasks'), node: 'Task panel' })
    expect(strip('goal')!.textContent).toContain('Free 20 GB3 of 20')
    act(() => strip('goal')!.querySelector<HTMLElement>('.status-action')!.click())
    expect(thread.stopGoal).toHaveBeenCalledOnce()

    const tasks = strip('backgroundTasks')!
    expect(tasks.textContent).toBe('2 background tasksCompare costs · ابحث عن وحدات التخزين')
    expect(tasks.querySelectorAll('bdi')).toHaveLength(2)
    act(() => button('2 background tasks')!.click())
    expect(dialog()!.textContent).toContain('Task panel')
  })

  it('keeps a failed Resume with the Bot status instead of adding a strip', () => {
    pausesOf(gateway).setProblem('tutor', 'The gateway didn’t answer.')
    act(() => root.render(<PauseStatus contact={contact} gateway={gateway} />))
    expect(strip('paused')).toBeNull()
    act(() => button('Tutor is paused')!.click())
    expect(dialog()!.textContent).toContain('The gateway didn’t answer.')
    expect(button('Resume Tutor')).not.toBeUndefined()
  })

  it('shows the queue’s messages in its strip, with Resume when they’re held', () => {
    Object.assign(thread, { stopFailure: 'Timed out', queuedOnGateway: [{ id: 'a', text: 'Later', isHeld: true, attachments: [] }] })
    show({ ...bar('queue'), node: <QueuedMessages thread={thread} /> }, bar('stopFailed'))
    act(() => button('Retry Stop')!.click())
    expect(thread.stop).toHaveBeenCalledOnce()
    expect(strip('queue')!.textContent).toContain('Later')
    act(() => button('Resume the held messages')!.click())
    expect(thread.resumeQueue).toHaveBeenCalledOnce()
    act(() => button('Remove')!.click())
    expect(thread.removeQueued).toHaveBeenCalledOnce()
  })

  it('leaves the least pressing as chips once there are more than it can stack', () => {
    Object.assign(thread, { backgroundTasks: [{ id: 'a', task: 'Review' }] })
    const tasks = { ...bar('backgroundTasks'), node: 'Task panel' }
    show(tasks, ...['a', 'b', 'c', 'd', 'e'].map((key) => ({ ...tasks, key })))
    expect(host.querySelectorAll('.status-strip')).toHaveLength(4)
    expect(host.querySelectorAll('.status-chip[data-status]')).toHaveLength(2)
  })
})
