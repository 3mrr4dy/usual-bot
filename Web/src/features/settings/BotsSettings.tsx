/**
 * Settings › Bots: pick a Bot, then what it can use (its apps here; accounts, skills and plugins on
 * their pages, about the same Bot) and the way to the pages of its profile. The lists are the profile's own (`profileFeatures`), so a change here
 * shows there at once.
 */
import { Blocks, Brain, Cable, CalendarClock, FileText, Monitor, NotebookPen, Palette, SlidersHorizontal, Puzzle, ShieldCheck, Sparkles, type LucideIcon } from 'lucide-react'
import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { AppsPage } from '@/features/apps/AppsPage'
import { activeAccounts } from '@/features/apps/ConnectorConnect'
import { memoryValue } from '@/features/memory/MemoryPage'
import { AllowedPage, approvalWords } from '@/features/profile/AllowedPage'
import { profilePageExtensions } from '@/features/profile/extensions'
import { ProfileButton, ProfileForm, ProfileSection } from '@/features/profile/ProfileParts'
import { BotModelSettings } from '@/features/settings/BotModelSettings'
import { BotPicker, PartPicker } from '@/features/settings/BotPicker'
import { type BotSection, botsOf, useSettingsQuery } from '@/features/settings/botSettings'
import { SettingsNote, SettingsSection } from '@/features/settings/parts'
import { chatPath } from '@/features/shell/navigation'
import { installedPlugins } from '@/model/apps/installedPlugins'
import { profileApproval } from '@/model/chat/approvalModes'
import { modelName } from '@/model/chat/modelName'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'

const sections: Array<{ id: BotSection; title: string }> = [
  { id: 'overview', title: 'Overview' },
  { id: 'model', title: 'Model' },
  { id: 'apps', title: 'Apps' },
  { id: 'approvals', title: 'Approvals' }
]

export function BotsSettings() {
  const gateway = useActiveGateway()
  if (!gateway) {
    return (
      <SettingsSection title="Bot">
        <SettingsNote>You’re not connected to Hermes. Sign in from the main window.</SettingsNote>
      </SettingsSection>
    )
  }
  return <GatewayBots key={gateway.id} gateway={gateway} />
}

function GatewayBots({ gateway }: { gateway: GatewayModel }) {
  useModel(gateway)
  const { section, app, pick, change } = useSettingsQuery()
  const bots = botsOf(gateway)
  const bot = pick(bots)
  const online = gateway.linkState.kind === 'online'
  if (!bot) {
    return (
      <SettingsSection title="Bot">
        <SettingsNote>{online ? 'No Bots to show. Hidden ones are in General.' : 'Bots show here once the gateway is back online.'}</SettingsNote>
      </SettingsSection>
    )
  }
  const features = profileFeatures(gateway)
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <BotPicker bots={bots} bot={bot} onChange={(id) => change({ bot: id })} />
        <PartPicker label={`Settings for ${bot.name}`} parts={sections} value={section} onChange={(next) => change({ section: next })} />
      </div>
      {!online && (
        <p role="status" className="px-3.5 text-[13px] text-secondary-ink">
          The gateway is offline. Changes can be made once it’s back.
        </p>
      )}
      {/* The profile's pages bring their own side padding. */}
      <div key={`${bot.id}-${section}`} className="settings-arrive -mx-4" inert={!online && section === 'apps'}>
        {section === 'apps' ? (
          <AppsPage list={features.apps(bot)} connectors={features.connectors(bot)} agentName={bot.name} online={online} initialApp={app} onAppClosed={() => app && change({ bot: bot.id, section: 'apps' })} />
        ) : section === 'model' ? (
          <BotModelSettings bot={features.botModel(bot)} agentName={bot.name} online={online} />
        ) : section === 'approvals' ? (
          <AllowedPage gateway={gateway} contact={bot} everyChat />
        ) : (
          <Overview gateway={gateway} bot={bot} online={online} />
        )}
      </div>
    </div>
  )
}

