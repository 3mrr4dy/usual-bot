/** The collapsed Sessions sidebar: the switch, New session, and the gateway button, whose menu holds Search, Apps and Settings. */
import { PanelLeft, Plus } from 'lucide-react'
import type { ReactNode } from 'react'
import { IconButton } from '@/components/IconButton'
import { withShortcut } from '@/features/shell/keyboard'
import type { UpdateWatch } from '@/features/shell/updates'
import { GatewayStatusButton } from '@/features/sidebar/GatewayStatusButton'
import { useWorthDoingCount } from '@/features/settings/gateway/WorthDoingRow'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useApp } from '@/model/react'

export function SessionRail({ gateway, watch, lead, onNew, onExpand }: {
  gateway: GatewayModel
  watch: UpdateWatch
  lead: ReactNode
  onNew: () => void
  onExpand: () => void
}) {
  const app = useApp()
  const worthDoing = useWorthDoingCount(gateway)
  return (
    <div className="session-fade flex h-full flex-col items-center">
      <header className="flex h-[58px] shrink-0 items-center">{lead}</header>
      <IconButton look="plain" label="New session" tipSide="right" icon={Plus} onClick={onNew} className="bg-ink/6 text-ink" />
      <footer className="mt-auto flex shrink-0 flex-col items-center gap-1 pt-2 pb-3.5">
        <IconButton look="plain" label="Expand Sidebar" tip={withShortcut('Expand Sidebar', 'toggleSidebar')} tipSide="right" icon={PanelLeft} onClick={onExpand} data-sidebar-toggle="" />
        <GatewayStatusButton app={app} gateway={gateway} railWatch={watch} worthDoing={worthDoing} />
      </footer>
    </div>
  )
}
