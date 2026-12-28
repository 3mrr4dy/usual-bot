/**
 * A reply while it's written: what of it can show, how it comes in, and how the finished message
 * takes its place. The words come from `ThreadState.draft` only, which already leaves out the Bot's
 * reasoning and anything that could still be a silence marker.
 */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { isDeliveryMarker, parseBlocks, voiceMarker } from '@/features/thread/markdownBlocks'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { widgetOpening } from '@/model/chat/widgetDirective'

const directives = ['MEDIA:', widgetOpening, voiceMarker, '[[as_document]]']
/** A line that is only the start of some Markdown: "Total\n-" would flash as a heading. */
const onlyMarkup = /^[\s>]*(?:[-*+=_]+|\d+[.)]?|#{1,6}|`{1,2}|~{1,2})?\s*$/
/** One word that may turn out to be a file's path, which shows as the file. */
const maybePath = /^[`"']?\/\S*$/

/** Whether the line being written should wait for the rest of it. */
function waits(line: string): boolean {
  const trimmed = line.trim()
  if (onlyMarkup.test(line) || maybePath.test(trimmed) || isDeliveryMarker(trimmed)) return true
  return directives.some((directive) => directive.startsWith(trimmed) || trimmed.startsWith(directive))
}

/**
 * The Markdown of an unfinished reply that can show: without its files and widgets, which come with
 * the finished message, and without a last line that could still become one.
 */
export function streamingMarkdown(draft: string): string {
  const lines = draft.replace(/\r\n?/g, '\n').split('\n')
  const inFence = lines.slice(0, -1).filter((line) => /^\s*(?:```|~~~)/.test(line)).length % 2 === 1
  if (inFence) {
    // The closing fence, partly here, isn't code.
    if (/^\s*(?:`{1,2}|~{1,2})$/.test(lines[lines.length - 1])) lines.pop()
  } else {
    if (waits(lines[lines.length - 1])) lines.pop()
    else if (lines[lines.length - 1].trimStart().startsWith('|')) {
      // A table comes in by whole rows, once its header has the line under it that makes it a table.
      lines.pop()
      const rows = lines.length - 1 - lines.findLastIndex((line) => !line.trimStart().startsWith('|'))
      if (rows === 1) lines.pop()
    }
  }
  let text = lines.join('\n')
  // An HTML comment never shows, so neither does one still open.
  const comment = text.lastIndexOf('<!--')
  if (!inFence && comment >= 0 && !text.includes('-->', comment)) text = text.slice(0, comment)
  return parseBlocks(text)
    .flatMap((block) => (block.kind === 'markdown' ? [block.text] : []))
    .join('\n\n')
}

/** Slowest pace, in characters a second. */
const slowest = 45
/** What waits comes in over about this long (ms), so the words keep up with any model. */
const catchUp = 240
/** Time between updates (ms): each one parses the last paragraph again. */
const step = 32
/** A word longer than this comes in parts, as text without spaces does. */
const longestWord = 24

/** `target` a little further than `shown`, up to the end of a word: Arabic letters change shape as a word grows. */
export function revealed(shown: string, target: string, elapsed: number): string {
  if (!target.startsWith(shown)) return target
  const waiting = target.length - shown.length
  const count = Math.max((slowest * elapsed) / 1000, (waiting * elapsed) / catchUp, 1)
  const least = Math.min(shown.length + Math.ceil(count), target.length)
  let end = least
  while (end < target.length && end - least < longestWord && !/\s/.test(target[end])) end += 1
  if (end - least === longestWord) end = least
  // Never half an emoji, or a letter without its marks.
  while (end < target.length && (/^(?:\p{M}|\p{Emoji_Modifier}|\u200d|[\udc00-\udfff])/u.test(target.slice(end, end + 2)) || target[end - 1] === '\u200d')) end += 1
  return target.slice(0, end)
}

/** `target` as it comes in, evenly. What was there when the view opened shows at once; `still` shows everything at once. */
export function useRevealed(target: string, still: boolean): string {
  const [kept, setKept] = useState(target)
  const latest = useRef(target)
  // Another stretch of the reply, or one that lost its last line, doesn't start over.
  const shown = still || !target.startsWith(kept) ? target : kept
  const behind = shown.length < target.length
  useLayoutEffect(() => {
    latest.current = target
  }, [target])
  useEffect(() => {
    if (!behind) setKept(shown)
  }, [behind, shown])
  useEffect(() => {
    if (!behind) return
    let last = performance.now()
    let frame = requestAnimationFrame(function next(now) {
      if (now - last >= step) {
        const elapsed = Math.min(now - last, 100)
        last = now
        setKept((words) => revealed(words, latest.current, elapsed))
      }
      frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
  }, [behind])
  return shown
}

/** A pause in the words this long (ms) says what the Bot is doing under them: writing a file for a tool can take a minute. */
const pauseShown = 2500

/** Whether nothing was added to `words` for a while. */
export function usePaused(words: string, writing: boolean): boolean {
  const [paused, setPaused] = useState<string | null>(null)
  useEffect(() => {
    if (!writing) return
    const timer = setTimeout(() => setPaused(words), pauseShown)
    return () => clearTimeout(timer)
  }, [words, writing])
  return writing && paused === words
}

/**
 * The finished message takes the place of the one being written without coming in again
 * (`useArrivalMotion` settles every new reply). It runs in a parent of the transcript, so after the
 * motion starts and before the page is painted. `drawn`: words of the reply were on screen.
 */
export function useSealedInPlace({ content, drawn, load, items, streams }: { content: RefObject<HTMLElement | null>; drawn: RefObject<boolean>; load: number; items: readonly TranscriptItem[]; streams: boolean }) {
  const before = useRef({ load, items })
  useLayoutEffect(() => {
    const last = before.current
    before.current = { load, items }
    if (drawn.current && last.load === load && last.items !== items) {
      const newest = last.items[last.items.length - 1]?.id ?? -1
      const sealed = items.find((item) => item.id > newest && item.content.kind === 'assistant')
      const row = sealed && content.current?.querySelector(`[data-row-id="${sealed.id}"]`)
      // jsdom has no Web Animations. A CSS animation is the message's own, such as a spinner.
      if (row && typeof row.getAnimations === 'function') for (const motion of row.getAnimations({ subtree: true })) if (!('animationName' in motion)) motion.cancel()
    }
    if (!streams) drawn.current = false
  })
}
