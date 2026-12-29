/** A chat's approval settings in a sheet: from its card, its menu and the line over its message box, in Bots and Sessions alike. */
import { AllowedPage } from '@/features/profile/AllowedPage'
import { SheetForm } from '@/features/profile/SheetForm'
import type { ShellUI } from '@/features/shell/ShellContext'
import { botName } from '@/model/chat/approvalModes'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

export function showApprovalSettings(shell: ShellUI, gateway: GatewayModel, id: string) {
  shell.showDialog((close) => <ApprovalSettings gateway={gateway} id={id} close={close} />)
}

function ApprovalSettings({ gateway, id, close }: { gateway: GatewayModel; id: string; close: () => void }) {
  useModel(gateway)
  const contact = gateway.contact(id)
  return (
    <SheetForm title="Approvals" action={{ title: 'Done', perform: close }}>
      {contact ? (
        // The page brings its own side padding.
        <div className="-mx-4">
          <AllowedPage gateway={gateway} contact={{ ...contact, name: botName(gateway, contact) }} />
        </div>
      ) : (
        <p className="text-sm text-secondary-ink">This chat isn’t on the gateway any more.</p>
      )}
    </SheetForm>
  )
}
