/**
 * Port of UsualUI/Settings/GatewayStatusButton.swift (`GatewayStatusButton`, `GatewayChoices`,
 * `NewsDot`, `SignOutNote`, `signOutConfirmation`).
 *
 * Which gateway, whether it's reachable, switching to the other one, naming it and signing out: the
 * sidebar's footer on a wide page, and the rail's last button, whose menu has Settings too. The phone
 * has the same in Settings, behind the gear.
 */
import type { GatewaySummary } from '@shared/api'
import { Check, LogOut, Pencil, Plus, Settings } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { displayAddress } from '@/gateway/errors'
import { type LinkState, linkStatusText } from '@/gateway/linkStatus'
import { withShortcut } from '@/features/shell/keyboard'
import { useShellNavigation } from '@/features/shell/navigation'
import type { AppModel } from '@/model/AppModel'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'

export function gatewayName(gateway: Pick<GatewaySummary, 'name' | 'address'>): string {
  return gateway.name || displayAddress(gateway.address)
}

/** Green online, amber connecting, red offline. */
export function linkDotClass(state: LinkState): string {
  return state.kind === 'online' ? 'bg-online' : state.kind === 'connecting' ? 'bg-needs-you-ink' : 'bg-danger'
}

/** Another gateway has notifications waiting. */
export function NewsDot() {
  return <span aria-hidden="true" className="inline-block size-[7px] shrink-0 rounded-full bg-primary" />
}

/** What signing out does, under the button and in its confirmation. On the web it's the whole deployment's. */
export const signOutNote = 'Signing out removes this gateway’s sign-in from the Usual Bot server, for every browser that uses it, and its cached chats and drafts from this browser.'

/** The gateway's initial on a disc, with its state on the edge. */
function GatewayDisc({ name, state, size }: { name: string; state: LinkState; size: number }) {
  return (
    <span aria-hidden="true" className="relative inline-flex shrink-0 items-center justify-center rounded-full bg-ink/10 font-semibold text-ink" style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}>
      {[...name.trim()][0]?.toUpperCase()}
      <span className={cn('absolute -right-px -bottom-px size-[10px] rounded-full border-2 border-window motion-safe:transition-colors motion-safe:duration-200', linkDotClass(state))} />
    </span>
  )
}

/**
 * Which gateway you're on and how it's doing, in words: its name over "Connected", or what's wrong,
 * or that the other gateway has something new. In the rail it's the disc alone and a tooltip.
 */
export function GatewayStatusButton({ app, gateway, rail = false, worthDoing = 0 }: { app: AppModel; gateway: GatewayModel; rail?: boolean; worthDoing?: number }) {
  const navigation = useShellNavigation()
  const [renaming, setRenaming] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const state = gateway.linkState
  const name = gatewayName(app.activeGateway ?? gateway.summary)
  const withNews = app.gateways.filter((other) => other.id !== gateway.id && app.gatewaysWithNews.has(other.id))
  const news = withNews.length ? `New on ${gatewayName(withNews[0])}` : null
  const status = linkStatusText(state)
  const line = state.kind === 'connecting' ? 'Connecting…' : state.kind === 'offline' ? 'Offline, retrying…' : (news ?? 'Connected')
  const button = (
    <DropdownMenuTrigger asChild>
      <button
        type="button"
        aria-label={`Gateway ${name}, ${status}`}
        aria-description={[news, worthDoing > 0 ? 'Things worth doing in Settings' : null].filter(Boolean).join('. ') || undefined}
        className={cn(
          'ui-press relative flex cursor-pointer items-center outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-safe:transition-[background-color,scale] motion-safe:duration-150',
          rail ? 'mt-1.5 size-11 justify-center rounded-full hover:bg-selection' : 'h-11 min-w-0 flex-1 gap-2.5 rounded-[13px] ps-1.5 pe-2 text-start hover:bg-selection/60 aria-expanded:bg-selection'
        )}
      >
        <GatewayDisc name={name} state={state} size={rail ? 35 : 30} />
        {rail ? (
          (news || worthDoing > 0) && <span aria-hidden="true" className="absolute top-1 right-1 size-2.5 rounded-full border-2 border-window bg-primary" />
        ) : (
          <span className="flex min-w-0 flex-1 flex-col">
            <span dir={textDirection(name)} className="truncate text-[13.5px] leading-[18px] font-medium text-ink">
              {name}
            </span>
            <span className={cn('truncate text-[11.5px] leading-[15px]', state.kind === 'online' && news ? 'text-ink' : 'text-secondary-ink')}>{line}</span>
          </span>
        )}
      </button>
    </DropdownMenuTrigger>
  )

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent side={rail ? 'right' : 'top'} className="max-w-64">
            <bdi>{name}</bdi>: {[status, news].filter(Boolean).join('. ')}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent side={rail ? 'right' : 'top'} align={rail ? 'end' : 'start'} className="w-64 bg-floating shadow-float">
          <DropdownMenuLabel className="flex flex-col gap-0.5">
            <span dir={textDirection(name)} className="truncate">{name}</span>
            <span className="text-[12px] font-normal whitespace-normal text-secondary-ink">{status}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <GatewayChoices app={app} onPick={(id) => navigation.openGateway(id)} />
          <DropdownMenuSeparator />
          {rail && (
            <DropdownMenuItem onSelect={() => navigation.openSettings()}>
              <Settings aria-hidden="true" />
              <span className="flex min-w-0 flex-col">
                {withShortcut('Settings', 'settings')}
                {worthDoing > 0 && <span className="text-[12px] text-secondary-ink">{worthDoing === 1 ? '1 thing' : `${worthDoing} things`} worth doing</span>}
              </span>
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setRenaming(true)}>
            <Pencil aria-hidden="true" />
            Rename Gateway…
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setSigningOut(true)}>
            <LogOut aria-hidden="true" />
            Sign Out…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <RenameGatewayDialog app={app} gatewayId={gateway.id} open={renaming} onOpenChange={setRenaming} />
      <SignOutDialog app={app} gatewayId={gateway.id} name={name} open={signingOut} onOpenChange={setSigningOut} />
    </>
  )
}

