/**
 * Port of `ChatOutline` in UsualUI/Thread/ChatRail.swift: a long chat's landmarks, where each day
 * starts and each of your messages, for Go To. The web adds the headings in replies, so a long
 * answer's parts can be reached too.
 */
import type { ChatFinder } from '@/features/thread/chatFinder'
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import { plainMessage } from '@/model/chat/attachment'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { findPlain, letters } from '@/model/search/chatFind'

export interface OutlineHeading {
  text: string
  /** 1 to 6. */
  level: number
  /** Which of the message's headings with these same words it is, from 0. */
  occurrence: number
}

export interface OutlineMark {
  id: string
  /** The transcript item to go to. */
  item: number
  kind: 'day' | 'yours' | 'heading'
  /** A line of it: the day, your message or the heading. */
  title: string
  /** All its words, folded, for the search. */
  folded: string
  heading: OutlineHeading | null
}

/** A day and what's in it. `day` is `null` for messages without a date, and when a search leaves it out. */
export interface OutlineSection {
  id: string
  title: string
  day: OutlineMark | null
  marks: OutlineMark[]
}

const longest = 80

function short(text: string): string {
  const characters = Array.from(text)
  return characters.length > longest ? `${characters.slice(0, longest).join('')}…` : text
}

/** Something said: yours, a Bot's or a room member's. A day starts at one of these. */
const messages = new Set<TranscriptItem['content']['kind']>(['user', 'assistant', 'member', 'routine', 'botMessage', 'background', 'pluginCard'])

function replyText({ content }: TranscriptItem): string | null {
  switch (content.kind) {
    case 'assistant':
    case 'member':
      return content.text
    case 'routine':
      return content.output
    case 'background':
      return content.result
    default:
      return null
  }
}

/** The `#` headings of a reply, not the comments in its code. */
export function outlineHeadings(markdown: string): OutlineHeading[] {
  const headings: OutlineHeading[] = []
  const seen = new Map<string, number>()
  let fence: string | null = null
  for (const line of markdown.split(/\r?\n/)) {
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence !== null) {
      if (mark && mark[1].startsWith(fence) && mark[2].trim() === '') fence = null
      continue
    }
    if (mark) {
      fence = mark[1]
      continue
    }
    const found = /^ {0,3}(#{1,6})[ \t]+(.*)$/.exec(line)
    if (!found) continue
    const text = plainMessage(found[2].replace(/(^|[ \t]+)#+[ \t]*$/, ''))
    if (text === '') continue
    const key = letters(text)
    const occurrence = seen.get(key) ?? 0
    seen.set(key, occurrence + 1)
    headings.push({ text, level: found[1].length, occurrence })
  }
  return headings
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()

/** "Today", "Yesterday", "Monday" within a week, then "Mon, Oct 12", with the year once it's another year's. */
export function outlineDay(date: Date, now = new Date(), locale?: string): string {
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days > 0 && days < 7) return date.toLocaleDateString(locale, { weekday: 'long' })
  if (date.getFullYear() === now.getFullYear()) return date.toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' })
  return date.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' })
}

export function chatOutline(items: readonly TranscriptItem[], now = new Date(), locale?: string): OutlineSection[] {
  const sections: OutlineSection[] = []
  let previous: number | null = null
  const add = (mark: OutlineMark) => {
    if (sections.length === 0) sections.push({ id: 'undated', title: 'Undated', day: null, marks: [] })
    sections[sections.length - 1].marks.push(mark)
  }
  for (const item of items) {
    if (item.date !== null && messages.has(item.content.kind)) {
      const date = new Date(item.date)
      const day = startOfDay(date)
      if (day !== previous) {
        const title = outlineDay(date, now, locale)
        const id = `day:${item.id}`
        sections.push({ id, title, day: { id, item: item.id, kind: 'day', title, folded: foldForSearch(title), heading: null }, marks: [] })
      }
      previous = day
    }
    if (item.content.kind === 'user') {
      const text = findPlain(item) ?? 'Attachment'
      add({ id: `yours:${item.id}`, item: item.id, kind: 'yours', title: short(text), folded: foldForSearch(text), heading: null })
      continue
    }
    const reply = replyText(item)
    if (reply === null) continue
    outlineHeadings(reply).forEach((heading, index) => {
      add({ id: `heading:${item.id}:${index}`, item: item.id, kind: 'heading', title: short(heading.text), folded: foldForSearch(heading.text), heading })
    })
  }
  return sections
}

/** The marks holding every word of `query`, under their days. A day that matches keeps all of its marks. */
export function filterOutline(sections: readonly OutlineSection[], query: string): OutlineSection[] {
  const words = searchWords(query)
  if (words.length === 0) return [...sections]
  const matches = (mark: OutlineMark) => words.every((word) => mark.folded.includes(word))
  return sections.flatMap((section) => {
    if (section.day && matches(section.day)) return [section]
    const marks = section.marks.filter(matches)
    return marks.length === 0 ? [] : [{ ...section, day: null, marks }]
  })
}

/** The heading as the conversation shows it, or `null` when its row isn't built or reads differently. */
export function shownHeading(root: ParentNode, item: number, heading: OutlineHeading): HTMLElement | null {
  const words = letters(heading.text)
  const same = [...root.querySelectorAll<HTMLElement>(`[role="log"] [data-row-id="${item}"] :is(h1, h2, h3, h4, h5, h6)`)].filter((element) => letters(element.textContent ?? '') === words)
  return same[heading.occurrence] ?? null
}

/** Goes to the mark's message the way Find does, then to its heading: a long reply's middle can be far from it. */
export function goToMark(finder: ChatFinder, mark: OutlineMark) {
  finder.go(mark.item)
  const { heading } = mark
  if (!heading) return
  let frames = 0
  const wait = () => {
    // Another jump took over.
    if (finder.jump !== null && finder.jump !== mark.item) return
    // The conversation takes the jump once the row is built. Without a heading to show, the message stays in view.
    const element = finder.jump === null ? shownHeading(document, mark.item, heading) : null
    if (element) element.scrollIntoView({ block: 'center', behavior: 'instant' })
    else if (frames++ < 60) requestAnimationFrame(wait)
  }
  requestAnimationFrame(wait)
}
