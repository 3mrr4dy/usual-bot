/** The ⌘K palette's earlier chats: each with its Bot and when it ended, opening read-only. */
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { CommandGroup, CommandItem } from '@/components/ui/command'
import type { EarlierSessionHit, EarlierSessionResults } from '@/features/sidebar/EarlierSessionsSearch'
import { Highlight } from '@/features/search/Highlight'
import { dateText } from '@/features/thread/dateLabels'
import { textDirection } from '@/lib/bidi'

export function EarlierSessions({ results, words, onOpen }: { results: EarlierSessionResults; /** What was searched for, folded, to mark it. */ words: string[]; onOpen: (hit: EarlierSessionHit) => void }) {
  const { hits, total } = results
  if (!hits.length) return null
  return (
    <CommandGroup heading={total > hits.length ? `Earlier chats (${hits.length} of ${total})` : 'Earlier chats'} className="p-0">
      {hits.map((hit) => (
        <EarlierSessionItem key={`${hit.contact.id}:${hit.chat.id}`} hit={hit} words={words} onOpen={() => onOpen(hit)} />
      ))}
    </CommandGroup>
  )
}

function EarlierSessionItem({ hit, words, onOpen }: { hit: EarlierSessionHit; words: string[]; onOpen: () => void }) {
  const { contact, chat, row } = hit
  const when = chat.endedAt > 0 ? dateText(new Date(chat.endedAt)) : null
  const spoken = [row.title, `earlier chat with ${contact.name}`, when, row.archived && 'archived', row.preview, 'opens read-only'].filter(Boolean).join(', ')
  return (
    <CommandItem value={`earlier:${contact.id}:${chat.id}`} onSelect={onOpen} aria-label={spoken} className="h-12 gap-3 px-2.5">
      <ContactAvatar contact={contact} members={[]} size={30} showsStatus={false} />
      <span className="flex min-w-0 flex-1 flex-col gap-px text-left" aria-hidden="true">
        <span className="flex min-w-0 items-baseline gap-2">
          <span dir={textDirection(row.title)} className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink"><Highlight text={row.title} words={words} /></span>
          {when && <span className="shrink-0 text-[12px] text-secondary-ink/75">{when}</span>}
        </span>
        <span className="flex min-w-0 gap-1 text-[12.5px] text-secondary-ink">
          <span dir={textDirection(contact.name)} className="max-w-[45%] shrink-0 truncate"><Highlight text={contact.name} words={words} /></span>
          {row.archived && <span className="shrink-0">· Archived</span>}
          {row.preview && (
            <>
              <span className="shrink-0">·</span>
              <span dir={textDirection(row.preview)} className="min-w-0 flex-1 truncate"><Highlight text={row.preview} words={words} /></span>
            </>
          )}
        </span>
      </span>
    </CommandItem>
  )
}