/** "3 of 4 on", once it's known. */
function onOf(phase: string, items: ReadonlyArray<{ enabled: boolean }>): string | undefined {
  if (phase !== 'ready') return undefined
  return items.length === 0 ? 'None' : `${items.filter((item) => item.enabled).length} of ${items.length} on`
}

/** What the Bot can use, each with its own page, then its profile's pages, whose drafts and chat's model belong beside the chat. */
function Overview({ gateway, bot, online }: { gateway: GatewayModel; bot: Contact; online: boolean }) {
  const navigate = useNavigate()
  const { change, openPage } = useSettingsQuery()
  const features = profileFeatures(gateway)
  const apps = useModel(features.apps(bot))
  const accounts = useModel(features.connectors(bot))
  const skills = useModel(features.skills(bot))
  const plugins = useModel(installedPlugins(gateway, bot))
  const memories = useModel(features.memories(bot))
  const model = useModel(features.botModel(bot))
  const approval = useModel(profileApproval(gateway, bot))
  useEffect(() => {
    if (!online) return
    for (const list of [apps, accounts, skills, plugins, memories, model, approval]) void list.refresh()
  }, [apps, accounts, skills, plugins, memories, model, approval, online])
  const connected = activeAccounts(accounts.connectors)
  const link = (page: string, title: string, icon: LucideIcon) => (
    <ProfileButton key={page} icon={icon} opens onClick={() => navigate(chatPath(gateway.id, bot.id, { profile: page }))}>
      {title}
    </ProfileButton>
  )
  return (
    <ProfileForm>
      <ProfileSection title={`What ${bot.name} can use`}>
        <ProfileButton icon={Brain} opens value={model.phase !== 'ready' ? undefined : model.trouble() || !model.current ? <span className="text-needs-you-ink">Can’t reply now</span> : modelName(model.current.model)} onClick={() => change({ bot: bot.id, section: 'model' })}>
          Model
        </ProfileButton>
        <ProfileButton icon={Blocks} opens value={onOf(apps.phase, apps.servers)} onClick={() => change({ bot: bot.id, section: 'apps' })}>
          Apps
        </ProfileButton>
        <ProfileButton icon={Cable} opens value={accounts.phase === 'ready' ? (connected ? `${connected} connected` : 'None connected') : accounts.phase === 'unavailable' ? 'Not offered' : undefined} onClick={() => openPage('connections', bot.id)}>
          Accounts
        </ProfileButton>
        <ProfileButton icon={Sparkles} opens value={onOf(skills.phase, skills.skills)} onClick={() => openPage('skills', bot.id)}>
          Skills
        </ProfileButton>
        <ProfileButton icon={NotebookPen} opens value={memoryValue(memories) ?? undefined} onClick={() => openPage('memory', bot.id)}>
          Memory
        </ProfileButton>
        <ProfileButton icon={Puzzle} opens value={onOf(plugins.phase, plugins.items)} onClick={() => openPage('plugins', bot.id)}>
          Plugins
        </ProfileButton>
        <ProfileButton icon={ShieldCheck} opens value={approvalWords(approval.value) ?? undefined} onClick={() => change({ bot: bot.id, section: 'approvals' })}>
          Approvals
        </ProfileButton>
      </ProfileSection>
      <ProfileSection title="On its profile" footer={`Each opens beside ${bot.name}’s chat.`}>
        {link('settings', 'This chat’s model and thinking', SlidersHorizontal)}
        {link('instructions', 'Instructions', FileText)}
        {link('routines', 'Routines', CalendarClock)}
        {profilePageExtensions()
          .filter((page) => !page.hidden && page.id !== 'memory' && page.id !== 'allowed')
          .map((page) => link(page.id, page.title, page.icon))}
        {link('machine', 'Machine', Monitor)}
        {link('edit', 'Edit Profile', Palette)}
      </ProfileSection>
    </ProfileForm>
  )
}
