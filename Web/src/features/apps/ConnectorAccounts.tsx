/** A hosted app's accounts, in its sheet. Each is renamed and disconnected on its own, never all at once. */
import { LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { accountCount, ConnectButton, lapsedAccounts } from '@/features/apps/ConnectorConnect'
import { SheetSection } from '@/features/profile/SheetForm'
import { Confirm } from '@/features/settings/gateway/Confirm'
import type { Connector, ConnectorAccount, ConnectorList } from '@/model/apps/ConnectorList'

function statusWords(account: ConnectorAccount): string {
  if (account.active) return 'Connected'
  const words = account.status.replace(/[-_]+/g, ' ').trim().toLowerCase()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Not connected'
}

export function ConnectorAccounts({ list, connector, agentName }: { list: ConnectorList; connector: Connector; agentName: string }) {
  const accounts = connector.accounts ?? []
  const [asked, setAsked] = useState<{ account: ConnectorAccount; name: string } | null>(null)
  const [asks, setAsks] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const nameOf = (account: ConnectorAccount) => account.alias || account.label || (accounts.length > 1 ? `Account ${accounts.indexOf(account) + 1}` : `${connector.name} account`)
  // Signing in again is only for one that needs it: Hermes answers a working one with "connected".
  const signsInAgain = connector.isConnected && lapsedAccounts(connector) > 0
  const attempt = list.connecting.get(connector.slug)?.kind
  const connecting = attempt !== undefined
  const unlisted = accounts.length === 0 && (connector.isConnected || accountCount(connector) > 0)

  return (
    <SheetSection
      title={accounts.length > 1 ? `Accounts · ${accounts.length}` : 'Account'}
      footer={accounts.length > 0 ? 'Accounts belong to your Nous Portal. Disconnecting one takes it from every Bot that uses it.' : undefined}
    >
      {accounts.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border bg-surface">
          {accounts.map((account) => (
            <AccountRow
              key={account.id}
              account={account}
              name={nameOf(account)}
              busy={removing === account.id}
              disabled={removing !== null || list.disconnecting.has(connector.slug)}
              rename={(alias) => list.renameAccount(connector, account.id, alias)}
              disconnect={() => {
                setAsked({ account, name: nameOf(account) })
                setAsks(true)
              }}
            />
          ))}
        </ul>
      )}
      {unlisted && (
        <div className="flex flex-col items-start gap-2 text-[13px] text-secondary-ink">
          <p>Hermes didn’t list its accounts, so they can’t be changed one by one here.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void list.refresh()}>
            Check Again
          </Button>
        </div>
      )}
      {(!connector.isConnected || signsInAgain || connecting) && (
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-2">
          <ConnectButton connector={connector} list={list} title={signsInAgain ? 'Reconnect' : 'Connect'} size="sm" />
          {attempt === 'waiting' && <span className="min-w-0 flex-1 text-[12.5px] leading-snug text-secondary-ink">Finish on the page that opened. If it’s closed or never opened, stop and try again.</span>}
          {attempt === 'failed' && (
            <Button type="button" variant="ghost" size="sm" onClick={() => void list.cancelConnecting(connector)}>
              Dismiss
            </Button>
          )}
          {!connecting && !signsInAgain && (
            <span className="min-w-0 flex-1 text-[12.5px] leading-snug text-secondary-ink">Opens {connector.name}’s sign-in page. {agentName} can use it once you finish.</span>
          )}
        </div>
      )}
      {asked && (
        <Confirm
          open={asks}
          onOpenChange={setAsks}
          title={`Disconnect ${asked.name}?`}
          message={`This account is removed from your Nous Portal, so every Bot that uses it loses it.${accounts.length > 1 ? ` Your other ${connector.name} accounts stay.` : ''}`}
          verb="Disconnect"
          onConfirm={async () => {
            setRemoving(asked.account.id)
            try {
              await list.disconnectAccount(connector, asked.account.id)
            } finally {
              setRemoving(null)
            }
          }}
        />
      )}
    </SheetSection>
  )
}

function AccountRow({ account, name, busy, disabled, rename, disconnect }: { account: ConnectorAccount; name: string; busy: boolean; disabled: boolean; rename: (alias: string) => Promise<boolean>; disconnect: () => void }) {
  const [alias, setAlias] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const renameButton = useRef<HTMLButtonElement>(null)
  const editing = alias !== null

  const stop = () => {
    setAlias(null)
    // The button is back only once this has drawn.
    setTimeout(() => renameButton.current?.focus(), 0)
  }
  const save = async () => {
    const next = alias?.trim()
    if (!next || saving) return
    if (next === account.alias) return stop()
    setSaving(true)
    const saved = await rename(next).finally(() => setSaving(false))
    if (saved) stop()
  }

  useEffect(() => {
    if (!editing) return
    input.current?.select()
    // Ahead of the sheet's own Esc, as in SearchField: it leaves the name, not the sheet.
    const leave = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || document.activeElement !== input.current) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setAlias(null)
      setTimeout(() => renameButton.current?.focus(), 0)
    }
    window.addEventListener('keydown', leave, { capture: true })
    return () => window.removeEventListener('keydown', leave, { capture: true })
  }, [editing])

  if (editing) {
    return (
      <li className="flex flex-wrap items-center gap-2 px-3.5 py-2.5">
        <Input
          ref={input}
          autoFocus
          dir="auto"
          aria-label={`Name for ${name}`}
          value={alias}
          readOnly={saving}
          onChange={(event) => setAlias(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
            // Return would press the sheet's Done.
            event.preventDefault()
            void save()
          }}
          className="min-w-40 flex-1"
        />
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={stop}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={saving || !alias.trim()} onClick={() => void save()}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </li>
    )
  }
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
      <span className="flex min-w-40 flex-1 flex-col gap-0.5">
        <span dir="auto" className="text-start text-[14px] [overflow-wrap:anywhere] text-ink">
          {name}
        </span>
        <span className="text-[12.5px] [overflow-wrap:anywhere] text-secondary-ink">
          {account.alias && account.label && account.label !== account.alias && <span dir="auto">{account.label} · </span>}
          <span className={account.active ? undefined : 'text-danger'}>{statusWords(account)}</span>
        </span>
      </span>
      {busy ? (
        <LoaderCircle className="size-4 animate-spin text-secondary-ink" role="status" aria-label={`Disconnecting ${name}`} />
      ) : (
        <span className="flex gap-1.5">
          <Button ref={renameButton} type="button" variant="ghost" size="xs" disabled={disabled} aria-label={`Rename ${name}`} onClick={() => setAlias(account.alias || account.label)}>
            Rename
          </Button>
          <Button type="button" variant="outline" size="xs" disabled={disabled} aria-label={`Disconnect ${name}`} onClick={disconnect}>
            Disconnect
          </Button>
        </span>
      )}
    </li>
  )
}
