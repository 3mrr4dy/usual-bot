/** Port of ComposerBarTests.swift: the order of what shows above the message box, how it fits, and what the empty box says. */
import { describe, expect, it } from 'vitest'
import { type ChipWidths, fitRow } from '@/features/composer/activityFit'
import { orderedBars } from '@/features/composer/ComposerBars'
import { composerPlaceholder } from '@/features/composer/Composer'
import type { ChatThread } from '@/model/chat/ChatThread'

describe('the row above the message box', () => {
  const kinds = (list: string[], lines: string[] = []) => orderedBars(list.map((kind) => ({ kind, chip: lines.includes(kind) ? { line: { text: kind } } : {} }))).map((bar) => bar.kind)

  it('puts work under way before the notices', () => {
    expect(kinds(['allowed', 'planLimit', 'sideQuestions', 'processes', 'goal', 'paused', 'branches', 'backgroundTasks', 'queue'])).toEqual(['queue', 'paused', 'goal', 'backgroundTasks', 'processes', 'branches', 'sideQuestions', 'planLimit', 'allowed'])
  })

  it('puts what blocks you or failed ahead of everything, a computer ask first', () => {
    expect(kinds(['goal', 'planLimit', 'queue', 'connection', 'stopFailed', 'computerAsk'], ['planLimit', 'queue', 'connection', 'stopFailed', 'computerAsk'])).toEqual(['computerAsk', 'stopFailed', 'connection', 'queue', 'planLimit', 'goal'])
  })

  it('puts a kind it doesn’t know last, in the order it came', () => {
    expect(kinds(['later', 'goal', 'last'])).toEqual(['goal', 'later', 'last'])
  })
})

describe('fitting the row', () => {
  const chips: ChipWidths[] = Array.from({ length: 4 }, () => ({ full: 100, compact: 50 }))
  const fit = (room: number, line = 0) => fitRow({ room, gap: 6, more: 40, line, chips })

  it('drops words from the end first, then puts the last ones behind +N', () => {
    expect(fit(418)).toEqual({ compactFrom: 4, shown: 4 })
    expect(fit(417)).toEqual({ compactFrom: 3, shown: 4 })
    expect(fit(218)).toEqual({ compactFrom: 0, shown: 4 })
    // Three at 50, "+1" at 40 and three gaps.
    expect(fit(217)).toEqual({ compactFrom: 0, shown: 3 })
  })

  it('gives a line its room first, and leaves the rest a way in', () => {
    expect(fit(300, 200)).toEqual({ compactFrom: 0, shown: 0 })
    expect(fit(300, 900)).toEqual({ compactFrom: 0, shown: 0 })
    expect(fit(424, 200)).toEqual({ compactFrom: 0, shown: 4 })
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
