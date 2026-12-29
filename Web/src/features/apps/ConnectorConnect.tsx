/** Connecting a hosted app, shared by its row and its sheet: what's going on, and the button for it. */
import { LoaderCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { openSignInPage } from '@/features/apps/signInPage'
import type { Connector, ConnectorList } from '@/model/apps/ConnectorList'

/** How many accounts it has, by whichever list Hermes gave more in. More than one, and they're only ever removed one by one. */
export function accountCount(connector: Connector): number {
  return Math.max(connector.accounts?.length ?? 0, connector.accountIds.length)
}

/** Accounts that stopped working: their sign-in ran out, or the vendor ended it. */
export function lapsedAccounts(connector: Connector): number {
  return connector.accounts?.filter((account) => !account.active).length ?? 0
}

/** How many accounts work now, over all the apps: one app can have several. */
export function activeAccounts(connectors: readonly Connector[]): number {
  // A connected app whose accounts Hermes doesn't list has at least the one.
  return connectors.reduce((sum, { accounts, isConnected }) => sum + (accounts?.length ? accounts.filter((account) => account.active).length : isConnected ? 1 : 0), 0)
}

export function connectorStatus(list: ConnectorList, connector: Connector): { words: string | undefined; isProblem: boolean } {
  const connecting = list.connecting.get(connector.slug)
  if (connecting?.kind === 'starting') return { words: 'Getting the sign-in page…', isProblem: false }
  if (connecting?.kind === 'waiting') return { words: 'Waiting for you to finish signing in…', isProblem: false }
  if (connecting?.kind === 'failed') return { words: connecting.message, isProblem: true }
  if (connector.isConnected) {
    const count = accountCount(connector)
    const lapsed = lapsedAccounts(connector)
    if (lapsed > 0) return { words: count === 1 ? 'Needs signing in again' : `${lapsed} of ${count} accounts ${lapsed === 1 ? 'needs' : 'need'} signing in again`, isProblem: true }
    return { words: count > 1 ? `Connected · ${count} accounts` : 'Connected', isProblem: false }
  }
  return { words: connector.statusReason ?? connector.summary, isProblem: connector.statusReason !== undefined }
}

const touch = 'pointer-coarse:h-9 pointer-coarse:px-3'

/** Connect, Stop while the vendor's page is open, or a spinner while it's on its way. */
export function ConnectButton({ connector, list, title = 'Connect', size = 'xs', variant = 'default' }: { connector: Connector; list: ConnectorList; title?: string; size?: 'xs' | 'sm'; variant?: 'default' | 'secondary' }) {
  const connecting = list.connecting.get(connector.slug)
  if (connecting?.kind === 'starting') {
    return <LoaderCircle className="size-4 shrink-0 animate-spin text-secondary-ink" role="status" aria-label={`Connecting ${connector.name}`} />
  }
  if (connecting?.kind === 'waiting') {
    return (
      <Button type="button" variant="outline" size={size} className={touch} onClick={() => void list.cancelConnecting(connector)} aria-label={`Stop connecting ${connector.name}`}>
        Stop
      </Button>
    )
  }
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={touch}
      aria-label={`${title} ${connector.name}`}
      onClick={() => {
        // The demo opens no page.
        const open = list.isDemo ? () => undefined : openSignInPage()
        void list.connect(connector, open)
      }}
    >
      {title}
    </Button>
  )
}
