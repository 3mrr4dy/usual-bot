/** Settings › Skills: one Bot's skills, and the hub's to add from. */
import { useState } from 'react'
import { BotPicker, PartPicker } from '@/features/settings/BotPicker'
import { botsOf, useSettingsQuery } from '@/features/settings/botSettings'
import { SettingsNote, SettingsSection } from '@/features/settings/parts'
import { HubSkills } from '@/features/skills/HubSkills'
import { InstalledSkills } from '@/features/skills/InstalledSkills'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'
import { skillHub } from '@/model/skills/SkillHub'

const parts = [
  { id: 'installed', title: 'Skills it has' },
  { id: 'hub', title: 'Find more' }
] as const

export function SkillsSettings() {
  const gateway = useActiveGateway()
  if (!gateway) {
    return (
      <SettingsSection title="Skills">
        <SettingsNote>You’re not connected to Hermes. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  return <GatewaySkills key={gateway.id} gateway={gateway} />
}

function GatewaySkills({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const { pick, change } = useSettingsQuery()
  const [part, setPart] = useState<(typeof parts)[number]['id']>('installed')
  const bots = botsOf(gateway)
  const bot = pick(bots)
  const online = gateway.isDemo || gateway.linkState.kind === 'online'
  if (!bot) {
    return (
      <SettingsSection title="Skills">
        <SettingsNote>{online ? 'No Bots to show. Hidden ones are in General.' : 'Bots show here once the gateway is back online.'}</SettingsNote>
      </SettingsSection>
    )
  }
  const list = profileFeatures(gateway).skills(bot)
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <BotPicker bots={bots} bot={bot} onChange={(id) => change({ bot: id })} />
        <PartPicker label="Skills" parts={parts} value={part} onChange={setPart} />
      </div>
      {!online && <SettingsNote role="status">The gateway is offline. Skills can be changed once it’s back.</SettingsNote>}
      <div key={`${bot.id}-${part}`} className="settings-arrive">
        {part === 'installed' ? <InstalledSkills list={list} agentName={bot.name} online={online} /> : <HubSkills hub={skillHub(gateway, bot)} installed={list} agentName={bot.name} online={online} />}
      </div>
    </div>
  )
}
