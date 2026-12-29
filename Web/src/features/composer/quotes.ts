/**
 * Port of UsualUI/Thread/QuotedMessage.swift's `QuotedMessage` (the value, not its chips), on the
 * draft's own `DraftQuote` so a quote waits in the draft as its text does.
 *
 * A message you're replying to is shown above the message box, then sent as `>` quote lines with your
 * answer to it under it, before the rest of your text. Words you picked from one are among your own
 * (`inlineQuotes.ts`) and go where you put them. In a room the reply also @mentions the author, so
 * only it answers.
 */
import { splitAttachments } from '@/model/chat/attachment'
import { parseWidgetDirective } from '@/model/chat/widgetDirective'
import type { DraftQuote } from '@/model/drafts'

const excerptLimit = 200

function shortened(flat: string): string {
  const characters = [...flat]
  return characters.length > excerptLimit ? characters.slice(0, excerptLimit).join('') + '…' : flat
}

/** `[[audio_as_voice]]` and `[[as_document]]`: how Hermes asks for a file to be delivered, never shown (Markdown.swift). */
function isDeliveryMarker(line: string): boolean {
  const trimmed = line.trim()
  return trimmed === '[[audio_as_voice]]' || trimmed === '[[as_document]]'
}

/** Inline Markdown as it reads: links by their words, no emphasis or code marks. */
function inlinePlain(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\W)[*_]([^*_\s][^*_]*?)[*_](?=\W|$)/g, '$1$2')
}

/** A whole message you reply to: one line of its plain words. */
export function quoteOfMessage(author: string, text: string, mention: string | null = null): DraftQuote {
  // Plain words: no attachment, `MEDIA:` or widget lines, no Markdown marks.
  const lines = splitAttachments(text)
    .text.split(/\r?\n/)
    .filter((line) => line.trim() !== '' && !line.trim().startsWith('MEDIA:') && !isDeliveryMarker(line) && parseWidgetDirective(line) === null)
  const excerpt = shortened(inlinePlain(lines.join(' ')))
  return { author, excerpt, mention, lines: [excerpt], note: '' }
}

/**
 * Part of a message you selected, kept whole and line by line: you picked those words. Lines keep
 * their indents and the blank ones between them, as code and paragraphs need both; `excerpt`, what
 * a list shows, runs them together. `at` puts it among your words; the box finds its place.
 */
export function quoteOfSelection(author: string, selection: string, mention: string | null = null): DraftQuote {
  const all = selection.split(/\r?\n|\r/).map((line) => line.trimEnd())
  const first = all.findIndex((line) => line !== '')
  const lines = first < 0 ? [] : all.slice(first, all.findLastIndex((line) => line !== '') + 1)
  // An indent means something only beside other lines.
  if (lines.length === 1) lines[0] = lines[0].trim()
  return { author, excerpt: shortened(lines.join(' ').replace(/\s+/g, ' ').trim()), mention, lines, note: '', at: 0 }
}

/** What you said to a quote, without the spaces around it. */
export function quoteReply(quote: DraftQuote): string {
  return quote.note.trim()
}

/** The same words from the same author, whatever you said to them. */
export function isSameQuote(lhs: DraftQuote, rhs: DraftQuote): boolean {
  return lhs.author === rhs.author && (lhs.mention ?? null) === (rhs.mention ?? null) && JSON.stringify(lhs.lines) === JSON.stringify(rhs.lines)
}

/** `quotes` without those that went with a message. One may have moved while its files went up. */
export function withoutSent(quotes: readonly DraftQuote[], sent: readonly DraftQuote[]): DraftQuote[] {
  return quotes.filter((quote) => !sent.some((gone) => isSameQuote(gone, quote) && gone.note === quote.note && (gone.at === undefined) === (quote.at === undefined)))
}

/** Adds a quote after the ones waiting. The same words twice are one quote, and what you said to them the second time replaces what you said the first. */
export function addingQuote(quotes: readonly DraftQuote[], quote: DraftQuote): DraftQuote[] {
  const index = quotes.findIndex((item) => isSameQuote(item, quote))
  if (index < 0) return [...quotes, quote]
  if (quoteReply(quote) === '') return [...quotes]
  return quotes.map((item, place) => (place === index ? { ...item, note: quoteReply(quote) } : item))
}

