/**
 * The skills one Bot has, on its profile and in Settings › Skills: searched, filtered, switched, and
 * each opened to read what it's for. Turning one off is asked about: a routine that uses it goes on
 * running without it, and nothing else would say so.
 */
import { ChevronRight, LoaderCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Fact, ProfileFailure, ProfileNote, ProfileSection, RowSwitch } from '@/features/profile/ProfileParts'
import { SheetForm } from '@/features/profile/SheetForm'
import { Confirm } from '@/features/settings/gateway/Confirm'
import { SearchField } from '@/features/settings/SearchField'
import { matchesSearch } from '@/features/settings/settingsIndex'
import { SettingsSkeleton } from '@/features/settings/SettingsSkeleton'
import { useModel } from '@/model/observable'
import { type Skill, skillOrigin } from '@/model/skills/skill'
import type { SkillList } from '@/model/skills/SkillList'

const shownAtFirst = 10

function kindName(category: string): string {
  const words = category.replace(/[-_/]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export function InstalledSkills({ list: shared, agentName, online }: { list: SkillList; agentName: string; online: boolean }) {
  const list = useModel(shared)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [showsAll, setShowsAll] = useState(false)
  const [opened, setOpened] = useState<string | null>(null)
  const [asked, setAsked] = useState<string | null>(null)
  const [asks, setAsks] = useState(false)
  useEffect(() => {
    if (online) void list.refresh()
  }, [list, online])

  const all = list.skills
  const kinds = [...new Set(all.flatMap((skill) => skill.category ?? []))].sort((a, b) => a.localeCompare(b))
  const on = all.filter((skill) => skill.enabled).length
  const inFilter = (skill: Skill) => (filter === 'all' ? true : filter === 'on' ? skill.enabled : filter === 'off' ? !skill.enabled : `kind:${skill.category}` === filter)
  const found = all.filter((skill) => inFilter(skill) && matchesSearch(query, skill.name, skill.description, skill.category))
  const narrowed = query.trim() !== '' || filter !== 'all'
  const shown = showsAll || narrowed ? found : found.slice(0, shownAtFirst)
  const detail = all.find((skill) => skill.name === opened)
  const change = (skill: Skill, next: boolean) => {
    if (next) return list.setEnabled(true, skill)
    setAsked(skill.name)
    setAsks(true)
  }
  const switchOf = (skill: Skill) => <RowSwitch label={skill.name} checked={skill.enabled} disabled={!online || list.saving.has(skill.name)} onChange={(next) => change(skill, next)} />

  return (
    <div className="flex flex-col gap-3">
      {all.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <SearchField label="Search skills" value={query} onChange={setQuery} className="min-w-40 flex-1" />
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger aria-label="Show" className="h-[38px]! max-w-full rounded-xl pointer-coarse:h-11!">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">All</SelectItem>
              <SelectItem value="on">On</SelectItem>
              <SelectItem value="off">Off</SelectItem>
              {kinds.length > 1 && (
                <SelectGroup>
                  <SelectLabel>Kind</SelectLabel>
                  {kinds.map((kind) => (
                    <SelectItem key={kind} value={`kind:${kind}`}>
                      {kindName(kind)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
        </div>
      )}
      <ProfileSection
        title={all.length > 0 ? `${on} of ${all.length} on` : 'Skills'}
        footer={`Type / in the chat to use a skill. ${agentName} also picks them up on its own when they fit.`}
      >
        {list.phase === 'loading' && (online ? <SettingsSkeleton label="Loading skills" rows={5} /> : <ProfileNote>Skills load when the gateway is back online.</ProfileNote>)}
        {list.phase === 'failed' && <ProfileFailure message={list.failure ?? ''} retry={() => list.refresh()} />}
        {list.phase === 'ready' && all.length === 0 && <ProfileNote>No skills yet.</ProfileNote>}
        {all.length > 0 && found.length === 0 && <ProfileNote>{query.trim() ? `No skills match “${query.trim()}”.` : filter === 'off' ? 'No skills are off.' : 'No skills are on.'}</ProfileNote>}
        {shown.map((skill) => (
          <div key={skill.name} className="flex min-h-14 items-center gap-3 px-3.5 py-2">
            {/* Its own button, so the switch doesn't open the skill too. */}
            <button
              type="button"
              onClick={() => setOpened(skill.name)}
              aria-description="Shows what it’s for"
              className="group flex min-w-0 flex-1 cursor-pointer flex-col gap-0.5 rounded-md text-start outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              <span className={`flex w-full min-w-0 items-center gap-1 text-[14px] ${skill.enabled ? 'text-ink' : 'text-secondary-ink'}`}>
                <span dir="auto" className="truncate">
                  {skill.name}
                </span>
                <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-secondary-ink transition-colors duration-100 group-hover:text-ink rtl:-scale-x-100" />
              </span>
              {skill.description && (
                <span dir="auto" className="line-clamp-2 w-full text-[12.5px] leading-snug text-secondary-ink">
                  {skill.description}
                </span>
              )}
            </button>
            {list.saving.has(skill.name) && (
              <span role="status" aria-label={`Changing ${skill.name}`} className="ui-busy shrink-0">
                <LoaderCircle aria-hidden="true" className="size-3.5 animate-spin text-secondary-ink" />
              </span>
            )}
            {switchOf(skill)}
          </div>
        ))}
        {shown.length < found.length && (
          <div className="px-2 py-1">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowsAll(true)}>
              Show All {found.length} Skills
            </Button>
          </div>
        )}
        {narrowed && found.length < all.length && (
          <div className="px-2 py-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setQuery('')
                setFilter('all')
              }}
            >
              Clear Search and Filter
            </Button>
          </div>
        )}
        {list.problem && <ProfileNote tone="danger">{list.problem}</ProfileNote>}
      </ProfileSection>
      {detail && (
        <SheetForm title={detail.name} action={{ title: 'Done', perform: () => setOpened(null) }}>
          <p dir="auto" className="text-[14px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-ink select-text">
            {detail.description || 'It has no description.'}
          </p>
          <div className="flex items-center justify-between gap-3 text-[14px] text-ink">
            <span>Available to {agentName}</span>
            {switchOf(detail)}
          </div>
          <Fact label="Where it’s from">{skillOrigin(detail)}</Fact>
          {detail.category && <Fact label="Kind">{kindName(detail.category)}</Fact>}
          {detail.usage !== undefined && <Fact label="Used lately">{detail.usage === 0 ? 'Not lately' : detail.usage === 1 ? 'Once' : `${detail.usage.toLocaleString()} times`}</Fact>}
          {list.problem && (
            <p role="alert" className="text-[13px] text-danger">
              {list.problem}
            </p>
          )}
        </SheetForm>
      )}
      {asked && (
        <Confirm
          open={asks}
          onOpenChange={setAsks}
          title={`Turn Off ${asked}?`}
          message={`${agentName} can’t use it in chats, and routines that need it run without it. You can turn it on again here.`}
          verb="Turn Off"
          onConfirm={() => {
            const current = list.skills.find((skill) => skill.name === asked)
            if (current?.enabled) list.setEnabled(false, current)
          }}
        />
      )}
    </div>
  )
}
