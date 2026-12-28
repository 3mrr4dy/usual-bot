/** Text as every search in the app compares it: the sidebar's, the palette's, Sessions, saved prompts, earlier chats and Go To. The folding itself, Arabic spelling included, is `fold`'s. */
import { fold, rangesOf, type TextRange } from '@/model/search/messageSearch'

/** Works a character at a time, so folding a text's characters one by one gives the same as folding it whole. */
export const foldForSearch = fold

/** The words of a query, folded. */
export function searchWords(query: string): string[] {
  return fold(query).split(/\s+/).filter(Boolean)
}

/** Where `words` (from `searchWords`) are in `text` as written, in order. */
export function searchRanges(words: readonly string[], text: string): TextRange[] {
  return rangesOf(words, text)
}
