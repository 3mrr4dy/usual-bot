import { describe, expect, it } from 'vitest'
import { earlierMarkdown, earlierMatches, earlierProblem, earlierSpan, fullDate } from '@/features/thread/earlierTranscript'
import { GatewayHTTPFailure } from '@/gateway/http'
import type { EarlierChat } from '@/model/chat/earlierChat'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'

const start = Date.UTC(2026, 11, 8, 9, 10)
const earlier: EarlierChat = { id: 'chat-1', endedAt: start + 3_600_000, startedAt: null, preview: null }
const item = (id: number, content: Content, date: number | null = start): TranscriptItem => ({ id, content, rowId: null, reactions: [], date })

describe('Find in an earlier chat', () => {
  const items = [
    item(1, { kind: 'user', text: 'أُرسِلَت الخطة إلى المكتبة يوم ١٢' }),
    item(2, { kind: 'activity', steps: [] }),
    item(3, { kind: 'assistant', text: 'The library plan, على الطاولة' })
  ]
  it.each([
    ['vowel marks and hamza', 'ارسلت', [1]],
    ['ta marbuta written as ha', 'المكتبه', [1]],
    ['alef maqsura written as ya', 'علي', [3]],
    ['tatweel', 'المكـــتبة', [1]],
    ['Western digits', '12', [1]],
    ['words in any order', 'plan library', [3]],
    ['every match, oldest first', 'ال', [1, 3]],
    ['a query too short', 'ا', []]
  ])('finds past %s', (_, query, found) => {
    expect(earlierMatches(query, items)).toEqual(found)
  })
})

describe('an earlier chat as Markdown', () => {
  it('writes the title, dates and messages in order, without tool steps', () => {
    const transcript = { items: [item(1, { kind: 'user', text: 'خطة' }), item(2, { kind: 'activity', steps: [] }), item(3, { kind: 'assistant', text: '**Done**' }, null)], isCut: false }
    expect(earlierMarkdown(earlier, transcript, 'Scout', 'Launch', 'en-GB')).toBe(
      `# Launch\n\nChat with Scout. ${fullDate(start, 'en-GB')} to ${fullDate(earlier.endedAt, 'en-GB')}.\n\n## You · ${fullDate(start, 'en-GB')}\n\nخطة\n\n## Scout\n\n**Done**\n`
    )
  })
  it('says when older messages are missing, and fences output that holds a fence', () => {
    const text = earlierMarkdown(earlier, { items: [item(1, { kind: 'output', text: '```\nls\n```' })], isCut: true }, 'Scout')
    expect(text).toContain('Older ones are missing.')
    expect(text).toContain('````\n```\nls\n```\n````')
  })
})

it('doesn’t take the oldest message of a cut chat for its start', () => {
  expect(earlierSpan(earlier, { items: [item(1, { kind: 'user', text: 'Hi' })], isCut: true })).toMatch(/^Ended /)
})

it('says why a chat can’t be read', () => {
  expect(earlierProblem(new Error('x'), false)).toContain('Reconnect')
  expect(earlierProblem(new GatewayHTTPFailure(404, 'Not Found', null), true)).toContain('couldn’t find')
})
