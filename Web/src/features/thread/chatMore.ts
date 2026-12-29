/**
 * Port of the chat-handling items in ThreadPane.swift's `moreMenu` and RoomPane.swift's iPhone More
 * menu, for the phone's ⋯: Find in Chat (or Room) once the conversation has loaded, then for Bot Chats
 * Go To and Sessions, their tools, Share (its link, window and export) and New Chat….
 */
import { AppWindow, History, Link, ListTree, type LucideIcon, Search, Share, ShieldCheck, SquarePen, Wrench } from 'lucide-react'
import { showApprovalSettings } from '@/features/thread/ApprovalSettings'
import { showSessionTools } from '@/features/thread/SessionTools'
import { showSessions } from '@/features/sessions/Sessions'
import { showChatOutline } from '@/features/thread/ChatOutline'
import { type MenuEntry, separator, submenu } from '@/components/menu'
import { chatLinkEntries, copyChatLink, openChatWindow } from '@/features/shell/chatLinks'
import type { ShellUI } from '@/features/shell/ShellContext'
import { type ChatFinder, useLoadedFinder } from '@/features/thread/chatFinder'
import { askExportChat } from '@/features/thread/ExportChatSheet'
import { askNewChat } from '@/features/thread/NewChat'
import type { ChatThread } from '@/model/chat/ChatThread'
import { offersExport } from '@/model/chat/chatExport'
import { newChatUnavailable, offersNewChat } from '@/model/chat/freshChat'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export function useChatMoreEntries(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread | null): () => MenuEntry[] {
  const finder = useLoadedFinder(contact.id)
  return () => {
    const entries: MenuEntry[] = []
    if (finder) entries.push({ kind: 'item', label: findTitle(contact), icon: Search, onSelect: () => openAfterMenu(finder) })
    if (thread && contact.kind === 'agent') {
      if (finder) entries.push({ kind: 'item', label: 'Go To…', icon: ListTree, onSelect: () => showChatOutline(shell, gateway, contact, thread) })
      entries.push(
        { kind: 'item', label: 'Sessions…', icon: History, onSelect: () => showSessions(shell, gateway, contact, thread) },
        separator,
        { kind: 'item', label: 'Tools and profile', icon: Wrench, onSelect: () => showSessionTools(shell, gateway, contact.id) },
        { kind: 'item', label: 'Approvals…', icon: ShieldCheck, onSelect: () => showApprovalSettings(shell, gateway, contact.id) }
      )
    } else entries.push(separator)
    const share = chatLinkEntries(gateway.id, contact.id)
    if (contact.kind === 'agent' && offersExport(gateway, thread)) {
      share.push({ kind: 'item', label: 'Export Chat…', icon: Share, onSelect: () => askExportChat(shell, gateway, contact, thread) })
    }
    entries.push(...submenu('Share', Share, share))
    if (thread && offersNewChat(contact, thread)) {
      // There, but dimmed with its reason while it can't start.
      const reason = newChatUnavailable(gateway, thread, contact.name)
      entries.push({ kind: 'item', label: 'New Chat…', icon: SquarePen, disabled: reason !== null, detail: reason ?? undefined, onSelect: () => askNewChat(shell, gateway, contact, thread) })
    }
    return entries
  }
}

function findTitle(contact: Contact): string {
  return contact.kind === 'room' ? 'Find in Room' : 'Find in Chat'
}

/** A menu or the palette gives focus back to what had it once it has gone, after its closing animation: the find field takes it after that. */
function openAfterMenu(finder: ChatFinder) {
  let frames = 0
  const wait = () => {
    // A second at most, in case something else stays open.
    if (document.querySelector('[role="menu"], [role="dialog"][data-state="open"]') && frames++ < 60) {
      requestAnimationFrame(wait)
      return
    }
    requestAnimationFrame(() => finder.open())
  }
  requestAnimationFrame(wait)
}

export interface PaletteChatAction {
  id: string
  title: string
  icon: LucideIcon
  keys?: string
  run: () => void
}

/** The palette's actions for the chat or room on screen (File ▸ New Chat, Open in New Window and Copy Link, Edit ▸ Find on the Mac). */
export function paletteChatActions(
  shell: ShellUI,
  gateway: GatewayModel,
  contact: Contact | null,
  thread: ChatThread | null,
  finder: ChatFinder | null,
  options: { wide: boolean; findKeys?: string; exportKeys?: string; sessionKeys?: string; outlineKeys?: string; newChatKeys?: string }
): PaletteChatAction[] {
  if (!contact) return []
  const actions: PaletteChatAction[] = []
  if (thread && contact.kind === 'agent') {
    actions.push({ id: 'sessions', title: 'Sessions…', keys: options.sessionKeys, icon: History, run: () => showSessions(shell, gateway, contact, thread) })
    if (finder) actions.push({ id: 'chat-outline', title: 'Go To…', keys: options.outlineKeys, icon: ListTree, run: () => showChatOutline(shell, gateway, contact, thread) })
  }
  if (thread && contact.kind === 'agent') actions.push({ id: 'approvals', title: 'Approvals…', icon: ShieldCheck, run: () => showApprovalSettings(shell, gateway, contact.id) })
  if (contact.kind === 'agent' && offersExport(gateway, thread)) {
    actions.push({ id: 'export-chat', title: 'Export Chat…', icon: Share, keys: options.exportKeys, run: () => askExportChat(shell, gateway, contact, thread) })
  }
  if (thread && offersNewChat(contact, thread) && newChatUnavailable(gateway, thread, contact.name) === null) {
    actions.push({ id: 'new-chat', title: `New Chat with ${contact.name}…`, keys: options.newChatKeys, icon: SquarePen, run: () => askNewChat(shell, gateway, contact, thread) })
  }
  if (finder) actions.push({ id: 'find-in-chat', title: findTitle(contact), icon: Search, keys: options.findKeys, run: () => openAfterMenu(finder) })
  if (options.wide) actions.push({ id: 'open-window', title: 'Open in New Window', icon: AppWindow, run: () => openChatWindow(gateway.id, contact.id) })
  actions.push({ id: 'copy-link', title: contact.kind === 'room' ? 'Copy Link to Room' : 'Copy Link to Chat', icon: Link, run: () => copyChatLink(gateway.id, contact.id) })
  return actions
}
