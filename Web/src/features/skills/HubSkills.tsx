/**
 * Skills one Bot could have, from Hermes's hub. Looking is all this does: a skill is instructions
 * the Bot follows, so adding one goes to the main Bot as a message you see first.
 */
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { askHermes } from '@/features/askHermes/askHermes'
import { ProfileFailure, ProfileNote, ProfileSection } from '@/features/profile/ProfileParts'
import { SearchField } from '@/features/settings/SearchField'
import { SettingsSkeleton } from '@/features/settings/SettingsSkeleton'
import { useModel } from '@/model/observable'
import type { HubSkill, SkillHub } from '@/model/skills/SkillHub'
import type { SkillList } from '@/model/skills/SkillList'

/** What the main Bot is asked: which skill, for which profile, and to read it before adding it. */
export function addSkillRequest(skill: HubSkill, agentName: string, profile: string): string {
  const which = skill.identifier && skill.identifier !== skill.name ? `“${skill.name}” (${skill.identifier})` : `“${skill.name}”`
  return `Add the skill ${which} from the Hermes skills hub to ${agentName} (profile “${profile}”). Read it first, and tell me where it’s from, what it does and anything risky in it.`
}

export function HubSkills({ hub: shared, installed: sharedList, agentName, online }: { hub: SkillHub; installed: SkillList; agentName: string; online: boolean }) {
  const hub = useModel(shared)
  const installed = useModel(sharedList)
  const [query, setQuery] = useState('')
  const words = query.trim()
  useEffect(() => {
    // What was browsed answers as you type. The hub asks sites of its own, so it waits for a pause.
    hub.filter(words)
    if (!online) return
    const timer = setTimeout(() => void hub.look(words), words ? 450 : 0)
    return () => clearTimeout(timer)
  }, [hub, online, words])
  const has = new Set(installed.skills.map((skill) => skill.name.toLowerCase()))

  return (
    <div className="flex flex-col gap-3">
      <SearchField label="Search the skills hub" value={query} onChange={setQuery} />
      <ProfileSection title={words ? 'Matches' : 'From the skills hub'} footer="Your main Bot adds a skill for you. You see the message before it goes.">
        {!online && hub.phase !== 'ready' && <ProfileNote>{hub.items.length > 0 ? 'These were loaded earlier. The whole hub is searched when the gateway is back online.' : 'The hub opens when the gateway is back online.'}</ProfileNote>}
        {online && hub.phase === 'loading' && hub.items.length === 0 && <SettingsSkeleton label={words ? 'Searching the skills hub' : 'Loading the skills hub'} rows={5} />}
        {hub.phase === 'ready' && hub.items.length === 0 && <ProfileNote>{words ? `No skills match “${words}”.` : 'The hub lists no skills now.'}</ProfileNote>}
        {hub.items.map((skill) => (
          <div key={skill.identifier ?? skill.name} className="flex min-h-14 items-center gap-3 px-3.5 py-2">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span dir="auto" className="text-start text-[14px] [overflow-wrap:anywhere] text-ink">
                {skill.name}
              </span>
              {skill.description && (
                <span dir="auto" className="line-clamp-3 text-start text-[12.5px] leading-snug text-secondary-ink">
                  {skill.description}
                </span>
              )}
              {(skill.source || skill.trust) && <span className="text-[12px] text-secondary-ink">{[...new Set([skill.source, skill.trust].filter(Boolean))].join(' · ')}</span>}
            </div>
            {has.has(skill.name.toLowerCase()) ? (
              <span className="shrink-0 text-[13px] text-secondary-ink">Has it</span>
            ) : (
              <Button type="button" variant="outline" size="xs" className="shrink-0" disabled={!online} aria-label={`Add ${skill.name}`} onClick={() => askHermes({ message: addSkillRequest(skill, agentName, hub.profile) })}>
                Add…
              </Button>
            )}
          </div>
        ))}
        {online && hub.phase === 'loading' && hub.items.length > 0 && <ProfileNote><span role="status">Searching the rest of the hub…</span></ProfileNote>}
        {/* After the matches: they're only from what was loaded, so there may be more. */}
        {online && hub.phase === 'failed' && (
          <ProfileFailure
            message={words ? `${hub.items.length > 0 ? 'There may be more: the' : 'The'} hub’s search didn’t finish. ${hub.failure ?? ''}` : (hub.failure ?? '')}
            retry={() => hub.look(words)}
          />
        )}
        {!words && hub.problem && <ProfileNote tone="danger">{hub.problem}</ProfileNote>}
        {hub.phase === 'ready' && hub.hasMore && (
          <div className="px-2 py-1">
            <Button type="button" variant="ghost" size="sm" disabled={!online || hub.loadingMore} onClick={() => void hub.more()}>
              {hub.loadingMore ? 'Loading…' : 'Show More'}
            </Button>
          </div>
        )}
      </ProfileSection>
    </div>
  )
}
