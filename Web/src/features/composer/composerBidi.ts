/**
 * Which way the words in the composer read. Only the text turns: the box, its buttons and its chips
 * stay where they are, and what's typed is saved and sent exactly as typed.
 */
import { useState } from 'react'
import { textDirection } from '@/lib/bidi'

export type Direction = ReturnType<typeof textDirection>

/**
 * The direction for a whole field. A field has one, so it's given only when every line with letters
 * agrees: then a line that starts with a link or inline code, and a new empty line, stay on the text’s
 * side. Otherwise `auto`, where the browser gives each line its own.
 */
export function fieldDirection(text: string): Direction {
  let shared: Direction = 'auto'
  for (const line of text.split('\n')) {
    if (!/\p{L}/u.test(line)) continue
    const direction = textDirection(line)
    if (direction === 'auto' || (shared !== 'auto' && direction !== shared)) return 'auto'
    shared = direction
  }
  return shared
}

/** The direction for text shown as one run, its line breaks folded: a quote, a queued message, a name. */
export function shownDirection(text: string): Direction {
  return textDirection(text.replace(/\s+/g, ' '))
}

/**
 * `dir` for an editable field. It holds still while an input method composes, so the caret and the
 * candidate window don't jump mid-word.
 */
export function useFieldDirection(text: string) {
  const [held, setHeld] = useState<Direction | null>(null)
  return {
    dir: text === '' ? 'auto' : (held ?? fieldDirection(text)),
    onCompositionStart: () => setHeld(fieldDirection(text)),
    onCompositionEnd: () => setHeld(null)
  }
}
