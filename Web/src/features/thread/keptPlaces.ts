/**
 * Where you were reading in each chat, for as long as this page is open: going to another chat and
 * back finds the same message in the same spot, as the Mac's kept transcripts do. A chat left at its
 * end opens at its end.
 */
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { firstVisible, visibleTop } from '@/features/thread/readingPlace'

interface Place {
  load: number
  /** How many messages there were. */
  count: number
  item: number
  /** The message's top, from the top of the conversation. */
  offset: number
}

const places = new Map<string, Place>()

/** Keeps the place as a chat closes. `scroller` is null at its end, where there's nothing to keep. */
export function keepPlace(key: string, load: number, items: readonly TranscriptItem[], scroller: HTMLElement | null) {
  places.delete(key)
  const content = scroller?.firstElementChild
  if (!scroller || !content || !scroller.clientHeight) return
  let row = firstVisible(content, visibleTop(scroller))?.row ?? null
  // The way in and the live reply are rows too, but no message's.
  while (row && !row.hasAttribute('data-row-id')) row = row.nextElementSibling
  if (!row) return
  places.set(key, { load, count: items.length, item: Number(row.getAttribute('data-row-id')), offset: row.getBoundingClientRect().top - scroller.getBoundingClientRect().top })
}

/** The place kept for a chat; `moved` when more came in since. `null` when it was at its end, or loaded afresh: its messages are numbered again. */
export function keptPlace(key: string, load: number, items: readonly TranscriptItem[]): { item: number; offset: number; moved: boolean } | null {
  const place = places.get(key)
  if (!place || place.load !== load || !items.some((item) => item.id === place.item)) return null
  return { item: place.item, offset: place.offset, moved: items.length > place.count }
}
