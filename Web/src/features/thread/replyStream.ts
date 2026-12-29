/**
 * A reply while it's written: what of it can show, how it comes in, and how the finished message
 * takes its place. The words come from `ThreadState.draft` only, which already leaves out the Bot's
 * reasoning and anything that could still be a silence marker.
 */
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { lightenTail } from '@/features/thread/freshInk'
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
  // Neither does the start of one, nor emphasis or code with nothing in it yet.
  if (!inFence) text = text.replace(/<(?:!-?)?$/, '').replace(/(^|\s)(?:[*_]{1,3}|~{1,2}|`{1,2})$/, '$1')
  return parseBlocks(text)
    .flatMap((block) => (block.kind === 'markdown' ? [block.text] : []))
    .join('\n\n')
}

/** Slowest pace, in characters a second. */
const slowest = 45
/** What waits comes in evenly over the time until more is expected, within these (ms): long enough to join bursts, short enough that little is left when the message ends. */
const shortestSpread = 180
const longestSpread = 480
/** Words further apart than this (ms) are a pause, which says nothing about the pace. */
const longestGap = 1000
/** A last word with nothing after it waits this long (ms) for the rest of it. */
const settles = 90
/** A joined script's letters change shape as the rest of a word comes, so its last word waits past the usual time between words, up to this (ms). */
const settlesJoined = 400
const joined = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mongolian}\p{Script=Nko}\p{Script=Adlam}]\p{M}*$/u
/** Time between updates (ms), and on a machine that can't keep up with that. */
const step = 32
const slowStep = 80
/** An update may take one part in this many of the time until the next, so typing and scrolling stay quick beside a long list. */
const share = 4
/** A word longer than this comes in parts, as an address does. */
const longestWord = 24
const spaceless = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u

/** How long (ms) the last word of `target` waits for the rest of it, when words come `gap` apart. */
export function settleTime(target: string, gap: number): number {
  return joined.test(target.slice(-8)) ? Math.min(Math.max(gap * 1.5, settles), settlesJoined) : settles
}

/** Whether a word ends at `end`. Scripts without spaces can stop after any letter. */
function endsWord(text: string, end: number): boolean {
  return (end < text.length && /\s/.test(text[end])) || (end > 0 && (/\s/.test(text[end - 1]) || spaceless.test(text[end - 1])))
}

/** What `shown` and `target` share, up to the end of a word. */
function shared(shown: string, target: string): string {
  if (target.startsWith(shown)) return shown
  if (shown.startsWith(target)) return target
  let end = 0
  while (shown[end] === target[end]) end += 1
  while (end > 0 && !endsWord(target, end)) end -= 1
  return target.slice(0, end)
}

/**
 * `target` about `count` characters further than `shown`, up to the end of a word: Arabic letters
 * change shape as a word grows. `settled`: the last word is whole; otherwise it waits.
 */
export function revealed(shown: string, target: string, count: number, settled = true): string {
  const from = shared(shown, target).length
  const least = Math.min(from + Math.max(Math.ceil(count), 1), target.length)
  let end = least
  while (end < target.length && end - least < longestWord && !/\s/.test(target[end]) && !spaceless.test(target[end - 1])) end += 1
  if (end - least === longestWord) end = least
  if (!settled && end === target.length && !/[\s.,:;!?…،؛؟)\]}]$/.test(target)) {
    let start = end
    while (start > from && end - start <= longestWord && !endsWord(target, start)) start -= 1
    if (end - start <= longestWord) end = start
  }
  // Never half an emoji, or a letter without its marks.
  while (end > from && end < target.length && (/^(?:\p{M}|\p{Emoji_Modifier}|\u200d|[\udc00-\udfff])/u.test(target.slice(end, end + 2)) || target[end - 1] === '\u200d')) end += 1
  return target.slice(0, end)
}

/**
 * `target` as it comes in, evenly. What was there when the view opened shows at once. `instant` shows
 * all there is at each update, still no more often than the page can use.
 */
export function useRevealed(target: string, instant: boolean): string {
  const [kept, setKept] = useState(target)
  // Words that changed keep what they share. Another stretch of the reply starts with its first word, so its bubble never empties.
  const shown = target.startsWith(kept) ? kept : shared(kept, target) || revealed('', target, 1)
  const behind = shown.length < target.length
  /** `credit`: characters that may come in now, below zero after a long word. `rate`: characters a ms. `due`: when all that has come should show. `began`, `cost`: when an update started, and how long they take. */
  const pace = useRef({ shown, target, credit: 1, rate: slowest / 1000, due: 0, gap: shortestSpread, arrived: -Infinity, ran: -Infinity, began: 0, cost: 0 })
  useLayoutEffect(() => {
    const at = pace.current
    at.shown = shown
    // The words are in the page by now, and not yet painted.
    if (at.began > 0) at.cost += (performance.now() - at.began - at.cost) * 0.5
    at.began = 0
  }, [shown])
  useLayoutEffect(() => {
    const now = performance.now()
    const at = pace.current
    if (target === at.target) return
    const gap = now - at.arrived
    if (at.target !== '' && target.startsWith(at.target) && gap < longestGap) at.gap += (gap - at.gap) * 0.3
    at.arrived = now
    at.target = target
    const spread = Math.min(Math.max(at.gap * 1.2, shortestSpread), longestSpread)
    at.rate = Math.max(slowest / 1000, (target.length - at.shown.length) / spread)
    at.due = now + spread
  }, [target])
  useEffect(() => {
    if (!behind) setKept(shown)
  }, [behind, shown])
  useEffect(() => {
    if (!behind) return
    const at = pace.current
    // The time with nothing to show pays for the last word, but doesn't save up for a jump.
    const started = performance.now()
    at.credit = Math.min(at.credit + at.rate * Math.min(started - at.ran, longestGap), 1)
    at.ran = started
    let drew = started - step
    let before = started
    let every = step
    let frame = requestAnimationFrame(function next(now) {
      const late = now - before
      before = now
      // Frames that come late are a machine that needs longer for each update.
      every = late > 50 ? slowStep : Math.max(step, every - 1)
      if (now - drew >= Math.max(every, Math.min(at.cost * share, slowStep))) {
        drew = now
        const elapsed = Math.max(now - at.ran, 0)
        const left = at.due - at.ran
        at.ran = now
        // A page that draws slowly takes longer steps instead of falling behind: it's all there when due.
        const behindBy = at.target.length - at.shown.length
        at.credit += Math.max(at.rate * Math.min(elapsed, 100), left > 0 ? behindBy * Math.min(elapsed / left, 1) : 0)
        // Nor does a long word that came in early hold back the last ones.
        if (elapsed >= left) at.credit = Math.max(at.credit, behindBy)
        // Nothing was drawn for a while, as in a hidden tab: what came meanwhile is there on return.
        const words = instant || elapsed > longestGap ? at.target : at.credit > 0 ? revealed(at.shown, at.target, at.credit, now - at.arrived >= settleTime(at.target, at.gap)) : at.shown
        if (words !== at.shown) {
          at.credit = instant || elapsed > longestGap ? 0 : at.credit - (words.length - at.shown.length)
          at.shown = words
          at.began = performance.now()
          setKept(words)
        } else at.credit = Math.min(at.credit, 1)
      }
      frame = requestAnimationFrame(next)
    })
    return () => cancelAnimationFrame(frame)
  }, [behind, instant])
  return shown
}

/** A pause in the words this long (ms) says what the Bot is doing under them: writing a file for a tool can take a minute. */
const pauseShown = 2500
/** A tool that's known to run says so sooner (ms), still long enough that a quick one doesn't flicker. */
const toolShown = 700

/** Whether nothing was added to `words` for a while. `busy`: a tool is running. */
export function usePaused(words: string, writing: boolean, busy = false): boolean {
  const [paused, setPaused] = useState<string | null>(null)
  useEffect(() => {
    if (!writing) return
    const timer = setTimeout(() => setPaused(words), busy ? toolShown : pauseShown)
    return () => clearTimeout(timer)
  }, [words, writing, busy])
  return writing && paused === words
}

/**
 * The finished message takes the place of the one being written without coming in again
 * (`useArrivalMotion` settles every new reply). It runs in a parent of the transcript, so after the
 * motion starts and before the page is painted. `drawn`: words of the reply were on screen. `written`:
 * those words, when the ones it ends with should settle into ink as the rest did.
 */
export function useSealedInPlace({ content, drawn, written, load, items, streams }: { content: RefObject<HTMLElement | null>; drawn: RefObject<boolean>; written?: RefObject<string>; load: number; items: readonly TranscriptItem[]; streams: boolean }) {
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
      if (row && written?.current && sealed.content.kind === 'assistant') {
        const words = [...row.querySelectorAll<HTMLElement>('[data-message-words]')].at(-1)
        const shown = written.current.trimEnd()
        if (words && sealed.content.text.startsWith(shown)) lightenTail(words, sealed.content.text.trimEnd().length - shown.length)
      }
    }
    if (!streams) {
      drawn.current = false
      if (written) written.current = ''
    }
  })
}