/** You answered at least one quote, so there's a message even with the box empty. */
export function hasReplies(quotes: readonly DraftQuote[]): boolean {
  return quotes.some((quote) => quoteReply(quote) !== '')
}

/** Its `>` lines, the author's name on the first, then your answer to it. */
function block(quote: DraftQuote): string {
  const lines = quote.lines.map((line, index) => (index === 0 ? `> ${quote.author}: ${line}` : `> ${line}`))
  const reply = quoteReply(quote)
  return lines.join('\n') + (reply === '' ? '' : '\n\n' + reply)
}

/**
 * Your message with its quotes, in full. Ones you're replying to come first. One among your words
 * that starts a line, or has several of its own, is a quote of its own there, a blank line round it;
 * inside a sentence it's in quotation marks, so the sentence still reads. In a room it addresses each
 * quoted member once.
 */
export function quotedMessage(quotes: readonly DraftQuote[], text: string): string {
  if (quotes.length === 0) return text
  const parts = quotes.filter((quote) => quote.at === undefined).map((quote) => ({ words: block(quote), isQuote: true }))
  let words = ''
  let from = 0
  let splits = false
  const endWords = () => {
    if (words.trim() !== '') parts.push({ words: splits ? words.trim() : words, isQuote: false })
    words = ''
  }
  for (const quote of quotes.filter((each) => each.at !== undefined).sort((a, b) => a.at! - b.at!)) {
    words += text.slice(from, quote.at)
    from = Math.max(from, Math.min(quote.at!, text.length))
    if (quote.lines.length > 1 || /(?:^|\n)[^\S\n]*$/.test(words)) {
      splits = true
      endWords()
      parts.push({ words: block(quote), isQuote: true })
    } else words += `“${quote.lines[0] ?? ''}”`
  }
  words += text.slice(from)
  endWords()
  const mentions: string[] = []
  for (const quote of quotes) if (quote.mention && !mentions.includes(quote.mention)) mentions.push(quote.mention)
  if (mentions.length > 0) {
    const addressed = mentions.map((mention) => '@' + mention).join(' ')
    const first = parts.find((part) => !part.isQuote)
    if (first) first.words = `${addressed} ${first.words}`
    else parts.push({ words: addressed, isQuote: false })
  }
  return parts.map((part) => part.words).join('\n\n')
}

/** A sent message in the order it reads: quotes (each run of `> ` lines on one line) and your words between and after them. */
export type MessagePart = { kind: 'quote'; text: string } | { kind: 'text'; text: string }

/** `> Name: words`, as `block` writes a quote's first line. */
function startsQuote(line: string): boolean {
  return /^> [^:]{1,80}: .*$/.test(line)
}

const isBlank = (line: string) => line.trim() === ''

/** Only a message that starts with a quote has any, and only `> Name: ` starts one, so a Markdown quote of your own in the middle stays your words. */
export function messageParts(text: string): MessagePart[] {
  const lines = text.split('\n')
  const first = lines.find((line) => !isBlank(line))
  if (first === undefined || !startsQuote(first)) return text === '' ? [] : [{ kind: 'text', text }]
  const parts: MessagePart[] = []
  let words: string[] = []
  const endWords = () => {
    const joined = words.join('\n').trim()
    if (joined !== '') parts.push({ kind: 'text', text: joined })
    words = []
  }
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    // A quote follows a blank line, or starts the message.
    if (startsQuote(line) && (words.length === 0 || isBlank(words[words.length - 1]))) {
      endWords()
      const quoted: string[] = []
      // A blank quoted line can lose its last space on the way.
      while (index < lines.length && (lines[index].startsWith('> ') || lines[index] === '>')) quoted.push(lines[index++].slice(2))
      parts.push({ kind: 'quote', text: quoted.join(' ').replace(/\s+/g, ' ').trim() })
    } else {
      words.push(line)
      index++
    }
  }
  endWords()
  return parts
}

/** The quotes in a sent message, and your words around them, one after another. */
export function splitQuotes(text: string): { quotes: string[]; text: string } {
  const parts = messageParts(text)
  const quotes = parts.flatMap((part) => (part.kind === 'quote' ? [part.text] : []))
  if (quotes.length === 0) return { quotes: [], text }
  return { quotes, text: parts.flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join('\n\n') }
}
