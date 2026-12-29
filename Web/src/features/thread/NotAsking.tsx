/**
 * A chat that runs risky things without asking says so in its header, in Bots and Sessions: a small
 * tag that opens its approval settings, where asking again is one press. Nothing shows while it asks.
 */
import { ShieldOff } from 'lucide-react'
import { useEffect } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { showApprovalSettings } from '@/features/thread/ApprovalSettings'
import { useShell } from '@/features/shell/ShellContext'
import { cn } from '@/lib/utils'
import { chatApproval, notAsking, type NotAsking, profileApproval } from '@/model/chat/approvalModes'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { useThread } from '@/model/react'

const words: Record<NotAsking, (name: string) => string> = {
  chat: (name) => `${name} isn’t asking in this chat`,
  profile: (name) => `${name} isn’t asking in any chat`,
  unsure: (name) => `${name} may not be asking`
}

/** `name`: who isn't asking, where the chat is a session rather than a Bot's own. */
export function NotAskingButton({ gateway, contact, name = contact.name, phone = false }: { gateway: GatewayModel; contact: Contact; name?: string; phone?: boolean }) {
  const shell = useShell()
  const chat = useModel(chatApproval(gateway, contact))
  const profile = useModel(profileApproval(gateway, contact))
  const session = useThread(contact.id)?.sessionId ?? null
  const online = gateway.linkState.kind === 'online'
  const { connection } = gateway
  useEffect(() => {
    if (!online) return
    chat.ensure(connection)
    profile.ensure(connection)
  }, [chat, profile, online, connection, session])

  const state = notAsking(chat, profile, session)
  if (!state) return null
  const label = words[state](name)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-description="Opens approval settings, where you can have it ask again"
          onClick={() => showApprovalSettings(shell, gateway, contact.id)}
          className={cn(
            'not-asking inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-needs-you-fill px-2.5 text-[12.5px] font-medium whitespace-nowrap text-needs-you-ink outline-none hover:opacity-85 focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-opacity pointer-coarse:h-11 pointer-coarse:min-w-11',
            phone ? 'size-11 px-0' : 'h-9 min-w-9'
          )}
        >
          <ShieldOff className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          {!phone && <span className="not-asking-label">{state === 'unsure' ? 'May not ask' : 'Not asking'}</span>}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}. Open approval settings</TooltipContent>
    </Tooltip>
  )
}
