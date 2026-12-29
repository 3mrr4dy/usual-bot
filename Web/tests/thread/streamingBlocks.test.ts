// @vitest-environment jsdom
/** How an unfinished reply splits into blocks, and which side a new one starts on (src/features/thread/streamingBlocks.ts, replyStream.ts). */
import { parseMarkdownIntoBlocks } from 'streamdown'
import { describe, expect, it, vi } from 'vitest'
import { settleTime } from '@/features/thread/replyStream'
import { textDirection } from '@/lib/bidi'
import { startsRight, StreamingBlocks } from '@/features/thread/streamingBlocks'

const reply = [
  '# خطة الأسبوع',
  'Total\n---\nنص عادي **مهم** هنا',
  '- أول نقطة\n- تاني نقطة\n\n- بعد سطر فاضي\n  - جوه',
  '```ts\nconst a = 1\n\nconst b = 2\n```',
  '| a | b |\n|---|---|\n| 1 | 2 |',
  '$$\nx = 1\n\ny = 2\n$$',
  '> اقتباس\nيكمل هنا',
  '<details>\n\nhidden\n\n</details>',
  '1. one\n2. two',
  'The end.'
].join('\n\n')

describe('StreamingBlocks', () => {
  it('splits a growing reply exactly as reading it whole does, at every length', () => {
    const splitter = new StreamingBlocks()
    for (let end = 1; end <= reply.length; end++) expect(splitter.split(reply.slice(0, end))).toEqual(parseMarkdownIntoBlocks(reply.slice(0, end)))
  })

  it('starts over for a reply that changed', () => {
    const splitter = new StreamingBlocks()
    splitter.split('One\n\nTwo\n\nThree\n\nFour')
    expect(splitter.split('Uno\n\nTwo\n\nThree').join('')).toBe('Uno\n\nTwo\n\nThree')
  })

  it('reads only the end of a long reply again', () => {
    const parse = vi.fn(parseMarkdownIntoBlocks)
    const splitter = new StreamingBlocks(parse)
    const long = Array.from({ length: 300 }, (_, index) => `فقرة رقم ${index} فيها كلام`).join('\n\n')
    splitter.split(long)
    splitter.split(`${long} كمان`)
    expect(parse.mock.lastCall![0].length).toBeLessThan(200)
  })
})

describe('the side a paragraph being written starts on', () => {
  it.each([
    ['Hermes', 'rtl', true],
    ['Hermes Agent هو', 'rtl', true],
    ['Here is the English version', 'rtl', false],
    ['Hermes', 'ltr', false],
    ['Hermes', undefined, false],
    // Arabic already, and code, need no help.
    ['أهلا بيك', 'rtl', false],
    ['```ts\nconst a', 'rtl', false]
  ] as const)('%j after %s: %s', (block, before, right) => {
    expect(startsRight(block, before)).toBe(right)
  })

  it('never crosses over and back as an Arabic sentence with a Latin name comes in', () => {
    const words = 'Hermes Agent هو أفضل مساعد ممكن تستخدمه في شغلك كل يوم'.split(' ')
    for (let count = 1; count <= words.length; count++) {
      const text = words.slice(0, count).join(' ')
      expect(startsRight(text, 'rtl') ? 'rtl' : textDirection(text)).toBe('rtl')
    }
  })
})

describe('how long a last word waits for the rest of it', () => {
  it('is as long as slow Arabic tokens need, within a bound, and no longer for Latin', () => {
    expect(settleTime('أهلا المست', 40)).toBe(90)
    expect(settleTime('أهلا المست', 200)).toBe(300)
    expect(settleTime('مُشَكَّ', 900)).toBe(400)
    expect(settleTime('Hello wor', 200)).toBe(90)
  })
})
