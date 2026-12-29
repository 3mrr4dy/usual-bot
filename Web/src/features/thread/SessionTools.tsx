import { useEffect, useState } from 'react'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import type { ShellUI } from '@/features/shell/ShellContext'
import { readSessionTools } from '@/model/chat/sessionTools'
import { profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

export function showSessionTools(shell: ShellUI, gateway: GatewayModel, id: string) {
  shell.showDialog(close => <SessionTools gateway={gateway} id={id} close={close} />)
}

const label = (name: string) => name.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

function SessionTools({ gateway, id, close }: { gateway: GatewayModel; id: string; close: () => void }) {
  const [attempt, retry] = useState(0)
  const [info, setInfo] = useState<Awaited<ReturnType<typeof readSessionTools>> | 'error' | null>(null)
  const contact = gateway.contact(id)
  const profile = contact && profileOf(contact)
  useEffect(() => {
    if (gateway.isDemo) return
    let alive = true
    void readSessionTools(gateway, id).then(
      result => { if (alive) setInfo(result) },
      () => { if (alive) setInfo('error') }
    )
    return () => { alive = false }
  }, [gateway, id, attempt])

  return (
    <SheetForm title="Tools and profile" action={{ title: 'Done', perform: close }}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-secondary-ink">Profile</dt>
        <dd className="text-end font-medium wrap-anywhere"><bdi>{profile && (gateway.contacts.find(item => item.kind === 'agent' && profileOf(item) === profile)?.name ?? profile)}</bdi></dd>
        {info && info !== 'error' && <>
          {info.model && <><dt className="text-secondary-ink">Model</dt><dd className="text-end wrap-anywhere">{info.model}</dd></>}
          {info.approval && <><dt className="text-secondary-ink">Approval</dt><dd className="text-end">{label(info.approval)}</dd></>}
        </>}
      </dl>
      {gateway.isDemo ? <p className="text-sm text-secondary-ink">Demo chats have no live gateway. Open a connected chat to see its tools.</p>
        : info === 'error' ? <div role="alert" className="text-sm">Couldn’t read this chat’s tools. Check your connection. <button className="cursor-pointer font-medium underline" type="button" onClick={() => { setInfo(null); retry(n => n + 1) }}>Try again</button></div>
        : !info ? <p role="status" className="text-sm text-secondary-ink">Checking this chat’s tools…</p>
        : <>
          {info.groups.length > 0 && <SheetSection title="Enabled toolsets" footer="Some tools load when needed. A connection may still require sign-in or approval.">
            <ul className="flex flex-wrap gap-1.5">{info.groups.map(name => <li key={name} title={name} className="rounded-full bg-ink/5 px-2.5 py-1 text-[13px] wrap-anywhere">{label(name)}</li>)}</ul>
          </SheetSection>}
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">{info.count} {info.count === 1 ? 'tool' : 'tools'} loaded</summary>
            {info.loaded.length ? <ul className="mt-2 divide-y divide-border">{info.loaded.map(name => <li key={name} className="py-1.5 text-[13px] wrap-anywhere"><code>{name}</code></li>)}</ul> : <p className="py-1.5 text-secondary-ink">The gateway didn’t list individual tools.</p>}
          </details>
          {info.unavailable.length > 0 && <SheetSection title="Unavailable"><p className="text-sm wrap-anywhere">{info.unavailable.map(label).join(' · ')}</p></SheetSection>}
        </>}
    </SheetForm>
  )
}
