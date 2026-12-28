/**
 * A reply as its blocks: its words and widgets in bubbles, and between them, on the page, each file
 * where the reply put it, with the images and documents its words name under them, each once.
 */
import { memo, type ReactNode } from 'react'
import { InlineWidget } from '@/features/thread/InlineWidget'
import { messageBlocks, namedFiles } from '@/features/thread/markdownBlocks'
import { MediaGroup, type MediaItem } from '@/features/thread/Media'
import { MessageMarkdown, type WidgetPlace } from '@/features/thread/MessageText'
import { detected, type DetectedItem } from '@/model/chat/detectedText'

type Part = { kind: 'words'; nodes: ReactNode[] } | { kind: 'media'; items: MediaItem[] }

const noItems: readonly DetectedItem[] = []

export const ReplyBody = memo(function ReplyBody({ text, place, spokenTexts, detects = false, said = null, bubble }: {
  text: string
  place: WidgetPlace | null
  spokenTexts?: Record<string, string>
  detects?: boolean
  said?: number | null
  /** Draws a run of words. `isFirst` and `isLast`: it starts or ends the reply, so it may meet its neighbours. */
  bubble: (words: ReactNode, ends: { isFirst: boolean; isLast: boolean }) => ReactNode
}) {
  const blocks = messageBlocks(text)
  // Not while it's still being written: the words change on every word that comes in.
  const items = detects ? detected(text, said) : noItems
  const shown = new Set(blocks.flatMap((block) => (block.kind === 'media' ? [block.path] : [])))
  const parts: Part[] = []
  const addWords = (node: ReactNode) => {
    const last = parts.at(-1)
    if (last?.kind === 'words') last.nodes.push(node)
    else parts.push({ kind: 'words', nodes: [node] })
  }
  const addMedia = (item: MediaItem) => {
    const last = parts.at(-1)
    if (last?.kind === 'media') last.items.push(item)
    else parts.push({ kind: 'media', items: [item] })
  }
  blocks.forEach((block, index) => {
    if (block.kind === 'markdown') {
      addWords(<MessageMarkdown key={`m${index}`} text={block.text} items={items} />)
      for (const path of namedFiles(block.text)) {
        if (shown.has(path)) continue
        shown.add(path)
        addMedia({ path })
      }
    } else if (block.kind === 'media') addMedia({ path: block.path, voice: block.voice, transcript: spokenTexts?.[block.path] })
    else addWords(<InlineWidget key={`w${index}${block.directive.file}`} directive={block.directive} place={place} />)
  })
  return (
    <div data-found-bubble={parts[0]?.kind === 'media' || undefined} className="flex w-full min-w-0 flex-col items-start gap-1 rounded-[14px]">
      {parts.map((part, index) =>
        part.kind === 'media' ? (
          <MediaGroup key={index} items={part.items} />
        ) : (
          <div key={index} className="contents">
            {bubble(<div className="flex min-w-0 flex-col gap-2">{part.nodes}</div>, { isFirst: index === 0, isLast: index === parts.length - 1 })}
          </div>
        )
      )}
    </div>
  )
})
