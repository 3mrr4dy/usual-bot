/**
 * Library, Routines and Plugins behind one button, in the sidebar's foot, the rail and the phone's
 * list. The button carries what's new in them: the Inbox's unread count, or a dot for a plugin update.
 */
import { Clock, LayoutGrid, LibraryBig, Puzzle } from 'lucide-react'
import { useState } from 'react'
import { IconButton, type IconButtonLook } from '@/components/IconButton'
import { DropdownMenuEntries } from '@/components/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { openLibrary } from '@/features/library/LibraryView'
import { InboxBadge } from '@/features/routines/InboxView'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { routineInbox } from '@/model/routines/inbox'

export function AppsMenu({ gateway, look = 'plain', size = 36, side = 'top' }: { gateway: GatewayModel; look?: IconButtonLook; size?: number; side?: 'top' | 'right' | 'bottom' }) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const inRoutines = useShellRoute().kind === 'routines'
  const unread = useModel(routineInbox(gateway)).unreadCount
  const needsUpdate = gateway.plugin.needsUpdate
  const [open, setOpen] = useState(false)
  const news = [unread > 0 ? `${unread} unread in the Inbox` : '', needsUpdate ? 'Plugin update available' : ''].filter(Boolean).join(', ')
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <IconButton
          look={look}
          size={size}
          label="Apps"
          tip={news ? `Apps: ${news}` : 'Library, Routines and Plugins'}
          tipSide={side}
          icon={LayoutGrid}
          pressed={inRoutines || undefined}
          aria-description={news || undefined}
          badge={
            unread > 0 ? (
              <span className="absolute top-1 right-1">
                <InboxBadge count={unread} />
              </span>
            ) : needsUpdate ? (
              <span aria-hidden="true" className="absolute top-[7px] right-[7px] size-2 rounded-full bg-needs-you-ink" />
            ) : undefined
          }
        />
      </DropdownMenuTrigger>
      {open && (
        <DropdownMenuContent side={side} align={side === 'right' ? 'end' : 'center'} className="min-w-60 bg-floating shadow-float">
          <DropdownMenuEntries
            entries={[
              { kind: 'item', label: 'Library', icon: LibraryBig, detail: 'Files, images and links from your chats', onSelect: () => openLibrary(shell, gateway) },
              {
                kind: 'item',
                label: 'Routines',
                icon: Clock,
                detail: unread > 0 ? `${unread} unread in the Inbox` : 'What your Bots do on a schedule',
                checked: inRoutines,
                onSelect: () => (inRoutines ? navigation.closeRoutines() : navigation.openRoutines())
              },
              { kind: 'item', label: 'Plugins', icon: Puzzle, detail: needsUpdate ? 'Update available' : 'A Bot’s browser and computer', onSelect: () => navigation.openSettings('plugins') }
            ]}
          />
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  )
}
