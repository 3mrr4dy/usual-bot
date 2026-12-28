/**
 * Which of a room's messages stand together: several in a row from one member, or from you. A run
 * shows its writer's face and name once, on its first message, so a glance tells who's speaking.
 */
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import type { BubbleJoins } from '@/features/thread/bubbleGroups'

/** Who wrote a message, as a key; `null` for anything that isn't one (a notice, a tool line), which ends a run. */
function writer(item: TranscriptItem | undefined): string | null {
  if (item?.content.kind === 'user') return 'you'
  return item?.content.kind === 'member' ? `member ${item.content.id}` : null
}

/** `shown` are the items on screen, in order. `startsAfresh`: a date, the NEW line or a quote stands over the message, parting it from the one before. */
export function runJoins(shown: readonly TranscriptItem[], startsAfresh: (item: TranscriptItem) => boolean): Map<number, BubbleJoins> {
  const joins = new Map<number, BubbleJoins>()
  shown.forEach((item, index) => {
    const who = writer(item)
    if (who === null) return
    const [before, after] = [shown[index - 1], shown[index + 1]]
    joins.set(item.id, {
      above: writer(before) === who && !startsAfresh(item),
      below: after !== undefined && writer(after) === who && !startsAfresh(after)
    })
  })
  return joins
}