/** Each gateway, a check on the one in use: choosing another switches to it. Then Add Gateway, until there are as many as the app takes. */
export function GatewayChoices({ app, onPick }: { app: AppModel; onPick: (gatewayId: string) => void }) {
  const activeId = app.active?.id
  return (
    <>
      <DropdownMenuLabel className="text-[12px] font-normal text-secondary-ink">Gateways</DropdownMenuLabel>
      {app.gateways.map((summary) => (
        <DropdownMenuItem
          key={summary.id}
          onSelect={() => (summary.signedIn ? onPick(summary.id) : app.addGateway())}
          disabled={!summary.signedIn && !app.canAddGateway}
        >
          {summary.id === activeId ? <Check aria-hidden="true" /> : <span className="size-4" aria-hidden="true" />}
          <span className="flex min-w-0 flex-col">
            <span dir={textDirection(gatewayName(summary))} className="truncate">{gatewayName(summary)}</span>
            {!summary.signedIn ? (
              <span className="text-[12px] text-secondary-ink">Signed out. Choose it to sign in again.</span>
            ) : app.gatewaysWithNews.has(summary.id) ? (
              <span className="text-[12px] text-secondary-ink">New notifications</span>
            ) : null}
          </span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem disabled={!app.canAddGateway} onSelect={() => app.addGateway()}>
        <Plus aria-hidden="true" />
        Add Gateway…
      </DropdownMenuItem>
      {!app.canAddGateway && !app.isDemo && app.signedIn.length >= 2 && (
        <DropdownMenuLabel className="text-[12px] font-normal whitespace-normal text-secondary-ink">Usual Bot connects to two gateways at most.</DropdownMenuLabel>
      )}
      {app.isDemo && <DropdownMenuLabel className="text-[12px] font-normal whitespace-normal text-secondary-ink">The demo’s gateways are made up.</DropdownMenuLabel>}
    </>
  )
}

/** A name of your own for a gateway, kept on the server with it. Empty goes back to its address. */
export function RenameGatewayDialog({ app, gatewayId, open, onOpenChange }: { app: AppModel; gatewayId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const summary = app.gateways.find((gateway) => gateway.id === gatewayId)
  const [name, setName] = useState('')
  const host = summary ? displayAddress(summary.address) : ''
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setName(summary?.name ?? '')
        onOpenChange(next)
      }}
    >
      <DialogContent className="bg-floating shadow-float sm:max-w-sm" onOpenAutoFocus={() => setName(summary?.name ?? '')}>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            // Our server keeps the old name for an empty one, so empty sends the address's.
            void app.rename(gatewayId, name.trim() || new URL(summary?.address ?? 'http://localhost').hostname)
            onOpenChange(false)
          }}
        >
          <DialogHeader>
            <DialogTitle>Rename Gateway</DialogTitle>
            <DialogDescription>Every browser that uses this Usual Bot server sees the name. Leave it empty to use the address.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Gateway name" autoFocus placeholder={host} value={name} dir={textDirection(name)} onChange={(event) => setName(event.target.value)} />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Rename</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Asks before signing out: it can't be undone, and the chats come back only from the gateway. */
export function SignOutDialog({ app, gatewayId, name, open, onOpenChange }: { app: AppModel; gatewayId: string; name: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="bg-floating shadow-float">
        <AlertDialogHeader>
          <AlertDialogTitle>Sign out of {name}?</AlertDialogTitle>
          <AlertDialogDescription>{signOutNote}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className="bg-destructive text-on-color hover:bg-destructive/90" onClick={() => void app.signOut(gatewayId)}>
            Sign Out
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
