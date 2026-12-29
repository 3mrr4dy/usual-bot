/**
 * Words picked from a message, inside the text you're writing. The box is a plain text field, so
 * typing, undo, input methods and a phone's keyboard stay the browser's own. A quote is a short run
 * of characters in it (its token: “the first few wor…”), kept whole by `useInlineQuotes`, on a soft
 * pill with a small speech bubble drawn behind them (`QuotedWords.tsx`).
 *
 * Tokens live only in the field. The draft keeps your words alone and says where each quote goes
 * (`DraftQuote.at`), so nothing that reads, syncs or sends a draft ever meets one.
 */
import { shownDirection } from '@/features/composer/composerBidi'
import { isSameQuote } from '@/features/composer/quotes'
import type { DraftQuote } from '@/model/drafts'

/** An isolate, so an Arabic quote in an English line (or the other way) moves none of the words round it. */
const opens = { ltr: '\u2066', rtl: '\u2067', auto: '\u2068' }
const close = '\u2069'
/** The speech bubble's room, and the pill's at its other end. None of a token's spaces may break a line. */
export const tokenSlot = '\u2007\u2007'
const tail = '\u202f'
/** Has no width: tells two quotes that read alike apart. */
const joiner = '\u2060'

const maxWords = 5
/** In letters; a Chinese character or an emoji is as wide as two. */
const maxWidth = 20

const wide = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60]|\p{Extended_Pictographic}/u
const letters = (text: string) => (typeof Intl.Segmenter === 'function' ? Array.from(new Intl.Segmenter().segment(text), (each) => each.segment) : [...text])

/** The first few words of a quote, with "…" when there's more. */
export function quoteLabel(quote: DraftQuote): string {
  // Marks that turn text would reach past the token.
  const words = quote.lines.join(' ').replace(/[\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069]/g, '').split(/\s+/).filter(Boolean)
  let label = ''
  let width = 0
  for (const letter of letters(words.slice(0, maxWords).join(' '))) {
    width += wide.test(letter) ? 2 : 1
    if (width > maxWidth) break
    label += letter
  }
  return label === words.join(' ') ? label : `${label.trimEnd()}…`
}

export function quoteToken(quote: DraftQuote): string {
  const label = quoteLabel(quote)
  return opens[shownDirection(label)] + tokenSlot + `“${label.replace(/ /g, '\u00a0')}”` + tail + joiner.repeat(quote.twin ?? 0) + close
}

export const isInline = (quote: DraftQuote): quote is DraftQuote & { at: number } => quote.at !== undefined

/** `quote` with a token no other quote in `known` has. */
export function toldApart(quote: DraftQuote, known: Iterable<DraftQuote>): DraftQuote {
  const others = [...known].filter((other) => !isSameQuote(other, quote)).map(quoteToken)
  let twin = 0
  while (others.includes(quoteToken({ ...quote, twin }))) twin += 1
  const { twin: _, ...rest } = quote
  return twin === 0 ? rest : { ...rest, twin }
}

/** What the field holds, in order: your words, and quotes with where their tokens start and end. */
export type FieldPiece = { quote: null; text: string } | { quote: DraftQuote; text: string; start: number; end: number }

export function fieldPieces(text: string, quotes: readonly DraftQuote[]): FieldPiece[] {
  const pieces: FieldPiece[] = []
  let from = 0
  let length = 0
  const addWords = (to: number) => {
    if (to > from) pieces.push({ quote: null, text: text.slice(from, to) })
    length += Math.max(0, to - from)
    from = Math.max(from, to)
  }
  for (const quote of quotes.filter(isInline).sort((a, b) => a.at - b.at)) {
    addWords(Math.min(quote.at, text.length))
    const token = quoteToken(quote)
    pieces.push({ quote, text: token, start: length, end: length + token.length })
    length += token.length
  }
  addWords(text.length)
  return pieces
}

export function fieldText(text: string, quotes: readonly DraftQuote[]): string {
  return fieldPieces(text, quotes)
    .map((piece) => piece.text)
    .join('')
}

function sharedStart(a: string, b: string): number {
  let count = 0
  while (count < a.length && count < b.length && a[count] === b[count]) count += 1
  return count
}

function sharedEnd(a: string, b: string): number {
  let count = 0
  while (count < a.length && count < b.length && a[a.length - 1 - count] === b[b.length - 1 - count]) count += 1
  return count
}

/**
 * The field's value read back into your words and the quotes among them. `known`: every quote this
 * box has held, as undo brings back one you deleted. A token with a piece missing goes altogether: a
 * phone's Backspace takes one character of it, and half a quote is nobody's words.
 */
export function readField(value: string, known: readonly DraftQuote[]): { text: string; quotes: DraftQuote[] } {
  if (known.length === 0) return { text: value, quotes: [] }
  const tokens = known.map((quote) => ({ quote, token: quoteToken(quote) }))
  const quotes: DraftQuote[] = []
  let text = ''
  let index = 0
  while (index < value.length) {
    const letter = value[index]
    if (letter === opens.ltr || letter === opens.rtl || letter === opens.auto) {
      const whole = tokens.find(({ token }) => value.startsWith(token, index))
      if (whole) {
        quotes.push({ ...whole.quote, at: text.length })
        index += whole.token.length
        continue
      }
      const rest = value.slice(index)
      const broken = Math.max(...tokens.map(({ token }) => sharedStart(rest, token)))
      // The mark alone may be your own.
      if (broken > 1) {
        index += broken
        continue
      }
    } else if (letter === close) {
      const since = text.slice(quotes.at(-1)?.at ?? 0) + letter
      const broken = Math.max(...tokens.map(({ token }) => sharedEnd(since, token)))
      if (broken > 1) {
        text = text.slice(0, text.length - (broken - 1))
        index += 1
        continue
      }
    }
    text += letter
    index += 1
  }
  return { text, quotes }
}

/** Where `caret` in `value` is once broken tokens are gone. */
export function settledCaret(value: string, caret: number, known: readonly DraftQuote[]): number {
  const before = readField(value.slice(0, caret), known)
  return fieldText(before.text, before.quotes).length
}

interface Selected {
  start: number
  end: number
}

/**
 * A selection moved off the inside of tokens, given where it was: the cursor steps over one, the way
 * it was going, and a selection takes in or lets go of a whole one.
 */
export function offTokens(now: Selected, last: Selected, tokens: readonly Selected[]): Selected {
  const inside = (at: number) => tokens.find((token) => at > token.start && at < token.end)
  const from = inside(now.start)
  const to = inside(now.end)
  if (now.start === now.end) {
    if (!from) return now
    const forward = last.end <= from.start || (last.start < from.end && now.start - from.start >= from.end - now.start)
    const at = forward ? from.end : from.start
    return { start: at, end: at }
  }
  return {
    start: from ? (now.start > last.start ? from.end : from.start) : now.start,
    end: to ? (now.end < last.end ? to.start : to.end) : now.end
  }
}

/** A selection of the field as other apps paste it: quotes in full. */
export function plainText(value: string, known: readonly DraftQuote[]): string {
  const { text, quotes } = readField(value, known)
  return fieldPieces(text, quotes)
    .map((piece) => (piece.quote ? piece.quote.lines.join('\n') : piece.text))
    .join('')
}
