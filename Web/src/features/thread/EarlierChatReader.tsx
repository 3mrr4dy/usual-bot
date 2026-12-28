/** An earlier chat's messages, read-only, with Find, Copy and Export over just this transcript. Opened by `showEarlierChat` (NewChat.tsx). */
import { ChevronDown, ChevronUp, Copy, Download, Search, TextQuote } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { copyText } from '@/features/shell/chatLinks'
import { dateLabels } from '@/features/thread/dateLabels'
import { earlierMarkdown, earlierMatches, foldEarlier } from '@/features/thread/earlierTranscript'
import { NoticeLine } from '@/features/thread/FoldedLines'
import { ItemView } from '@/features/thread/ItemView'
import { textDirection } from '@/lib/bidi'
import { exportFileName, exportMimeTypes } from '@/model/chat/chatExport'
import type { EarlierChat, EarlierTranscript } from '@/model/chat/earlierChat'
import { findPlain } from '@/model/search/chatFind'
import { MessageSearch } from '@/model/search/messageSearch'

export function EarlierChatReader({
  earlier,
  transcript,
  botName,
  title,
  initialQuery = '',
  onUseContext
}: {
  earlier: EarlierChat
  transcript: EarlierTranscript
  botName: string
  /** The name you gave this chat, if you did. */
  title: string | null
  initialQuery?: string
  /** Takes the words selected here, or the message Find is on. */
  onUseContext?: (text: string) => void
}) {
  const items = transcript.items
  const [query, setQuery] = useState(initialQuery)
  const [current, setCurrent] = useState(0)
  const [status, setStatus] = useState<string | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const rows = useRef(new Map<number, HTMLDivElement>())
  const matches = useMemo(() => earlierMatches(query, items), [query, items])
  const matched = useMemo(() => new Set(matches), [matches])
  const labels = useMemo(() => dateLabels(items), [items])
  const shown = matches[current] ?? null
  const searching = MessageSearch.parse(foldEarlier(query)) !== null
  const count = !searching ? '' : matches.length ? `${current + 1} of ${matches.length}` : 'No matches'

  useEffect(() => {
    if (shown !== null) rows.current.get(shown)?.scrollIntoView({ block: 'start' })
  }, [shown])

  const step = (by: number) => {
    if (!matches.length) return
    const next = (current + by + matches.length) % matches.length
    setCurrent(next)
    // Again even when it's the same one, after scrolling away from an only match.
    rows.current.get(matches[next])?.scrollIntoView({ block: 'start' })
  }
  const say = (words: string) => {
    setStatus(words)
    announce(words)
  }
  const copy = async () => {
    say((await copyText(earlierMarkdown(earlier, transcript, botName, title))) ? 'Copied as Markdown.' : 'Couldn’t copy. Use Export instead.')
  }
  const save = () => {
    download(earlierMarkdown(earlier, transcript, botName, title), exportFileName('markdown', botName, new Date(earlier.endedAt)))
    say('Exported as Markdown.')
  }
  const addToMessage = () => {
    const selection = window.getSelection()
    const inside = selection && list.current?.contains(selection.anchorNode) && list.current.contains(selection.focusNode)
    const found = items.find((item) => item.id === shown)
    const text = (inside ? selection.toString().trim() : '') || (found ? findPlain(found) : null)
    if (text) onUseContext?.(text)
    else say('Select some words, or find a message first.')
  }

  if (items.length === 0) return <NoticeLine text="Nothing was said in this chat." />
  return (
    <>
      <div className="sticky -top-4 z-10 -mx-5 flex flex-col gap-1.5 border-b border-border bg-floating px-5 py-2">
        <div role="search" aria-label="Find in this earlier chat" className="flex items-center gap-1">
          <label className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border border-border px-3 focus-within:ring-[3px] focus-within:ring-ring/50">
            <Search className="size-3.5 shrink-0 text-secondary-ink" aria-hidden="true" />
            <input
              value={query}
              dir={textDirection(query)}
              placeholder="Find in this chat"
              aria-label="Find in this chat"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none max-[699.98px]:text-[16px]"
              onChange={(event) => {
                setQuery(event.target.value)
                setCurrent(0)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  // The sheet is a form: Return would press Done.
                  event.preventDefault()
                  if (!event.nativeEvent.isComposing) step(event.shiftKey ? -1 : 1)
                } else if (event.key === 'Escape' && query) {
                  event.preventDefault()
                  event.stopPropagation()
                  setQuery('')
                  setCurrent(0)
                }
              }}
            />
            <span role="status" className="shrink-0 text-[12px] text-secondary-ink tabular-nums">
              {count}
            </span>
          </label>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Previous match" disabled={!matches.length} onClick={() => step(-1)}>
            <ChevronUp aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Next match" disabled={!matches.length} onClick={() => step(1)}>
            <ChevronDown aria-hidden="true" />
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => void copy()}>
            <Copy aria-hidden="true" />
            Copy Markdown
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={save}>
            <Download aria-hidden="true" />
            Export
          </Button>
          {onUseContext && (
            // Pressing it mustn't clear the words selected.
            <Button type="button" variant="ghost" size="sm" onMouseDown={(event) => event.preventDefault()} onClick={addToMessage}>
              <TextQuote aria-hidden="true" />
              Add to Message
            </Button>
          )}
        </div>
        <p className="text-[12px] text-secondary-ink">{status ?? 'Copy and Export leave out tool steps. Secrets in messages aren’t hidden.'}</p>
      </div>
      <div ref={list} className="flex flex-col gap-3.5">
        {items.map((item) => (
          <div
            key={item.id}
            ref={(row) => {
              if (row) rows.current.set(item.id, row)
              else rows.current.delete(item.id)
            }}
            aria-current={item.id === shown || undefined}
            className="relative flex scroll-mt-32 flex-col gap-3.5"
          >
            {matched.has(item.id) && (
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute inset-y-0 -left-2.5 rounded-full ${item.id === shown ? 'w-1 bg-found-border' : 'w-[3px] bg-found-border/45'}`}
              />
            )}
            {labels.has(item.id) && <p className="text-center text-[12px] text-secondary-ink">{labels.get(item.id)}</p>}
            <ItemView item={item} scope={`earlier:${earlier.id}`} agentName={botName} />
          </div>
        ))}
      </div>
    </>
  )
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
