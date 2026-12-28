/** What the earlier-chat reader does with its transcript: finding words in it, and writing it out as Markdown. Web only. */
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { foldForSearch } from '@/lib/arabicSearch'
import { type EarlierChat, type EarlierTranscript, earlierChatTitle } from '@/model/chat/earlierChat'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import { findPlain } from '@/model/search/chatFind'
import { MessageSearch } from '@/model/search/messageSearch'

/** The reader's name for the folding every one of these searches shares. */
export const foldEarlier = foldForSearch

/** The items that hold every word of `query`, oldest first, as the reader shows them. */
export function earlierMatches(query: string, items: readonly TranscriptItem[]): number[] {
  const search = MessageSearch.parse(foldEarlier(query))
  if (!search) return []
  return items.flatMap((item) => {
    const plain = findPlain(item)
    return plain !== null && search.matches(foldEarlier(plain)) ? [item.id] : []
  })
}

/** A date with its time, in full: an export is read long after "Today" stops being true. */
export function fullDate(date: number, locale?: string): string {
  return new Date(date).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
}

/** When the chat ran: "8 Dec 2026, 09:10 to 9 Dec 2026, 14:05", or only its end when its start isn't known. */
export function earlierSpan(earlier: EarlierChat, transcript: EarlierTranscript | null, locale?: string): string {
  // The oldest message shown isn't the chat's first when older ones are missing.
  const first = transcript && !transcript.isCut ? (transcript.items.find((item) => item.date !== null)?.date ?? null) : null
  const start = earlier.startedAt ?? first
  const end = fullDate(earlier.endedAt, locale)
  return start === null ? `Ended ${end}` : `${fullDate(start, locale)} to ${end}`
}

/** Who an item is from and its words, for the export; `null` for tool steps and the like. */
function entry(content: Content, botName: string): { heading: string; text: string } | null {
  switch (content.kind) {
    case 'user':
      return { heading: 'You', text: content.text }
    case 'assistant':
    case 'member':
      return { heading: botName, text: content.text }
    case 'notice':
      return { heading: 'Notice', text: content.text }
    case 'output':
      return { heading: 'Command output', text: fenced(content.text) }
    case 'background':
      return { heading: `Background task: ${content.task}`, text: content.result }
    case 'result':
      return { heading: content.title, text: content.detail }
    case 'routine':
      return { heading: `Routine: ${content.name}`, text: content.output }
    case 'botMessage':
      return { heading: content.from, text: content.text }
    case 'pluginCard':
      return { heading: content.plugin || 'Plugin', text: content.text }
    default:
      return null
  }
}

/** A code block whose fence is longer than any run of backticks inside it. */
function fenced(text: string): string {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}\n${text}\n${fence}`
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** This transcript as Markdown: its title, when it ran, and each message under who wrote it and when. */
export function earlierMarkdown(earlier: EarlierChat, transcript: EarlierTranscript, botName: string, title: string | null = null, locale?: string): string {
  const blocks = [`# ${oneLine(title ?? earlierChatTitle(earlier, locale))}`, `Chat with ${oneLine(botName)}. ${earlierSpan(earlier, transcript, locale)}.`]
  if (transcript.isCut) blocks.push('Only the newest messages are here. Older ones are missing.')
  for (const item of transcript.items) {
    const found = entry(item.content, botName)
    if (!found || !found.text.trim()) continue
    blocks.push(`## ${oneLine(found.heading)}${item.date === null ? '' : ` · ${fullDate(item.date, locale)}`}`, found.text.trim())
  }
  return `${blocks.join('\n\n')}\n`
}

/** Why the chat couldn't be read, and what to do about it. */
export function earlierProblem(error: unknown, online: boolean): string {
  if (!online) return 'You’re not connected to this gateway, and earlier chats are kept there. Reconnect, then try again.'
  if (error instanceof GatewayHTTPFailure && error.status === 404) return 'The gateway couldn’t find this chat. It may have been deleted there.'
  return `Couldn’t open this chat: ${describeError(error)}`
}
