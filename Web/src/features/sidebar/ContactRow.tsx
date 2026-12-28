/**
 * Port of UsualUI/Contacts/ContactRow.swift.
 *
 * One sidebar row: avatar, name, preview and an unread count, with a dot on the avatar while the Bot
 * works or needs you. As in Grok, the phone's list says when each chat was last active and the
 * Mac's sidebar doesn't. In the narrow window's rail it's the avatar alone with the count as a
 * badge. A pinned chat is a row only in a search and the rail (`PinnedTiles` otherwise), and a
 * search marks it with a pin. A row is a name and one line, with one mark at most: that it needs you,
 * its unread count, that it's working, or that it's muted, in that order. A Bot's short role
 * (`contactRole`) is in the tooltip.
 */
import { useDraggable, useDroppable } from '@dnd-kit/core'
import { Pin } from 'lucide-react'
import type { PointerEvent } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ContactAvatar } from '@/components/avatar/AgentAvatar'
import { AvatarBadge, ContactIndicator } from '@/components/avatar/Badges'
import type { MenuEntry } from '@/components/menu'
import { MutedMark } from '@/features/notifications/ChatAlertsControls'
import { ChatContextMenu, MoreButton, ShortcutHint } from '@/features/sidebar/ChatMenu'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { previewDirection, previewText, rowSpeech, stamp } from '@/features/sidebar/speech'
import { SelectionPlate } from '@/features/sidebar/SelectionPlate'
import { SwipeRow, type Swipes } from '@/features/sidebar/SwipeRow'
import { type Contact, hasUnread } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { alertsOf } from '@/model/notifications/alertRules'
import { alertsSummary } from '@/model/notifications/chatAlerts'
import { useModel } from '@/model/observable'
import { contactRole } from '@/model/sidebar/botRole'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'

export type RowLayout = 'mac' | 'phone' | 'rail'

export interface RowProps {
  contact: Contact
  /** A room's Bots, for its picture; empty for a Bot. */
  members: Contact[]
  layout: RowLayout
  selected: boolean
  /** The number ⌥ opens it with, while ⌥ is held. */
  number: number | null
  /** The key the number goes with: ⌥ or Alt+. */
  numberKey: string
  menu: () => MenuEntry[]
  onOpen: () => void
  /** Dragged to pin it or file it in a section (wide layouts, outside a search). */
  draggable: boolean
  /** A pinned chat in the rail: another dropped on it takes its place. */
  pinTarget?: boolean
  highlighted?: boolean
  /** The gateway the chat is on, for its notification rules. */
  gateway?: GatewayModel | null
  /** A phone row's swipe actions. */
  swipes?: Swipes | null
}

/** Opens on press with a mouse, as the Mac's rows do (`OpensOnPress`), and on click otherwise. */
export function pressHandlers(open: () => void) {
  return {
    onPointerDown: (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button === 0 && !event.ctrlKey && !event.metaKey) open()
    },
    onClick: (event: { detail: number; nativeEvent: Event }) => {
      const pointer = (event.nativeEvent as globalThis.PointerEvent).pointerType
      if (pointer !== 'mouse' || event.detail === 0) open()
    }
  }
}

