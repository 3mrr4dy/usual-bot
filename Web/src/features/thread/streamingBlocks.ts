/** An unfinished reply's paragraphs, lists and the like: where each ends, and which side the one being written starts on. */
import { parseMarkdownIntoBlocks } from 'streamdown'
import { textDirection } from '@/lib/bidi'

/** What comes next can still change these many of the last blocks: a paragraph becomes a heading, a list goes on after a gap. */
const unsettled = 2

/**
 * Splits a reply that only grows without reading it all again for each word: the blocks before the
 * last ones are kept as they were. A reply that changed, or has footnotes, is read whole.
 */
export class StreamingBlocks {
  private text = ''
  private blocks: string[] = []

  constructor(private readonly parse: (markdown: string) => string[] = parseMarkdownIntoBlocks) {}

  split(text: string): string[] {
    const kept = this.settled(text)
    const start = kept.reduce((sum, block) => sum + block.length, 0)
    const blocks = [...kept, ...this.parse(text.slice(start))]
    this.text = text
    // Only blocks that add up to the text say where the next ones start.
    this.blocks = blocks.reduce((sum, block) => sum + block.length, 0) === text.length ? blocks : []
    return blocks
  }

  private settled(text: string): string[] {
    if (this.blocks.length === 0 || !text.startsWith(this.text) || text.includes('[^')) return []
    let open = 0
    for (let at = this.blocks.length - 1; at >= 0; at--) {
      if (this.blocks[at].trim() !== '' && ++open === unsettled) return this.blocks.slice(0, at)
    }
    return []
  }
}

/** Words without an Arabic one yet: past these, the paragraph is in English. */
const fewLatin = 3
/** Words with one: past these, most of them say which way it goes. */
const fewMixed = 8

/**
 * Whether the paragraph being written stays on the right although its first words read left to
 * right. In an Arabic chat "Hermes هو…" would start on the left and jump across at its next words.
 */
export function startsRight(block: string, before: 'rtl' | 'ltr' | 'auto' | undefined): boolean {
  if (before !== 'rtl' || block.length > 200 || /^\s*(?:```|~~~|\||<|\$\$)/.test(block) || textDirection(block) !== 'ltr') return false
  const words = block.split(/\s+/).filter((word) => /\p{Letter}/u.test(word))
  return words.length < (words.some((word) => /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(word)) ? fewMixed : fewLatin)
}
