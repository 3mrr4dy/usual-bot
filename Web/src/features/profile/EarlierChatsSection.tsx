/**
 * Port of UsualUI/Profile/EarlierChatsSection.swift: the profile's New Chat, the way to every
 * session (`showSessions`), and up to three of the chats this browser saw end, each opening
 * read-only. The gateway's own list is read only once Sessions opens. Bot Chats only: a room has no
 * chat of its own to start over. Under the chat's own section (`ChatModelSection`), above the page
 * rows, as on the Mac.
 */
import { MessagesSquare, Pin, SquarePen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ProfileSection } from '@/features/profile/ProfileParts'
import { registerProfileSection } from '@/features/profile/extensions'
import { sessionRow, type SessionRow } from '@/features/sessions/sessionList'
import { showSessions } from '@/features/sessions/Sessions'
import { useShell } from '@/features/shell/ShellContext'
import { dateText } from '@/features/thread/dateLabels'
import { askNewChat, showEarlierChat } from '@/features/thread/NewChat'
import { textDirection } from '@/lib/bidi'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { EarlierChat } from '@/model/chat/earlierChat'
import { freshChats, newChatUnavailable, offersNewChat } from '@/model/chat/freshChat'
import { type SessionLabels, sessionLabels } from '@/model/chat/sessionLabels'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'

const previewLimit = 3

/** Pinned chats first, then the newest. Each once, without archived ones or the chat in use. */
function previewRows(chats: readonly EarlierChat[], labels: SessionLabels, contactId: string, currentId: string | null): SessionRow[] {
  // A Bot renamed on the gateway can have the same chat kept under both IDs (`ChatKeeps.move`).
  const once = new Map(chats.map((chat) => [chat.id, chat]))
  return [...once.values()]
    .filter((chat) => chat.id !== currentId)
    .map((chat) => sessionRow({ ...chat, current: false, source: 'local' }, labels.get(contactId, chat.id)))
    .filter((row) => !row.archived)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.entry.endedAt - a.entry.endedAt)
    .slice(0, previewLimit)
}

function EarlierChatsSection({ gateway, contact }: { gateway: GatewayModel; contact: Contact }) {
  const shell = useShell()
  const thread = useThread(contact.kind === 'agent' ? contact.id : null)
  const keeps = useModel(chatKeeps(gateway))
  const labels = useModel(sessionLabels(gateway))
  useModel(freshChats(gateway))
  const rows = previewRows(keeps.earlier(contact.id), labels, contact.id, thread?.storedSessionId ?? null)
  const offered = thread && offersNewChat(contact, thread) ? thread : null
  if (!offered && rows.length === 0) return null
  const reason = offered ? newChatUnavailable(gateway, offered, contact.name) : null
  return (
    <ProfileSection
      title="Sessions"
      footer={reason ?? (offered ? 'A new chat starts without what was said. Earlier chats stay readable in All Sessions.' : undefined)}
    >
      {offered && (
        <Button
          type="button"
          variant="ghost"
          className="h-11 justify-start gap-2.5 rounded-none px-3.5 font-normal"
          disabled={reason !== null}
          aria-description={reason ?? 'Starts over without the earlier conversation'}
          onClick={() => askNewChat(shell, gateway, contact, offered)}
        >
          <SquarePen aria-hidden="true" className="size-4" />
          New Chat…
        </Button>
      )}
      {rows.map((row) => (
        <PreviewRow key={row.entry.id} row={row} open={() => showEarlierChat(shell, gateway, contact, row.entry)} />
      ))}
      {offered && (
        <Button
          type="button"
          variant="ghost"
          className="h-11 justify-start gap-2.5 rounded-none px-3.5 font-normal"
          aria-description="Search, name, pin and archive this Bot’s chats"
          onClick={() => showSessions(shell, gateway, contact, offered)}
        >
          <MessagesSquare aria-hidden="true" className="size-4" />
          All Sessions…
        </Button>
      )}
    </ProfileSection>
  )
}

function PreviewRow({ row: { entry, title, preview, pinned }, open }: { row: SessionRow; open: () => void }) {
  const when = entry.endedAt > 0 ? dateText(new Date(entry.endedAt)) : null
  return (
    <button
      type="button"
      aria-description="Opens it read-only"
      onClick={open}
      className="flex min-h-11 cursor-pointer flex-col justify-center gap-0.5 px-3.5 py-2 text-left outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
    >
      <span className="flex w-full items-center gap-2">
        {pinned && <Pin role="img" className="size-3 shrink-0 text-secondary-ink" aria-label="Pinned" />}
        <span dir={textDirection(title)} className="min-w-0 flex-1 truncate text-start text-[14px] text-ink">
          {title}
        </span>
      </span>
      {(when || preview) && (
        <span className="flex w-full gap-1.5 text-[12.5px] text-secondary-ink">
          {when && <span className="shrink-0">{when}</span>}
          {when && preview && <span aria-hidden="true">·</span>}
          {preview && (
            <span dir={textDirection(preview)} className="min-w-0 flex-1 truncate text-start">
              {preview}
            </span>
          )}
        </span>
      )}
    </button>
  )
}

registerProfileSection({ id: 'earlier-chats', render: ({ gateway, contact }) => <EarlierChatsSection gateway={gateway} contact={contact} /> })