export function ContactRow(props: RowProps) {
  const { contact, members, layout, selected, number, numberKey, menu, onOpen, draggable, pinTarget = false, highlighted = false, gateway = null, swipes = null } = props
  const drag = useDraggable({ id: contact.id, disabled: !draggable })
  const drop = useDroppable({ id: `pin:${contact.id}`, disabled: !pinTarget })
  const phone = layout === 'phone'
  const { advancedView } = useChatPreferences()
  const preview = previewText(contact, advancedView)
  const when = phone && contact.lastActive !== undefined ? stamp(contact.lastActive) : null
  const press = pressHandlers(onOpen)
  const alerts = useChatAlertsWords(gateway, contact)
  const role = contactRole(contact)
  const unread = hasUnread(contact)
  const needsYou = contact.activity === 'needsYou'
  // Snoozed, it's set aside; its picture says so too.
  const aside = contact.snoozedUntil !== undefined

  if (layout === 'rail') {
    return (
      <div ref={drop.setNodeRef} data-place={contact.id} className="flex justify-center">
        <Tooltip>
        <ChatContextMenu entries={menu}>
          <TooltipTrigger asChild>
          <button
            ref={drag.setNodeRef}
            type="button"
            data-contact-id={contact.id}
            aria-current={selected ? 'page' : undefined}
            aria-label={rowSpeech(contact, '', null, alerts)}
            {...drag.listeners}
            onPointerDown={(event) => {
              drag.listeners?.onPointerDown?.(event)
              press.onPointerDown(event)
            }}
            onClick={press.onClick}
            className={cn(
              'group/chat relative flex size-[54px] shrink-0 cursor-pointer items-center justify-center rounded-[13px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-colors motion-safe:duration-150',
              !selected && 'hover:bg-selection/60',
              (highlighted || drop.isOver) && 'bg-selection ring-2 ring-ring/50 hover:bg-selection',
              drag.isDragging && 'opacity-40'
            )}
          >
            {selected && <SelectionPlate className="rounded-[13px]" />}
            <span data-picture={contact.id} className="relative inline-flex shrink-0">
              <ContactAvatar contact={contact} members={members} size={35} showsStatus={false} />
              <span className="sidebar-badge absolute -right-[3px] -bottom-[3px] inline-flex">
                {number !== null ? <ShortcutHint number={number} label={numberKey} className="translate-x-1" /> : <AvatarBadge contact={contact} />}
              </span>
            </span>
          </button>
          </TooltipTrigger>
        </ChatContextMenu>
        <TooltipContent side="right">
          <bdi>{contact.name}</bdi>
          {role && <bdi className="block text-secondary-ink">{role}</bdi>}
        </TooltipContent>
        </Tooltip>
      </div>
    )
  }

  const row = (
    <div data-place={contact.id} className="group relative">
      <ChatContextMenu entries={menu}>
        <button
          ref={drag.setNodeRef}
          type="button"
          data-contact-id={contact.id}
          aria-current={selected ? 'page' : undefined}
          aria-label={rowSpeech(contact, preview, when, alerts)}
          title={role ?? undefined}
          {...drag.listeners}
          onPointerDown={(event) => {
            drag.listeners?.onPointerDown?.(event)
            press.onPointerDown(event)
          }}
          onClick={press.onClick}
          className={cn(
            'flex w-full cursor-pointer items-center text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
            phone
              ? 'relative gap-4 py-3 pr-4 pl-4 after:absolute after:right-0 after:bottom-0 after:left-[80px] after:h-px after:bg-border active:bg-selection'
              : 'group/chat relative gap-3 rounded-[13px] px-2.5 py-2 motion-safe:transition-colors motion-safe:duration-150',
            !phone && !selected && 'hover:bg-selection/60',
            !phone && highlighted && 'bg-selection hover:bg-selection',
            drag.isDragging && 'opacity-40'
          )}
        >
          {!phone && selected && <SelectionPlate className="rounded-[13px]" />}
          <span data-picture={contact.id} className={cn('inline-flex shrink-0', aside && 'opacity-60')}>
            <ContactAvatar contact={contact} members={members} size={phone ? 48 : 35} showsStatus={needsYou || !unread} />
          </span>
          <span data-words="" className={cn('flex min-w-0 flex-1 flex-col', phone ? 'gap-1' : 'gap-0.5')}>
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                <span dir={textDirection(contact.name)} className={cn('max-w-full shrink-0 truncate text-ink', phone ? 'text-[17px]' : 'text-[14px]', unread ? 'font-semibold' : 'font-medium')}>{contact.name}</span>
              </span>
              <span className={cn('flex shrink-0 items-center gap-1.5 self-center text-secondary-ink/75', !phone && 'group-focus-within:opacity-0 group-hover:opacity-0 motion-safe:transition-opacity')}>
                {contact.isPinned && <Pin className={phone ? 'size-3' : 'size-[11px]'} strokeWidth={2} aria-hidden="true" />}
                {when && <span className={cn('text-[14px]', unread && 'text-ink')}>{when}</span>}
              </span>
            </span>
            {/* The text's own height: the taller badge overhangs it rather than moving the row when a count appears. */}
            <span className={cn('flex min-w-0 items-center gap-2', phone ? 'h-[19px]' : 'h-4')}>
              <span dir={previewDirection(contact, preview)} className={cn('min-w-0 flex-1 truncate text-secondary-ink', phone ? 'text-[15.5px]' : 'text-[13px]')}><PreviewWords text={preview} /></span>
              <span className="sidebar-badge contents">
                {!needsYou && unread ? (
                  <ContactIndicator needsYou={false} unreadCount={contact.unreadCount} isMarkedUnread={contact.isMarkedUnread} quiet={alerts !== null} />
                ) : (
                  contact.activity === 'idle' && gateway && <MutedMark gateway={gateway} contact={contact} className={cn('shrink-0 text-secondary-ink/75', phone ? 'size-3.5' : 'size-3')} />
                )}
              </span>
            </span>
          </span>
          {number !== null && <ShortcutHint number={number} label={numberKey} />}
        </button>
      </ChatContextMenu>
      {!phone && <MoreButton label={`More for ${contact.name}`} entries={menu} className={cn('absolute top-1 right-1.5', selected && 'hover:bg-window')} />}
    </div>
  )
  return phone && swipes ? <SwipeRow swipes={swipes}>{row}</SwipeRow> : row
}

const pathOrLink = /((?:https?:\/\/|www\.|~?\.{0,2}\/)[\w.~/%?=&#:@+-]*[\w/]|[\w.-]+(?:\/[\w.-]+)+)/g

/** The row's second line. In Arabic or Hebrew a path or a link in it still reads left to right, slash first. */
function PreviewWords({ text }: { text: string }) {
  if (textDirection(text) !== 'rtl') return text
  return text.split(pathOrLink).map((part, index) => (index % 2 ? <bdi key={index} dir="ltr">{part}</bdi> : part))
}

/** "Muted for 42 more minutes", or what its level lets through, for a screen reader after the row. */
function useChatAlertsWords(gateway: GatewayModel | null, contact: Contact): string | null {
  const rules = useModel(gateway ? alertsOf(gateway) : null)
  if (!rules?.isQuiet(contact.id)) return null
  return alertsSummary(rules.alerts(contact.id))
}
