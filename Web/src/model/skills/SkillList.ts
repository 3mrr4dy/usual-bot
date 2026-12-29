/** Port of HermesKit/Skills/SkillList.swift. */
import { describeError } from '@/gateway/errors'
import { Observable } from '@/model/observable'
import { type HTTPSource, profilePath } from '@/model/profile/http'
import { parseSkills, type Skill, skillOrder } from '@/model/skills/skill'

export type ListPhase = 'loading' | 'ready' | 'failed'

/** One Bot's skills, from the gateway's skills routes, each switched on or off there. */
export class SkillList extends Observable {
  readonly profile: string
  skills: Skill[] = []
  phase: ListPhase = 'loading'
  /** Why the list didn't load, while `phase` is `failed`. */
  failure: string | null = null
  /** The last switch that didn't go through, shown under the list. */
  problem: string | null = null
  /** The demo switches without a gateway. */
  isDemo = false

  /** Skills whose switch is on its way to the gateway, by name. */
  saving = new Set<string>()

  private refreshing = false
  /** Goes up with each switch: a list read before one would put it back. */
  private revision = 0

  constructor(
    profile: string,
    private readonly http: HTTPSource
  ) {
    super()
    this.profile = profile
  }

  /** Reloads the list, most used first. Keeps showing the old one if the reload fails. */
  async refresh() {
    const http = this.http()
    if (this.isDemo || this.refreshing || !http) return
    this.refreshing = true
    const revision = this.revision
    try {
      const loaded = parseSkills(await http<unknown>(profilePath('/api/skills', this.profile))).sort(skillOrder)
      if (revision !== this.revision && this.phase === 'ready') return
      // Each page reloads as it opens: an unchanged list mustn't redraw every row.
      if (JSON.stringify(loaded) !== JSON.stringify(this.skills)) this.skills = loaded
      this.phase = 'ready'
      this.failure = null
    } catch (error) {
      if (this.phase !== 'ready') {
        this.phase = 'failed'
        this.failure = describeError(error)
      }
    } finally {
      this.refreshing = false
      this.changed()
    }
  }

  /** Turns a skill on or off. The switch moves at once and moves back if the gateway refuses. */
  setEnabled(enabled: boolean, skill: Skill) {
    if (this.saving.has(skill.name) || !this.skills.some((item) => item.name === skill.name)) return
    const http = this.http()
    if (!http && !this.isDemo) return
    this.problem = null
    this.revision += 1
    if (http) this.saving.add(skill.name)
    this.replace(skill.name, enabled)
    if (!http) return
    void http(profilePath('/api/skills/toggle', this.profile), { method: 'PUT', body: { name: skill.name, enabled, profile: this.profile } }).catch(
      (error: unknown) => {
        this.replace(skill.name, !enabled)
        this.problem = `Couldn’t turn ${enabled ? 'on' : 'off'} “${skill.name}”: ${describeError(error)}`
      }
    ).finally(() => {
      // A list asked for while it was saving may be from before it, too.
      this.revision += 1
      this.saving.delete(skill.name)
      this.changed()
    })
  }

  /** The demo, and tests: a list already showing `skills`. */
  showDemo(skills: Skill[]) {
    this.isDemo = true
    this.skills = [...skills].sort(skillOrder)
    this.phase = 'ready'
    this.changed()
  }

  private replace(name: string, enabled: boolean) {
    this.skills = this.skills.map((item) => (item.name === name ? { ...item, enabled } : item))
    this.changed()
  }
}
