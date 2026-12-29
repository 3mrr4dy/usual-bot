/** Quotes from a reply or a selection, as they wait in the draft and go in the message (src/features/composer/quotes.ts). */
import { describe, expect, it } from 'vitest'
import { addingQuote, hasReplies, messageParts, quotedMessage, quoteOfMessage, quoteOfSelection, splitQuotes, withoutSent } from '@/features/composer/quotes'

const answered = (author: string, text: string, note: string) => ({ ...quoteOfMessage(author, text), note })
const picked = (author: string, words: string, at: number, mention: string | null = null) => ({ ...quoteOfSelection(author, words, mention), at })

describe('quoteOfMessage', () => {
  it('keeps a message’s plain words, without its files, markers or Markdown', () => {
    const quote = quoteOfMessage('Forge', 'Here’s the **plan**, see [the doc](https://hermes.example.com/doc).\n\nMEDIA:/tmp/chart.png\n[[as_document]]')
    expect(quote).toEqual({ author: 'Forge', excerpt: 'Here’s the plan, see the doc.', mention: null, lines: ['Here’s the plan, see the doc.'], note: '' })
  })

  it('shortens a long message to 200 characters', () => {
    expect([...quoteOfMessage('Scout', 'a'.repeat(300)).excerpt]).toHaveLength(201)
  })
})

describe('quoteOfSelection', () => {
  it('keeps the words picked, line by line', () => {
    expect(quoteOfSelection('Scout', '\nfirst line\n\nsecond line \n', 'scout')).toEqual({
      author: 'Scout',
      excerpt: 'first line second line',
      mention: 'scout',
      lines: ['first line', '', 'second line'],
      note: '',
      at: 0
    })
    expect(quoteOfSelection('Scout', '  disk ').lines).toEqual(['disk'])
  })

  it('sends code and mixed Arabic exactly, and reads them back as one quote', () => {
    const code = '    if full:\n        clean()\n\n    شغّل deploy.sh بعد 5 دقائق'
    const sent = quotedMessage([quoteOfSelection('Forge', code)], 'ليه؟')
    expect(sent).toBe('> Forge:     if full:\n>         clean()\n> \n>     شغّل deploy.sh بعد 5 دقائق\n\nليه؟')
    const read = { quotes: ['Forge: if full: clean() شغّل deploy.sh بعد 5 دقائق'], text: 'ليه؟' }
    expect(splitQuotes(sent)).toEqual(read)
    expect(splitQuotes(sent.replace('\n> \n', '\n>\n'))).toEqual(read)
  })
})

describe('the message', () => {
  it('puts each quote and its answer before your words', () => {
    const quotes = [answered('Forge', 'Disk is 91% full', 'How much can go?'), quoteOfMessage('You', 'Check db-1')]
    expect(quotedMessage(quotes, 'Thanks')).toBe('> Forge: Disk is 91% full\n\nHow much can go?\n\n> You: Check db-1\n\nThanks')
    expect(quotedMessage([], 'Thanks')).toBe('Thanks')
  })

  it('puts words you picked where you did: a quote of its own at a line’s start, in quotation marks inside a sentence', () => {
    expect(quotedMessage([picked('Tutor', 'Your neighbour', 0)], ' Who is that?')).toBe('> Tutor: Your neighbour\n\nWho is that?')
    expect(quotedMessage([picked('Tutor', 'Your neighbour', 3)], 'Is  right?')).toBe('Is “Your neighbour” right?')
    const two = [picked('Tutor', 'one', 0), picked('Tutor', 'two', 7)]
    expect(quotedMessage(two, ' First\n Second')).toBe('> Tutor: one\n\nFirst\n\n> Tutor: two\n\nSecond')
    expect(splitQuotes(quotedMessage(two, ' First\n Second'))).toEqual({ quotes: ['Tutor: one', 'Tutor: two'], text: 'First\n\nSecond' })
  })

  it('sends all of what was picked, several lines apart from the sentence they’re in', () => {
    const long = 'word '.repeat(400).trim()
    expect(quotedMessage([picked('Tutor', long, 4)], 'Why ?')).toBe(`Why “${long}”?`)
    expect(quotedMessage([picked('Forge', 'if x:\n    go()', 4)], 'Run  now')).toBe('Run\n\n> Forge: if x:\n>     go()\n\nnow')
  })

  it('puts replies first, and addresses a member picked from in the first of your words', () => {
    const quotes = [picked('Forge', 'Disk is full', 0, 'forge'), quoteOfMessage('Scout', 'Whole', 'scout')]
    expect(quotedMessage(quotes, ' Clean it')).toBe('> Scout: Whole\n\n> Forge: Disk is full\n\n@forge @scout Clean it')
  })

  it('leaves quotes added while a message went up for the next one', () => {
    const sent = picked('Forge', 'One', 4)
    expect(withoutSent([{ ...sent, at: 0 }, picked('Forge', 'Two', 1)], [sent]).map((quote) => quote.excerpt)).toEqual(['Two'])
  })

  it('addresses each quoted room member once, so only they answer', () => {
    const quotes = [quoteOfMessage('Forge', 'One', 'forge'), quoteOfMessage('Forge', 'Two', 'forge'), quoteOfMessage('Scout', 'Three', 'scout')]
    expect(quotedMessage(quotes, '')).toBe('> Forge: One\n\n> Forge: Two\n\n> Scout: Three\n\n@forge @scout')
  })

  it('counts a quote you answered as something to send', () => {
    expect(hasReplies([quoteOfMessage('Forge', 'One')])).toBe(false)
    expect(hasReplies([answered('Forge', 'One', 'Yes')])).toBe(true)
  })

  it('keeps one quote of the same words, with your newest answer', () => {
    const first = answered('Forge', 'One', 'First')
    expect(addingQuote([first], quoteOfMessage('Forge', 'One'))).toEqual([first])
    expect(addingQuote([first], answered('Forge', 'One', 'Second'))[0].note).toBe('Second')
    expect(addingQuote([first], quoteOfMessage('Scout', 'One'))).toHaveLength(2)
  })
})

describe('reading a sent message back', () => {
  it('splits it into its quotes and your words', () => {
    const sent = '> Forge: Disk is 91% full\n> and growing\n\nHow much can go?\n\n> You: Check db-1\n\nThanks'
    expect(messageParts(sent)).toEqual([
      { kind: 'quote', text: 'Forge: Disk is 91% full and growing' },
      { kind: 'text', text: 'How much can go?' },
      { kind: 'quote', text: 'You: Check db-1' },
      { kind: 'text', text: 'Thanks' }
    ])
    expect(splitQuotes(sent)).toEqual({ quotes: ['Forge: Disk is 91% full and growing', 'You: Check db-1'], text: 'How much can go?\n\nThanks' })
  })

  it('leaves your own Markdown quote in the middle as your words', () => {
    expect(splitQuotes('Look:\n\n> a quote of mine')).toEqual({ quotes: [], text: 'Look:\n\n> a quote of mine' })
  })
})
