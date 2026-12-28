import type { ReactNode } from 'react'
import { searchRanges } from '@/lib/arabicSearch'
import type { TextRange } from '@/model/search/messageSearch'

/**
 * `text` with what you searched for marked in it. A fill, not bold: a heavier weight in the middle
 * of an Arabic word breaks the letters' joins.
 */
export function Highlight({ text, words, ranges }: { text: string; /** Folded, from `searchWords`. */ words?: readonly string[]; ranges?: readonly TextRange[] }) {
  const parts: ReactNode[] = []
  let cursor = 0
  for (const { start, end } of ranges ?? searchRanges(words ?? [], text)) {
    // Two words can overlap, such as "in" inside "invoices".
    if (end <= cursor) continue
    const from = Math.max(start, cursor)
    parts.push(
      text.slice(cursor, from),
      <mark key={from} className="rounded-[3px] bg-found-fill text-ink">
        {text.slice(from, end)}
      </mark>
    )
    cursor = end
  }
  return (
    <>
      {parts}
      {text.slice(cursor)}
    </>
  )
}
