/** One chat in the Sessions list: its name, when it was last used, and its last words or the ones a search found. */
import { Archive, ArchiveRestore, Ellipsis, Pencil, Pin, PinOff, TextQuote } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import type { HistoryHit } from '@/features/sessions/searchHistory'
import { type SessionRow, shortWhen } from '@/features/sessions/sessionList'
import { searchRanges } from '@/lib/arabicSearch'
import { textDirection } from '@/lib/bidi'
import type { SessionLabel } from '@/model/chat/sessionLabels'
import type { TextRange } from '@/model/search/messageSearch'

interface RowProps {
  row: SessionRow
  /** The words searched for, folded, to mark in its name. */
  words: readonly string[]
  /** What a search found in its messages, in place of its last words. */
  hit: HistoryHit | null
  agentName: string
  /** A search lists archived chats too, and says which they are. */
  tellsArchived: boolean
  open: () => void
  rename: () => void
  setLabel: (change: SessionLabel, said: string) => void
  /** Continue in Current Chat…, on an earlier chat. */
  proceed: () => void
}

export function SessionRowView({ row, words, hit, agentName, tellsArchived, open, rename, setLabel, proceed }: RowProps) {
  const { entry, title, preview, pinned, archived } = row
  const when = shortWhen(entry.endedAt)
  const items: MenuEntry[] = []
  if (!entry.current) items.push({ kind: 'item', label: 'Continue in Current Chat…', icon: TextQuote, onSelect: proceed }, separator)
  items.push({ kind: 'item', label: 'Rename…', icon: Pencil, onSelect: rename })
  if (!entry.current) {
    if (!archived) {
      items.push(
        pinned
          ? { kind: 'item', label: 'Unpin', icon: PinOff, onSelect: () => setLabel({ pinned: false }, 'Unpinned') }
          : { kind: 'item', label: 'Pin', icon: Pin, onSelect: () => setLabel({ pinned: true }, 'Pinned') }
      )
    }
    items.push(
      archived
        ? { kind: 'item', label: 'Restore', icon: ArchiveRestore, onSelect: () => setLabel({ archived: false }, 'Restored') }
        : { kind: 'item', label: 'Archive', icon: Archive, onSelect: () => setLabel({ archived: true }, 'Archived') }
    )
  }
  items.push({ kind: 'note', label: 'Saved in this browser only' })
  return (
    <div className="session-row relative flex items-center rounded-[12px] hover:bg-selection has-[[aria-expanded=true]]:bg-selection">
      <button
        type="button"
        data-session-open={entry.id}
        aria-current={entry.current || undefined}
        aria-description={entry.current ? 'Goes back to this chat' : 'Opens it to read'}
        onClick={open}
        className="flex min-h-12 min-w-0 flex-1 cursor-pointer flex-col justify-center gap-0.5 rounded-[12px] px-3 py-2 text-start outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span className="flex w-full items-center gap-2">
          {pinned && !entry.current && <Pin className="size-3 shrink-0 text-secondary-ink" aria-label="Pinned" />}
          {tellsArchived && archived && <Archive className="size-3 shrink-0 text-secondary-ink" aria-label="Archived" />}
          <span dir={textDirection(title)} className="min-w-0 flex-1 truncate text-start text-[14px] leading-5 text-ink">
            <Marked text={title} matches={searchRanges(words, title)} />
          </span>
          {entry.current ? (
            <span className="session-when flex shrink-0 items-center gap-1.5 text-[12px] text-secondary-ink">
              <span className="size-1.5 rounded-full bg-online" aria-hidden="true" />
              Current
            </span>
          ) : (
            when && <span className="session-when shrink-0 text-[12px] text-secondary-ink tabular-nums">{when}</span>
          )}
        </span>
        {hit ? (
          <span dir={textDirection(hit.snippet)} className="line-clamp-2 w-full text-start text-[12.5px] leading-[18px] break-words text-secondary-ink">
            <bdi>{hit.author === 'you' ? 'You' : agentName}</bdi>: <Marked text={hit.snippet} matches={hit.matches} />
          </span>
        ) : (
          preview && (
            <span dir={textDirection(preview)} className="w-full truncate text-start text-[12.5px] leading-[18px] text-secondary-ink">
              <Marked text={preview} matches={searchRanges(words, preview)} />
            </span>
          )
        )}
      </button>
      {/* A chat the gateway hasn't stored yet has no ID to keep a name under. */}
      {entry.id && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" className="session-more rounded-full text-secondary-ink hover:text-ink" aria-label={`More for ${title}`} data-session-menu={entry.id}>
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="bg-floating shadow-float">
            <DropdownMenuEntries entries={items} />
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

export function RenameForm({ row, save, cancel }: { row: SessionRow; save: (name: string) => void; cancel: () => void }) {
  const [name, setName] = useState(row.title)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // After the menu that opened this has let go of focus.
    const timer = setTimeout(() => {
      field.current?.focus()
      field.current?.select()
    }, 0)
    return () => clearTimeout(timer)
  }, [])
  return (
    <form
      className="flex min-h-12 flex-wrap items-center gap-2 rounded-[12px] bg-selection p-2"
      onSubmit={(event) => {
        event.preventDefault()
        const next = name.trim()
        // An unchanged name isn't kept: it may be the chat's last message, which moves on.
        if (next === row.title) cancel()
        else save(next)
      }}
    >
      <Input
        ref={field}
        aria-label="Session name"
        placeholder="Leave empty for its own name"
        maxLength={120}
        value={name}
        dir={textDirection(name)}
        onChange={(event) => setName(event.target.value)}
        className="h-8 min-w-[160px] flex-1 pointer-coarse:h-11"
      />
      <Button type="button" variant="ghost" size="sm" className="pointer-coarse:h-11" onClick={cancel}>
        Cancel
      </Button>
      <Button type="submit" size="sm" className="pointer-coarse:h-11">
        Save
      </Button>
    </form>
  )
}

/** `text` with the words searched for in bold. */
function Marked({ text, matches }: { text: string; matches: readonly TextRange[] }) {
  const parts: ReactNode[] = []
  let cursor = 0
  for (const { start, end } of matches) {
    if (start < cursor) continue
    parts.push(
      text.slice(cursor, start),
      <b key={start} className="font-semibold text-ink">
        {text.slice(start, end)}
      </b>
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
