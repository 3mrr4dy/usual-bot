/** Settings › Memory: what one Bot remembers. */
import { Memories } from '@/features/memory/Memories'
import { BotPicker } from '@/features/settings/BotPicker'
import { botsOf, useSettingsQuery } from '@/features/settings/botSettings'
import { SettingsNote, SettingsSection } from '@/features/settings/parts'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'

export function MemorySettings() {
  const gateway = useActiveGateway()
  if (!gateway) {
    return (
      <SettingsSection title="Memory">
        <SettingsNote>You’re not connected to Hermes. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  return <GatewayMemory key={gateway.id} gateway={gateway} />
}

function GatewayMemory({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const { pick, change } = useSettingsQuery()
  const bots = botsOf(gateway)
  const bot = pick(bots)
  const online = gateway.linkState.kind === 'online'
  if (!bot) {
    return (
      <SettingsSection title="Memory">
        <SettingsNote>{online ? 'No Bots to show. Hidden ones are in General.' : 'Bots show here once the gateway is back online.'}</SettingsNote>
      </SettingsSection>
    )
  }
  return (
    <div className="flex flex-col gap-5">
      <BotPicker bots={bots} bot={bot} onChange={(id) => change({ bot: id })} />
      {!online && <SettingsNote role="status">The gateway is offline. Memories can be changed once it’s back.</SettingsNote>}
      <div key={bot.id} className="settings-arrive">
        <Memories list={profileFeatures(gateway).memories(bot)} agentName={bot.name} online={online} />
      </div>
    </div>
  )
}
