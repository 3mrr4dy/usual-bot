/** Port of ComposerBarTests.swift: the order of what shows above the message box, how it fits, and what the empty box says. */
import { describe, expect, it } from 'vitest'
import { type ChipWidths, fitRow, planStack } from '@/features/composer/activityFit'
import { orderedBars, stackedBars } from '@/features/composer/ComposerBars'
import { composerPlaceholder } from '@/features/composer/Composer'
import type { ChatThread } from '@/model/chat/ChatThread'

describe('what’s above the message box', () => {
  const kinds = (list: string[], lines: string[] = []) => orderedBars(list.map((kind) => ({ kind, chip: lines.includes(kind) ? { line: { text: kind } } : {} }))).map((bar) => bar.kind)

  it('puts work under way before the notices', () => {
    expect(kinds(['allowed', 'planLimit', 'processes', 'goal', 'branches', 'backgroundTasks', 'queue'])).toEqual(['queue', 'goal', 'backgroundTasks', 'processes', 'branches', 'planLimit', 'allowed'])
  })

  it('puts what blocks you or failed ahead of everything, a computer ask first', () => {
    expect(kinds(['goal', 'planLimit', 'queue', 'connection', 'stopFailed', 'computerAsk'], ['planLimit', 'queue', 'connection', 'stopFailed', 'computerAsk'])).toEqual(['computerAsk', 'stopFailed', 'connection', 'queue', 'planLimit', 'goal'])
  })

  it('puts a kind it doesn’t know last, in the order it came', () => {
    expect(kinds(['later', 'goal', 'last'])).toEqual(['goal', 'later', 'last'])
  })
})

describe('the stack', () => {
  const queue = { open: 120 }
  const plan = (room: number, items: { open?: number }[]) => planStack({ room, strip: 38, chips: 34, gap: 6, items })

  it('stands the notices at the top and the queue by the box', () => {
    expect(stackedBars(['queue', 'goal', 'backgroundTasks', 'planLimit', 'later'].map((kind) => ({ kind }))).map((bar) => bar.kind)).toEqual(['planLimit', 'goal', 'backgroundTasks', 'later', 'queue'])
  })

  it('closes the queue to a line first, then turns the least pressing into chips', () => {
    expect(plan(208, [queue, {}, {}])).toEqual({ shown: 3, expanded: true })
    expect(plan(207, [queue, {}, {}])).toEqual({ shown: 3, expanded: false })
    // Two strips, the chips and the gaps between: 122. One strip and the chips: 78.
    expect(plan(125, [queue, {}, {}])).toEqual({ shown: 2, expanded: false })
    expect(plan(121, [queue, {}, {}])).toEqual({ shown: 1, expanded: false })
    expect(plan(60, [queue, {}, {}])).toEqual({ shown: 0, expanded: false })
  })

  it('keeps room for the chips when there are some anyway', () => {
    const row = (room: number) => planStack({ room, strip: 38, chips: 34, gap: 6, row: true, items: [{}, {}] })
    expect(row(122).shown).toBe(2)
    expect(row(121).shown).toBe(1)
  })

  it('never gives many things a strip each, and always gives one thing its own', () => {
    expect(plan(900, Array.from({ length: 6 }, () => ({})))).toEqual({ shown: 4, expanded: true })
    expect(plan(20, [queue])).toEqual({ shown: 1, expanded: false })
    expect(plan(0, [queue])).toEqual({ shown: 1, expanded: true })
  })
})

describe('fitting the row', () => {
  const chips: ChipWidths[] = Array.from({ length: 4 }, () => ({ full: 100, compact: 50 }))
  const fit = (room: number) => fitRow({ room, gap: 6, more: 40, chips })

  it('drops words from the end first, then puts the last ones behind +N', () => {
    expect(fit(418)).toEqual({ compactFrom: 4, shown: 4 })
    expect(fit(417)).toEqual({ compactFrom: 3, shown: 4 })
    expect(fit(218)).toEqual({ compactFrom: 0, shown: 4 })
    // Three at 50, "+1" at 40 and three gaps.
    expect(fit(217)).toEqual({ compactFrom: 0, shown: 3 })
  })

  it('shows everything until the row has a width', () => {
    expect(fit(0)).toEqual({ compactFrom: 4, shown: 4 })
  })
})

describe('what the empty box says', () => {
  const thread = (overrides: Partial<{ isAttached: boolean; approvals: unknown[]; questionTheBoxAnswers: unknown; isRunning: boolean }>) => {
    const { isAttached = true, approvals = [], questionTheBoxAnswers = null, isRunning = false } = overrides
    return { isAttached, approvals, questionTheBoxAnswers, state: { isRunning } } as unknown as ChatThread
  }

  it('names the Bot, and says when you’re answering or it isn’t connected', () => {
    expect(composerPlaceholder(thread({ isAttached: false }), 'Forge')).toBe('Connecting…')
    expect(composerPlaceholder(thread({ approvals: [{}], isRunning: true }), 'Forge')).toBe('Message Forge')
    expect(composerPlaceholder(thread({ questionTheBoxAnswers: {}, isRunning: true }), 'Forge')).toBe('Type your answer')
    expect(composerPlaceholder(thread({ isRunning: true }), 'Forge')).toBe('Message Forge')
    expect(composerPlaceholder(thread({}), 'Forge')).toBe('Message Forge')
  })
})
