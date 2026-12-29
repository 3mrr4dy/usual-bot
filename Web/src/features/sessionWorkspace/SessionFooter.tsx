/** The gateway in use, Apps and Settings: the same three as under the Bots, so switching to Sessions loses none of them. */
import { Settings } from 'lucide-react'
import { IconButton } from '@/components/IconButton'
import { withShortcut } from '@/features/shell/keyboard'
import { useShellNavigation } from '@/features/shell/navigation'
import { UpdateNotices } from '@/features/shell/UpdateBanner'
import type { UpdateWatch } from '@/features/shell/updates'
import { AppsMenu } from '@/features/sidebar/AppsMenu'
import { GatewayStatusButton } from '@/features/sidebar/GatewayStatusButton'
import { useWorthDoingCount } from '@/features/settings/gateway/WorthDoingRow'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useApp } from '@/model/react'
import { cn } from '@/lib/utils'

export function SessionFooter({ gateway, phone, watch }: { gateway: GatewayModel; phone: boolean; watch: UpdateWatch }) {
  const app = useApp()
  const navigation = useShellNavigation()
  const worthDoing = useWorthDoingCount(gateway)
  const size = phone ? 44 : 36
  const waiting = worthDoing > 0 ? `${worthDoing} ${worthDoing === 1 ? 'thing' : 'things'} worth doing` : ''
  return (
    <footer className={cn('flex shrink-0 flex-col gap-2 px-2.5 pt-2', phone ? 'pb-[max(10px,env(safe-area-inset-bottom))]' : 'pb-2.5')}>
      <UpdateNotices watch={watch} />
      <div className="flex items-center gap-1">
        <GatewayStatusButton app={app} gateway={gateway} />
        <AppsMenu gateway={gateway} size={size} />
        <IconButton
          look="plain" size={size} label="Settings" icon={Settings} tipSide="top"
          tip={waiting ? `Settings: ${waiting}` : withShortcut('Settings', 'settings')}
          aria-description={waiting ? `${waiting} in Settings › Gateway` : undefined}
          onClick={() => navigation.openSettings()}
        />
      </div>
    </footer>
  )
}
