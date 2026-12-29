/** An earlier chat's messages, read-only, with Find, Copy and Export over just this transcript. Opened by `showEarlierChat` (NewChat.tsx). */
import { ChevronDown, ChevronUp, Copy, Download, LoaderCircle, Search, TextQuote } from 'lucide-react'
import { type CSSProperties, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import { copyText } from '@/features/shell/chatLinks'
import { bubbleJoins } from '@/features/thread/bubbleGroups'
import { dateLabels } from '@/features/thread/dateLabels'
import { earlierMarkdown, earlierMatches, foldEarlier } from '@/features/thread/earlierTranscript'
import { NoticeLine } from '@/features/thread/FoldedLines'
import { ItemView } from '@/features/thread/ItemView'
import { textDirection } from '@/lib/bidi'
import { exportFileName, exportMimeTypes } from '@/model/chat/chatExport'
import type { EarlierChat, EarlierTranscript } from '@/model/chat/earlierChat'
import { findPlain } from '@/model/search/chatFind'
import { MessageSearch } from '@/model/search/messageSearch'

const sharingNote = 'Tool steps are left out. Check it for anything private before you share it.'

export interface OlderMessages {
  hasMore: boolean
  loading: boolean
  /** Why the last try failed. */
  problem: string | null
  load: () => void
}

export function EarlierChatReader({
  earlier,
  transcript,
  botName,
  accent,
  title,
  initialQuery = '',
  onUseContext,
  older = null
}: {
  earlier: EarlierChat
  transcript: EarlierTranscript
  botName: string
  /** The colour your messages have in this Bot's chat. */
  accent: string
  /** The name you gave this chat, if you did. */
  title: string | null
  initialQuery?: string
  /** Takes the words selected here, or the message Find is on. */
  onUseContext?: (text: string) => void
  /** Messages before these, a page at a time and only when asked. `null` when these were all there was to read. */
  older?: OlderMessages | null
}) {
  const items = transcript.items
  const [query, setQuery] = useState(initialQuery)
  // By message, not place: older ones loaded above mustn't move Find to another.
  const [picked, setPicked] = useState<number | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const rows = useRef(new Map<number, HTMLDivElement>())
  const matches = useMemo(() => earlierMatches(query, items), [query, items])
  const matched = useMemo(() => new Set(matches), [matches])
  const labels = useMemo(() => dateLabels(items), [items])
  const current = picked === null ? 0 : Math.max(0, matches.indexOf(picked))
  const shown = matches[current] ?? null
  const searching = MessageSearch.parse(foldEarlier(query)) !== null
  const count = !searching ? '' : matches.length ? `${current + 1} of ${matches.length}` : 'No matches'

  // Before the scroll to a match below: what you were reading stays where it was when messages arrive above it.
  const first = useRef(items[0]?.id)
  const asked = useRef(false)
  useLayoutEffect(() => {
    const before = first.current
    first.current = items[0]?.id
    const box = list.current
    if (box && before !== undefined && before !== items[0]?.id) {
      const row = rows.current.get(before)
      const scroller = scrollerOf(box)
      if (row && scroller) scroller.scrollTop += row.getBoundingClientRect().top - box.getBoundingClientRect().top
    }
    // The button that had the focus can go with the last page, or once there's a match.
    if (asked.current && box && (document.activeElement === document.body || document.activeElement === null)) box.focus({ preventScroll: true })
    asked.current = false
  }, [items])

  useEffect(() => setPicked(shown), [shown, picked])
  useEffect(() => {
    if (shown !== null) rows.current.get(shown)?.scrollIntoView({ block: 'start' })
  }, [shown])

  const step = (by: number) => {
    if (!matches.length) return
    const next = (current + by + matches.length) % matches.length
    setPicked(matches[next])
    // Again even when it's the same one, after scrolling away from an only match.
    rows.current.get(matches[next])?.scrollIntoView({ block: 'start' })
  }
  const copy = async () => {
    if (await copyText(earlierMarkdown(earlier, transcript, botName, title))) toast('Copied as Markdown', { description: sharingNote })
    else toast('Couldn’t copy. Use Export instead.')
  }
  const save = () => {
    download(earlierMarkdown(earlier, transcript, botName, title), exportFileName('markdown', botName, new Date(earlier.endedAt)))
    toast('Exported as Markdown', { description: sharingNote })
  }
  const addToMessage = () => {
    const selection = window.getSelection()
    const inside = selection && list.current?.contains(selection.anchorNode) && list.current.contains(selection.focusNode)
    const found = items.find((item) => item.id === shown)
    const text = (inside ? selection.toString().trim() : '') || (found ? findPlain(found) : null)
    if (text) onUseContext?.(text)
    else toast('Select some words, or find a message first.')
  }

  const noneYet = searching && matches.length === 0 && !!older?.hasMore
  const loadOlder = () => {
    asked.current = true
    older?.load()
  }
  if (items.length === 0 && !older?.hasMore) return <NoticeLine text="Nothing was said in this chat." />
  return (
    <>
      <div className="sticky -top-4 z-10 -mx-5 -my-2 flex flex-wrap items-center gap-1 bg-floating px-5 py-2">
        <div role="search" aria-label="Find in this earlier chat" className="flex min-w-0 flex-1 items-center gap-1">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full bg-selection px-3 focus-within:ring-2 focus-within:ring-ring/50 pointer-coarse:h-11">
            <Search className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
            <input
              value={query}
              dir={query ? textDirection(query) : undefined}
              placeholder="Find in this chat"
              aria-label="Find in this chat"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-secondary-ink"
              onChange={(event) => {
                setQuery(event.target.value)
                setPicked(null)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  // The sheet is a form: Return would press Done.
                  event.preventDefault()
                  if (!event.nativeEvent.isComposing) step(event.shiftKey ? -1 : 1)
                }
              }}
            />
            <span role="status" className="shrink-0 text-[12px] text-secondary-ink tabular-nums">
              {count}
            </span>
          </label>
          {searching && (
            <>
              <IconButton label="Previous match" look="plain" size={32} icon={ChevronUp} className="pointer-coarse:size-11!" disabled={!matches.length} onClick={() => step(-1)} />
              <IconButton label="Next match" look="plain" size={32} icon={ChevronDown} className="pointer-coarse:size-11!" disabled={!matches.length} onClick={() => step(1)} />
            </>
          )}
        </div>
        {/* Pressing it mustn't clear the words selected. */}
        {onUseContext && <IconButton label="Add to Message" tip="Add the selected words to your message" look="plain" size={32} icon={TextQuote} className="pointer-coarse:size-11!" onMouseDown={(event) => event.preventDefault()} onClick={addToMessage} />}
        <IconButton label="Copy Markdown" look="plain" size={32} icon={Copy} className="pointer-coarse:size-11!" onClick={() => void copy()} />
        <IconButton label="Export" tip="Export as Markdown" look="plain" size={32} icon={Download} className="pointer-coarse:size-11!" onClick={save} />
        {noneYet && older && <OlderRow older={older} onLoad={loadOlder} hint="No matches in the messages loaded so far. Load older ones to look further back." />}
      </div>
      {older && !noneYet && <OlderRow older={older} onLoad={loadOlder} />}
      <div ref={list} tabIndex={-1} role="group" aria-label="Messages" className="bot-chat flex flex-col gap-4 outline-none [overflow-anchor:none]" style={{ '--bot-accent': accent } as CSSProperties}>
        {items.map((item, index) => {
          const joined = bubbleJoins(items, index, { dates: labels, newLine: null, showingTools: true })
          return (
            <div
              key={item.id}
              ref={(row) => {
                if (row) rows.current.set(item.id, row)
                else rows.current.delete(item.id)
              }}
              aria-current={item.id === shown || undefined}
              className="relative flex scroll-mt-20 flex-col gap-4"
            >
              {matched.has(item.id) && (
                <span
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 -left-2.5 rounded-full ${item.id === shown ? 'w-1 bg-found-border' : 'w-[3px] bg-found-border/45'}`}
                />
              )}
              {labels.has(item.id) && <p className="text-center text-[12px] text-secondary-ink">{labels.get(item.id)}</p>}
              <ItemView item={item} scope={`earlier:${earlier.id}`} agentName={botName} joinsAbove={joined.above} joinsBelow={joined.below} />
            </div>
          )
        })}
      </div>
    </>
  )
}

/** Load Older Messages, above the oldest one here, or under Find with a hint when nothing matched yet. Keeps its height at the chat's start, so nothing below moves. */
function OlderRow({ older, onLoad, hint }: { older: OlderMessages; onLoad: () => void; hint?: string }) {
  return (
    <div className="flex min-h-8 w-full flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center text-[12.5px] text-secondary-ink pointer-coarse:min-h-11">
      {hint && <p role="status">{hint}</p>}
      {older.problem && <p role="alert" className="text-danger">{older.problem}</p>}
      {older.hasMore ? (
        // Not turned off while it loads, which would drop the focus.
        <Button type="button" variant="outline" size="sm" aria-disabled={older.loading} aria-busy={older.loading} onClick={() => !older.loading && onLoad()} className="rounded-full pointer-coarse:h-11">
          {older.loading && <LoaderCircle className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {older.loading ? 'Loading older messages…' : older.problem ? 'Try Again' : 'Load Older Messages'}
        </Button>
      ) : (
        <p>This is the start of the chat.</p>
      )}
    </div>
  )
}

/** What scrolls the reader: the sheet it's in. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent
  }
  return null
}

function download(content: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type: exportMimeTypes.markdown }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.style.display = 'none'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
