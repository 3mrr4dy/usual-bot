/**
 * Settings › Bots: pick a Bot, then its apps and connected accounts, its skills, and the way to
 * the pages of its profile. The lists are the profile's own (`profileFeatures`), so a change here
 * shows there at once.
 */
import { Brain, CalendarClock, FileText, Monitor, Palette, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'
import { AppsPage } from '@/features/apps/AppsPage'
import { profilePageExtensions } from '@/features/profile/extensions'
import { ProfileButton, ProfileFailure, ProfileForm, ProfileNote, ProfileRow, ProfileSection, RowSwitch } from '@/features/profile/ProfileParts'
import { BotPicker, PartPicker } from '@/features/settings/BotPicker'
import { type BotSection, botsOf, useSettingsQuery } from '@/features/settings/botSettings'
import { SettingsNote, SettingsSection } from '@/features/settings/parts'
import { SearchField } from '@/features/settings/SearchField'
import { matchesSearch } from '@/features/settings/settingsIndex'
import { SettingsSkeleton } from '@/features/settings/SettingsSkeleton'
import { chatPath } from '@/features/shell/navigation'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'
import { profileFeatures } from '@/model/profile/ProfileFeatures'
import { useActiveGateway } from '@/model/react'
import { skillOrigin } from '@/model/skills/skill'
import type { SkillList } from '@/model/skills/SkillList'

const sections: Array<{ id: BotSection; title: string }> = [
  { id: 'apps', title: 'Apps' },
  { id: 'skills', title: 'Skills' },
  { id: 'more', title: 'Profile' }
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
      <div key={`${bot.id}-${section}`} className="settings-arrive -mx-4" inert={!online && section !== 'more'}>
        <BotContent gateway={gateway} bot={bot} section={section} online={online} app={app} closeApp={() => app && change({ bot: bot.id })} />
      </div>
    </div>
  )
}

function BotContent({ gateway, bot, section, online, app, closeApp }: { gateway: GatewayModel; bot: Contact; section: BotSection; online: boolean; app: string | null; closeApp: () => void }) {
  const features = profileFeatures(gateway)
  switch (section) {
    case 'apps':
      return <AppsPage list={features.apps(bot)} connectors={features.connectors(bot)} agentName={bot.name} online={online} initialApp={app} onAppClosed={closeApp} />
    case 'skills':
      return <BotSkills list={features.skills(bot)} agentName={bot.name} online={online} />
    case 'more':
      return <ProfileLinks gateway={gateway} bot={bot} />
  }
}

const shownAtFirst = 12

/** The Bot's skills, most used first: search them, or show the rest. */
function BotSkills({ list: shared, agentName, online }: { list: SkillList; agentName: string; online: boolean }) {
  const list = useModel(shared)
  const [query, setQuery] = useState('')
  const [showsAll, setShowsAll] = useState(false)
  useEffect(() => {
    if (online) void list.refresh()
  }, [list, online])
  const found = list.skills.filter((skill) => matchesSearch(query, skill.name, skill.description, skill.category))
  const shown = showsAll || query.trim() ? found : found.slice(0, shownAtFirst)
  const on = list.skills.filter((skill) => skill.enabled).length
  return (
    <ProfileForm>
      {list.phase === 'ready' && list.skills.length > shownAtFirst && <SearchField label="Search skills" value={query} onChange={setQuery} />}
      <ProfileSection
        title={list.phase === 'ready' && list.skills.length > 0 ? `${on} of ${list.skills.length} on` : 'Skills'}
        footer={`Type / in the chat to use a skill. ${agentName} also picks them up on its own when they fit.`}
      >
        {list.phase === 'loading' && online && <SettingsSkeleton label="Loading skills" />}
        {list.phase === 'loading' && !online && <ProfileNote>Skills load when the gateway is back online.</ProfileNote>}
        {list.phase === 'failed' && <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />}
        {list.phase === 'ready' && (
          <>
            {list.skills.length === 0 && <ProfileNote>No skills yet.</ProfileNote>}
            {list.skills.length > 0 && found.length === 0 && <ProfileNote>No skills match “{query.trim()}”.</ProfileNote>}
            {shown.map((skill) => (
              <ProfileRow key={skill.name}>
                <div className="flex min-w-0 flex-1 flex-col gap-0.5" title={skillOrigin(skill)}>
                  <span dir="auto" className="truncate">
                    {skill.name}
                  </span>
                  {skill.description && (
                    <span dir="auto" className="line-clamp-2 text-[12.5px] text-secondary-ink">
                      {skill.description}
                    </span>
                  )}
                </div>
                <RowSwitch label={skill.name} checked={skill.enabled} onChange={(next) => list.setEnabled(next, skill)} />
              </ProfileRow>
            ))}
            {shown.length < found.length && (
              <div className="px-2 py-1">
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowsAll(true)}>
                  Show All {found.length} Skills
                </Button>
              </div>
            )}
            {list.problem && <ProfileNote tone="danger">{list.problem}</ProfileNote>}
          </>
        )}
      </ProfileSection>
    </ProfileForm>
  )
}

/** The rest is on the Bot's profile, beside its chat: its drafts and its chat's model belong there. */
function ProfileLinks({ gateway, bot }: { gateway: GatewayModel; bot: Contact }) {
  const navigate = useNavigate()
  const link = (page: string, title: string, icon: LucideIcon) => (
    <ProfileButton key={page} icon={icon} opens onClick={() => navigate(chatPath(gateway.id, bot.id, { profile: page }))}>
      {title}
    </ProfileButton>
  )
  return (
    <ProfileForm>
      <ProfileSection title="On its profile" footer={`Each opens beside ${bot.name}’s chat.`}>
        {link('settings', 'Model, thinking and memory', Brain)}
        {link('instructions', 'Instructions', FileText)}
        {link('routines', 'Routines', CalendarClock)}
        {profilePageExtensions()
          .filter((page) => !page.hidden)
          .map((page) => link(page.id, page.title, page.icon))}
        {link('machine', 'Machine', Monitor)}
        {link('edit', 'Edit Profile', Palette)}
      </ProfileSection>
    </ProfileForm>
  )
}
