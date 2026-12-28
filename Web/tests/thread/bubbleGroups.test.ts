import { describe, expect, it } from 'vitest'
import { bubbleCorners, bubbleJoins } from '@/features/thread/bubbleGroups'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'

const chat = (...contents: Content[]) => contents.map((content, id) => ({ id, content, date: null, reactions: [] }) as unknown as TranscriptItem)
const mine: Content = { kind: 'user', text: 'Hi' }
const reply: Content = { kind: 'assistant', text: 'Hello' }
const tools: Content = { kind: 'activity', steps: [] }
const open = { dates: new Map<number, string>(), newLine: null, showingTools: true }

describe('messages in a row', () => {
  it('joins one author’s messages and no one else’s', () => {
    const items = chat(mine, mine, reply, reply)
    expect(items.map((_, index) => bubbleJoins(items, index, open))).toEqual([
      { above: false, below: true },
      { above: true, below: false },
      { above: false, below: true },
      { above: true, below: false }
    ])
  })

  it.each([
    ['a date', { ...open, dates: new Map([[1, 'Today']]) }],
    ['the NEW line', { ...open, newLine: 1 }]
  ])('parts them at %s', (_, options) => {
    const items = chat(reply, reply)
    expect(bubbleJoins(items, 0, options).below).toBe(false)
    expect(bubbleJoins(items, 1, options).above).toBe(false)
  })

  it('joins across a tool line only while it is hidden', () => {
    const items = chat(reply, tools, reply)
    expect(bubbleJoins(items, 0, open).below).toBe(false)
    expect(bubbleJoins(items, 0, { ...open, showingTools: false }).below).toBe(true)
    expect(bubbleJoins(items, 2, { ...open, showingTools: false }).above).toBe(true)
  })
})

it('tightens the corners on the side the bubble sits on', () => {
  const joined = 'var(--radius-bubble-joined)'
  const corners = (side: 'left' | 'right') => bubbleCorners(side, { above: true, below: true }).split(' ')
  expect(corners('left').map((corner) => corner === joined)).toEqual([true, false, false, true])
  expect(corners('right').map((corner) => corner === joined)).toEqual([false, true, true, false])
})
