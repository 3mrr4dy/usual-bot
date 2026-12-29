/**
 * Port of `ContactList.rowMenu` (UsualUI/Contacts/ContactList.swift) and ReadMarking.swift: a chat's
 * menu in the sidebar, on right-click, touch and hold, and its ⋯ button.
 *
 * What you do often is a row: Mark as Read or Unread (a room only Mark as Read, and only in this
 * browser: rooms have no read time in Hermes), Pin, the profile and a Bot's tools. The rest is one
 * level down, so the menu fits without scrolling: Snooze, Notifications, where to file it, Share,
 * and Manage Bot or Manage Room, which has Pause, Hide Bot and what features add with
 * `registerRowMenu` (Rename…, Change Picture…, Delete…). A snoozed chat offers Bring Back Now in
 * place of pinning and filing: it comes back first.
 */
import { ArrowLeft, ArrowLeftRight, ArrowRight, EyeOff, Folder, FolderMinus, FolderPlus, Mail, MailOpen, Moon, Pin, PinOff, Share, SlidersHorizontal, Sunrise, UserRound, Wrench } from 'lucide-react'
import { announce } from '@/components/announce'
import { type MenuEntry, separator, submenu } from '@/components/menu'
import { describeError } from '@/gateway/errors'
import { type Contact, hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { hideBot } from '@/features/sidebar/botActions'
import { alertMenuEntries } from '@/features/notifications/ChatAlertsControls'
import { pauseMenuEntries } from '@/features/pause/Pausing'
import { snoozeLengths, snoozeEnd, snoozesOf } from '@/model/sidebar/snoozes'
import { snoozeChoice, snoozedUntilWords } from '@/model/sidebar/snoozeWording'
import { markRoomRead } from '@/model/sidebar/unread'

export interface RowMenuContext {
  gateway: GatewayModel
  contact: Contact
  /** The pinned chats in tile order when it's a tile's menu, for Move Left and Move Right. The rail and a search list them as rows and leave that out. */
  pinned: string[]
  /** Opens the chat with its profile, or the room's details, beside it. */
  openDetails?: (contact: Contact) => void
  /** Shows a Bot's tools and the profile it runs on. */
  showTools?: (contact: Contact) => void
  /** Files the chat under a new section and starts naming it. */
  newSection: (contact: Contact) => void
  /** A change that failed, in words, for a toast. */
  failed: (problem: string) => void
  /** The chat's Bot went from the sidebar (hidden or deleted): close its chat if it's open. */
  removed: (contact: Contact) => void
}

export type RowMenuProvider = (context: RowMenuContext) => MenuEntry[]

const providers: RowMenuProvider[] = []
const leading: RowMenuProvider[] = []

/** Adds items to every chat's menu: under Manage, or under Share with `first`. Call it once, when your module loads. */
export function registerRowMenu(provider: RowMenuProvider, options: { first?: boolean } = {}) {
  if (options.first) leading.push(provider)
  else providers.push(provider)
}

export function rowMenuEntries(context: RowMenuContext): MenuEntry[] {
  const { gateway, contact } = context
  const entries: MenuEntry[] = []
  if (contact.kind === 'agent') {
    entries.push(
      hasUnread(contact)
        ? { kind: 'item', label: 'Mark as Read', icon: MailOpen, onSelect: () => gateway.markRead(contact) }
        : {
            kind: 'item',
            label: 'Mark as Unread',
            icon: Mail,
            onSelect: () => {
              gateway.markUnread(contact)
              announce('Marked as unread')
            }
          }
    )
  } else if (hasUnread(contact)) {
    entries.push({ kind: 'item', label: 'Mark as Read', icon: MailOpen, onSelect: () => markRoomRead(gateway, contact.id) })
  }
  if (contact.snoozedUntil !== undefined) entries.push(...snoozeEntries(context))
  else {
    entries.push(pinEntry(context))
    if (!contact.isPinned) entries.push(...snoozeEntries(context))
  }
  // Bot Chats and rooms alike: a room's members can be just as chatty.
  entries.push(...alertMenuEntries(gateway, contact))
  if (contact.snoozedUntil === undefined) entries.push(...placeEntries(context))
  entries.push(separator, ...detailsEntries(context), separator)
  entries.push(...submenu('Share', Share, provided(leading, context)))
  entries.push(...submenu(contact.kind === 'agent' ? 'Manage Bot' : 'Manage Room', SlidersHorizontal, manageEntries(context)))
  return entries
}

/** What features add. One that fails leaves its own items out, not the menu. */
function provided(from: RowMenuProvider[], context: RowMenuContext): MenuEntry[] {
  return from.flatMap((provider) => {
    try {
      const added = provider(context)
      return added.length ? [separator, ...added] : []
    } catch (error) {
      console.error('[usual-bot] A sidebar menu item failed', error)
      return []
    }
  })
}

function detailsEntries({ gateway, contact, openDetails, showTools }: RowMenuContext): MenuEntry[] {
  const isBot = contact.kind === 'agent'
  const entries: MenuEntry[] = []
  if (openDetails) entries.push({ kind: 'item', label: isBot ? 'View Profile' : 'Room Details', icon: UserRound, onSelect: () => openDetails(contact) })
  if (isBot && showTools) {
    // They're read from the chat's live session, which it has once it's been opened here.
    const ready = gateway.isDemo || !!gateway.existingThread(contact.id)?.sessionId
    entries.push({ kind: 'item', label: 'Tools and profile', icon: Wrench, disabled: !ready, detail: ready ? undefined : 'Open this chat first', onSelect: () => showTools(contact) })
  }
  return entries
}

/** Changing the Bot or room itself, with what deletes it last. */
function manageEntries(context: RowMenuContext): MenuEntry[] {
  const { gateway, contact } = context
  const added = provided(providers, context)
  const isDestructive = (entry: MenuEntry) => entry.kind === 'item' && entry.destructive === true
  if (contact.kind !== 'agent') {
    const last = added.findIndex(isDestructive)
    return last < 0 ? added : [...added.slice(0, last), separator, ...added.slice(last)]
  }
  const unavailable = gateway.botEditingUnavailable
  const entries: MenuEntry[] = [
    ...added.filter((entry) => !isDestructive(entry)),
    separator,
    ...pauseMenuEntries(gateway, contact),
    {
      kind: 'item',
      label: 'Hide Bot',
      icon: EyeOff,
      disabled: unavailable !== null,
      onSelect: () => {
        hideBot(gateway, contact).then(
          () => context.removed(contact),
          (error: unknown) => context.failed(describeError(error))
        )
      }
    },
    separator,
    ...added.filter(isDestructive)
  ]
  if (unavailable) entries.push({ kind: 'note', label: unavailable })
  return entries
}

/** Snooze's choices, or Bring Back Now for a snoozed chat. A pinned chat is kept in view on purpose, so it has neither. Snoozes stay in this browser. */
function snoozeEntries({ gateway, contact }: RowMenuContext): MenuEntry[] {
  const snoozes = snoozesOf(gateway)
  if (contact.snoozedUntil !== undefined) {
    return [
      {
        kind: 'item',
        label: 'Bring Back Now',
        icon: Sunrise,
        onSelect: () => {
          snoozes.wake(contact.id)
          announce(`${contact.name} is back`)
        }
      }
    ]
  }
  return [
    {
      kind: 'sub',
      label: 'Snooze',
      icon: Moon,
      entries: [
        ...snoozeLengths.map(
          (length): MenuEntry => ({
            kind: 'item',
            label: snoozeChoice(length),
            onSelect: () => {
              snoozes.snooze(contact.id, length)
              announce(`${contact.name} snoozed ${snoozedUntilWords(snoozeEnd(length, Date.now()))}`)
            }
          })
        ),
        separator,
        { kind: 'note', label: 'Snoozes stay in this browser' }
      ]
    }
  ]
}

function pinEntry({ gateway, contact }: RowMenuContext): MenuEntry {
  const { sections } = gateway
  return contact.isPinned
    ? { kind: 'item', label: 'Unpin', icon: PinOff, onSelect: () => sections.setPinned(false, contact) }
    : { kind: 'item', label: 'Pin', icon: Pin, onSelect: () => sections.setPinned(true, contact) }
}

/** Where a chat goes: its section, or a tile's place. A pinned chat shows in no section, so it's filed again once it's unpinned. */
function placeEntries({ gateway, contact, pinned, newSection }: RowMenuContext): MenuEntry[] {
  const sections = gateway.sections
  if (contact.isPinned) {
    const index = pinned.indexOf(contact.id)
    if (pinned.length < 2 || index < 0) return []
    return submenu('Move Pinned Chat', ArrowLeftRight, [
      { kind: 'item', label: 'Move Left', icon: ArrowLeft, disabled: index === 0, onSelect: () => sections.movePinned(contact.id, pinned[index - 1], pinned) },
      {
        kind: 'item',
        label: 'Move Right',
        icon: ArrowRight,
        disabled: index === pinned.length - 1,
        onSelect: () => sections.movePinned(contact.id, pinned[index + 1], pinned)
      }
    ])
  }
  if (!sections.sections.length) return [{ kind: 'item', label: 'Move to New Section', icon: FolderPlus, onSelect: () => newSection(contact) }]
  const entries: MenuEntry[] = [
    ...sections.sections
      .filter((section) => section.id !== contact.sectionId)
      .map((section): MenuEntry => ({ kind: 'item', label: section.name, icon: Folder, onSelect: () => sections.move(contact, section) })),
    separator,
    { kind: 'item', label: 'New Section', icon: FolderPlus, onSelect: () => newSection(contact) }
  ]
  if (sections.sections.some((section) => section.id === contact.sectionId)) {
    entries.push({ kind: 'item', label: 'Remove from Section', icon: FolderMinus, onSelect: () => sections.move(contact, null) })
  }
  return [{ kind: 'sub', label: 'Move to Section', icon: Folder, entries }]
}
