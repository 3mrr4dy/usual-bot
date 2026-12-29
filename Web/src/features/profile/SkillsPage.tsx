/** Port of UsualUI/Profile/SkillsView.swift: the Bot's skills, most used first, each with a switch. Type `/` in the chat to use one. */
import type { SkillList } from '@/model/skills/SkillList'
import { ProfileForm } from '@/features/profile/ProfileParts'
import { InstalledSkills } from '@/features/skills/InstalledSkills'

export function SkillsPage({ list, agentName, online }: { list: SkillList; agentName: string; online: boolean }) {
  return (
    <ProfileForm>
      <InstalledSkills list={list} agentName={agentName} online={online} />
    </ProfileForm>
  )
}
