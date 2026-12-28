/**
 * Text as the Sessions, saved prompts, earlier-chat and Go To searches compare it. Besides case and
 * accents, Arabic is often typed without its exact letters: ى for ي, ه for ة, no hamza, Persian ی and
 * ک, a stretched word, or either set of digits. The sidebar's message search keeps the plain `fold`.
 */
import { fold, type TextRange } from '@/model/search/messageSearch'

/** Works a character at a time, so folding a text's characters one by one gives the same as folding it whole. */
export function foldForSearch(text: string): string {
  // `fold` already drops the vowel marks and the hamza on أ إ آ ؤ ئ.
  return fold(text)
    .replace(/[\u0621\u0640]/g, '') // ء and tatweel
    .replace(/[\u0649\u06cc]/g, '\u064a') // ى ی → ي
    .replace(/\u0629/g, '\u0647') // ة → ه
    .replace(/\u06a9/g, '\u0643') // ک → ك
    .replace(/\u0671/g, '\u0627') // ٱ → ا
    .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) & 0xf))
}

/** The words of a query, folded. */
export function searchWords(query: string): string[] {
  return foldForSearch(query).split(/\s+/).filter(Boolean)
}

/** Where `words` (from `searchWords`) are in `text` as written, in order. */
export function searchRanges(words: readonly string[], text: string): TextRange[] {
  let folded = ''
  const starts: number[] = []
  const ends: number[] = []
  let index = 0
  for (const character of text) {
    const next = index + character.length
    const piece = foldForSearch(character)
    // Marks after a letter belong to it, so a highlight doesn't cut them off.
    if (piece === '' && ends.length && /[\p{M}\u0640]/u.test(character)) ends[ends.length - 1] = next
    for (let unit = 0; unit < piece.length; unit += 1) {
      starts.push(index)
      ends.push(next)
    }
    folded += piece
    index = next
  }
  const ranges: TextRange[] = []
  for (const word of words) {
    if (!word) continue
    for (let at = folded.indexOf(word); at >= 0; at = folded.indexOf(word, at + word.length)) {
      ranges.push({ start: starts[at], end: ends[at + word.length - 1] })
    }
  }
  return ranges.sort((a, b) => a.start - b.start)
}
