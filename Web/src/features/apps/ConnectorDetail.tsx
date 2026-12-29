/**
 * One hosted app: connecting it, its accounts (each renamed or disconnected on its own), and what
 * its tools can do. Its tools are asked for only when this opens.
 */
import { SheetForm } from '@/features/profile/SheetForm'
import { ConnectorAccounts } from '@/features/apps/ConnectorAccounts'
import { connectorStatus } from '@/features/apps/ConnectorConnect'
import { ConnectorTools } from '@/features/apps/ConnectorTools'
import type { Connector, ConnectorList } from '@/model/apps/ConnectorList'

export function ConnectorDetail({ list, connector, agentName, close }: { list: ConnectorList; connector: Connector; agentName: string; close: () => void }) {
  const status = connectorStatus(list, connector)
  return (
    <SheetForm title={connector.name} description={`Accounts and tools of ${connector.name}`} action={{ title: 'Done', perform: close }} wide>
      <div className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-[9px] bg-selection text-[15px] font-semibold text-ink" aria-hidden="true">
          {connector.name.charAt(0)}
        </span>
        <div className="flex min-w-0 flex-col gap-1 text-[13px] leading-snug">
          {connector.summary && (
            <p dir="auto" className="text-ink">
              {connector.summary}
            </p>
          )}
          <p role="status" className={status.isProblem ? 'text-danger' : 'text-secondary-ink'}>
            {status.words && status.words !== connector.summary ? status.words : 'Not connected'}
          </p>
        </div>
      </div>
      <ConnectorAccounts list={list} connector={connector} agentName={agentName} />
      {list.noticeFor(connector.slug) && (
        <p role="status" className="text-[13px] text-secondary-ink">
          {list.noticeFor(connector.slug)}
        </p>
      )}
      {list.problemFor(connector.slug) && (
        <p role="alert" className="text-[13px] text-danger">
          {list.problemFor(connector.slug)}
        </p>
      )}
      <ConnectorTools list={list} connector={connector} />
    </SheetForm>
  )
}
