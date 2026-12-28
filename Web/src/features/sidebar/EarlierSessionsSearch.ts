/**
 * The earlier chats a ⌘K search finds: any Bot's, by the name you gave one or its last message. Only
 * what this browser already keeps (`chatKeeps`, `sessionLabels`), so typing asks the gateway nothing.
 */
import { sessionRow, type SessionRow } from '@/features/sessions/sessionList'
import { foldForSearch, searchWords } from '@/lib/arabicSearch'
import { chatKeeps } from '@/model/chat/chatKeeps'
import type { EarlierChat } from '@/model/chat/earlierChat'
import { sessionLabels } from '@/model/chat/sessionLabels'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export interface EarlierSessionHit {
  contact: Contact
  chat: EarlierChat
  row: SessionRow
}

export interface EarlierSessionResults {
  hits: EarlierSessionHit[]
  /** How many match, those past the limit included. */
  total: number
}

/** The most the palette lists, so the messages under them stay near. */
export const earlierSessionLimit = 6

/** What's kept is read from localStorage unchecked. */
function isReadable(chat: EarlierChat | null): chat is EarlierChat {
  return !!chat && typeof chat.id === 'string' && chat.id !== '' && Number.isFinite(chat.endedAt) && (chat.preview == null || typeof chat.preview === 'string')
}

/**
 * Every word has to match, and one of them the chat itself: a Bot's name alone finds the Bot, but
 * with it "atlas invoices" finds only that Bot's. Pinned first, archived last, then the newest.
 */
export function findEarlierSessions(gateway: GatewayModel, contacts: Iterable<Contact>, query: string, limit = earlierSessionLimit): EarlierSessionResults {
  const words = searchWords(query)
  if (!words.length) return { hits: [], total: 0 }
  const keeps = chatKeeps(gateway)
  const labels = sessionLabels(gateway)
  const found: EarlierSessionHit[] = []
  for (const contact of contacts) {
    if (contact.kind !== 'agent') continue
    const name = foldForSearch(contact.name)
    // The chat in use opens as the Bot's chat, not read-only.
    const inUse = gateway.threads.get(contact.id)?.storedSessionId
    const seen = new Set<string>()
    for (const chat of keeps.earlier(contact.id)) {
      if (!isReadable(chat) || chat.id === inUse || seen.has(chat.id)) continue
      seen.add(chat.id)
      const row = sessionRow({ ...chat, current: false, source: 'local' }, labels.get(contact.id, chat.id))
      const text = foldForSearch([row.title, row.preview].filter(Boolean).join('\n'))
      if (words.some((word) => text.includes(word)) && words.every((word) => text.includes(word) || name.includes(word))) found.push({ contact, chat, row })
    }
  }
  const rank = ({ row }: EarlierSessionHit) => (row.archived ? 2 : row.pinned ? 0 : 1)
  found.sort((a, b) => rank(a) - rank(b) || b.chat.endedAt - a.chat.endedAt)
  return { hits: found.slice(0, limit), total: found.length }
}
