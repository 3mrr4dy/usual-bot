/**
 * The wide and phone lists share Apps with the rail’s gateway menu.
 */
import { Activity, Cable, Clock, Hand, LayoutGrid, LibraryBig, Puzzle } from 'lucide-react'
import { useState } from 'react'
import { IconButton, type IconButtonLook } from '@/components/IconButton'
import { DropdownMenuEntries, type MenuEntry, separator } from '@/components/menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { openLibrary } from '@/features/library/LibraryView'
import { InboxBadge } from '@/features/routines/InboxView'
import { useShellNavigation, useShellRoute } from '@/features/shell/navigation'
import { useShell } from '@/features/shell/ShellContext'
import { WaitingSheet } from '@/features/sidebar/WaitingOnYou'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { routineInbox } from '@/model/routines/inbox'

export function useAppsMenu(gateway: GatewayModel) {
  const shell = useShell()
  const navigation = useShellNavigation()
  const place = useShellRoute().kind
  const inRoutines = place === 'routines'
  const inActivity = place === 'activity'
  const unread = useModel(routineInbox(gateway)).unreadCount
  const needsUpdate = gateway.plugin.needsUpdate
  const news = [unread > 0 ? `${unread} unread in the Inbox` : '', needsUpdate ? 'Plugin update available' : ''].filter(Boolean).join(', ')
  const entries: MenuEntry[] = [
    { kind: 'item', label: 'Library', icon: LibraryBig, detail: 'Files, images and links from your chats', onSelect: () => openLibrary(shell, gateway) },
    {
      kind: 'item',
      label: 'Activity',
      icon: Activity,
      detail: 'What’s running, failed or coming up',
      checked: inActivity,
      onSelect: () => (inActivity ? navigation.closeActivity() : navigation.openActivity())
    },
    {
      kind: 'item',
      label: 'Routines',
      icon: Clock,
      detail: unread > 0 ? `${unread} unread in the Inbox` : 'What your Bots do on a schedule',
      checked: inRoutines,
      onSelect: () => (inRoutines ? navigation.closeRoutines() : navigation.openRoutines())
    },
    { kind: 'item', label: 'Connections', icon: Cable, detail: 'Connectors and MCP servers', onSelect: () => navigation.openSettings('connections') },
    { kind: 'item', label: 'Plugins', icon: Puzzle, detail: needsUpdate ? 'Update available' : 'What Hermes adds to each Bot', onSelect: () => navigation.openSettings('plugins') },
    separator,
    {
      kind: 'item',
      label: 'Waiting on you',
      icon: Hand,
      onSelect: () => shell.showDialog((close) => <WaitingSheet gateway={gateway} openChat={(id) => navigation.openContact(id)} close={close} />)
    }
  ]
  return { entries, news, unread, inPage: inRoutines || inActivity }
}

export function AppsMenu({ gateway, look = 'plain', size = 36, side = 'top' }: { gateway: GatewayModel; look?: IconButtonLook; size?: number; side?: 'top' | 'right' | 'bottom' }) {
  const { entries, news, unread, inPage } = useAppsMenu(gateway)
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <IconButton
          look={look}
          size={size}
          label="Apps"
          tip={news ? `Apps: ${news}` : 'Apps and approvals'}
          tipSide={side}
          icon={LayoutGrid}
          pressed={inPage || undefined}
          aria-description={news || undefined}
          badge={
            unread > 0 ? (
              <span className="absolute top-1 right-1">
                <InboxBadge count={unread} />
              </span>
            ) : undefined
          }
        />
      </DropdownMenuTrigger>
      {open && (
        <DropdownMenuContent side={side} align={side === 'right' ? 'end' : 'center'} className="min-w-60 bg-floating shadow-float">
          <DropdownMenuEntries entries={entries} />
        </DropdownMenuContent>
      )}
    </DropdownMenu>
  )
}
