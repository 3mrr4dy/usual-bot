/**
 * The model one Bot's new chats start on, whether it can reply now, and the backups Hermes moves to by
 * itself (`fallback_providers` in the profile's config). Every call names the profile.
 *
 * Moving to another provider sends that company the Bot's chats, so nothing here ever picks one:
 * it says what's wrong and what there is, and you choose.
 */
import { describeError } from '@/gateway/errors'
import { field, isObject, nonBlank, rows, str } from '@/gateway/json'
import type { ModelSwitch } from '@/model/chat/chatModel'
import { Observable } from '@/model/observable'
import { gatewayReason, type HTTPSource, profilePath, type RPCSource } from '@/model/profile/http'
import { isoDate } from '@/model/routines/routine'
import type { ListPhase } from '@/model/skills/SkillList'
import { isUsedUp, limitApplies, type ModelProvider, parseModelProvider } from '@/model/usage/planLimit'

export interface ModelRoute {
  provider: string
  model: string
}

/** A provider and what can't answer on it now. */
export interface BotProvider extends ModelProvider {
  /** The whole login waits until then; `null` when Hermes doesn't know when. */
  accountLimit?: { until: number | null }
  /** Models that wait, each until its time. */
  modelLimits: Record<string, number | null>
  /** Models this login's plan doesn't have. */
  notOnPlan: string[]
}

export type ModelTrouble =
  /** Hermes's own check says it can't reply. */
  | { kind: 'broken'; message: string }
  | { kind: 'limited'; until: number | null }
  | { kind: 'notOnPlan' }

export function parseBotProvider(row: unknown): BotProvider | null {
  const provider = parseModelProvider(row)
  if (!provider) return null
  const limit = field(row, 'limit')
  const models = field(limit, 'models')
  const plan = field(row, 'unavailable_models')
  return {
    ...provider,
    ...(field(limit, 'scope') === 'account' ? { accountLimit: { until: isoDate(field(limit, 'resets_at')) ?? null } } : {}),
    modelLimits: field(limit, 'scope') === 'models' && isObject(models) ? Object.fromEntries(Object.entries(models).map(([model, until]) => [model, isoDate(until) ?? null])) : {},
    notOnPlan: Array.isArray(plan) ? plan.filter((model): model is string => typeof model === 'string') : []
  }
}

/** Why `model` can't answer now, by what the provider said last. A time already past stops nothing. */
export function routeTrouble(provider: BotProvider, model: string, now = Date.now()): ModelTrouble | null {
  if (provider.notOnPlan.includes(model)) return { kind: 'notOnPlan' }
  const waits: Array<number | null> = []
  if (provider.accountLimit) waits.push(provider.accountLimit.until)
  if (model in provider.modelLimits) waits.push(provider.modelLimits[model]!)
  for (const limit of provider.limits) if (isUsedUp(limit) && limitApplies(limit, model)) waits.push(limit.resetsAt ?? null)
  const left = waits.filter((until) => until === null || until > now)
  if (left.length === 0) return null
  return { kind: 'limited', until: left.includes(null) ? null : Math.max(...(left as number[])) }
}

/** The usable rows of `fallback_providers`, in Hermes's order. */
export function parseBackups(config: unknown): ModelRoute[] {
  return rows(field(config, 'fallback_providers')).flatMap((row) => {
    const provider = nonBlank(str(field(row, 'provider')))
    const model = nonBlank(str(field(row, 'model')))
    return provider && model ? [{ provider, model }] : []
  })
}

/** Backups kept the old way (`fallback_model`, or one that isn't in a list): Hermes honours them, but they're only changed in the file. */
export function hasOldBackups(config: unknown): boolean {
  const list = field(config, 'fallback_providers')
  const old = field(config, 'fallback_model')
  return (list !== undefined && list !== null && !Array.isArray(list)) || (isObject(old) && Object.keys(old).length > 0) || (Array.isArray(old) && old.length > 0) || (typeof old === 'string' && old !== '')
}

export const sameRoute = (a: ModelRoute, b: ModelRoute) => a.provider === b.provider && a.model === b.model

export class BotModel extends Observable {
  phase: ListPhase = 'loading'
  failure: string | null = null
  current: ModelRoute | null = null
  /** The providers this Bot can use now, with their models. */
  providers: BotProvider[] = []
  /** Hermes's reason it can't reply (`setup.runtime_check`). */
  notWorking: string | null = null
  /** `null` until they're read, or when this gateway can't say. */
  backups: ModelRoute[] | null = null
  backupsAreOld = false
  problem: string | null = null
  notice: string | null = null
  isBusy = false
  isDemo = false
  private revision = 0

  constructor(
    readonly profile: string,
    private readonly rpc: RPCSource,
    private readonly http: HTTPSource,
    /** Tells the roster its Bot's model changed. */
    private readonly onSwitched: () => void = () => {}
  ) {
    super()
  }

  provider(slug: string): BotProvider | undefined {
    return this.providers.find((item) => item.slug === slug)
  }

  providerName(slug: string): string {
    return this.provider(slug)?.name ?? slug
  }

  /** Why new chats can't get a reply now. What the provider said comes first: it knows when that ends. */
  trouble(now = Date.now()): ModelTrouble | null {
    const { current } = this
    const provider = current && this.provider(current.provider)
    const known = provider ? routeTrouble(provider, current.model, now) : null
    return known ?? (this.notWorking === null ? null : { kind: 'broken', message: this.notWorking })
  }

  async refresh(): Promise<void> {
    const rpc = this.rpc()
    if (this.isDemo || !rpc) return
    const revision = ++this.revision
    const [options, check, config] = await Promise.all([
      rpc.request<unknown>('model.options', { profile: this.profile }, 20_000).then((value) => ({ value })).catch((error: unknown) => ({ error })),
      rpc.request<unknown>('setup.runtime_check', { profile: this.profile }, 20_000).catch(() => undefined),
      this.readConfig().catch(() => undefined)
    ])
    if (revision !== this.revision) return
    if ('value' in options) {
      this.providers = rows(field(options.value, 'providers')).map(parseBotProvider).filter((item): item is BotProvider => item !== null)
      const provider = nonBlank(str(field(options.value, 'provider')))
      const model = nonBlank(str(field(options.value, 'model')))
      this.current = provider && model ? { provider, model } : null
      this.phase = 'ready'
      this.failure = null
    } else {
      this.failure = describeError(options.error)
      if (this.phase !== 'ready') this.phase = 'failed'
    }
    // No answer isn't "it works" or "it doesn't": what was known stays.
    if (typeof field(check, 'ok') === 'boolean') this.notWorking = field(check, 'ok') === false ? (nonBlank(str(field(check, 'error'))) ?? 'Hermes has no model it can use for this Bot.') : null
    if (config !== undefined) this.takeBackups(config)
    this.changed()
  }

  /** Makes `route` the model new chats start on. A pricier one asks first. */
  async choose(route: ModelRoute, confirmed = false): Promise<ModelSwitch> {
    this.problem = null
    this.notice = null
    if (this.isDemo) {
      this.current = route
      this.notWorking = null
      this.notice = `New chats start on ${route.model}.`
      this.changed()
      return { kind: 'switched' }
    }
    const rpc = this.rpc()
    if (!rpc) return { kind: 'failed', message: 'You’re not connected to Hermes.' }
    this.busy(true)
    try {
      const result = await rpc.request<unknown>('profiles.configure', { name: this.profile, ...route, ...(confirmed ? { confirm_expensive_model: true } : {}) })
      if (field(result, 'confirm_required') === true) return { kind: 'needsConfirmation', message: nonBlank(str(field(result, 'confirm_message'))) ?? `${route.model} costs more than the model this Bot uses now.` }
      if (field(field(result, 'applied'), 'model') === false) return { kind: 'failed', message: 'Hermes didn’t save it. The model is as it was.' }
      this.current = route
      this.notice = `New chats start on ${route.model}.`
      this.onSwitched()
      await this.refresh()
      return { kind: 'switched' }
    } catch (error) {
      return { kind: 'failed', message: describeError(error) }
    } finally {
      this.busy(false)
    }
  }

  addBackup(route: ModelRoute): Promise<boolean> {
    return this.changeBackups((list) => [...list, route])
  }

  removeBackup(route: ModelRoute): Promise<boolean> {
    return this.changeBackups((list) => list.filter((row) => !sameRoute({ provider: str(field(row, 'provider')) ?? '', model: str(field(row, 'model')) ?? '' }, route)))
  }

  /**
   * Hermes takes only the whole list, so it's read again first and goes back row for row, with what
   * else a row holds (its address, say). If it isn't the list on screen, that's shown and nothing is
   * written: a backup decides who gets the Bot's chats.
   */
  private async changeBackups(edit: (list: unknown[]) => unknown[]): Promise<boolean> {
    if (this.isBusy) return false
    this.problem = null
    this.notice = null
    if (this.isDemo) {
      this.backups = parseBackups({ fallback_providers: edit(this.backups ?? []) })
      this.changed()
      return true
    }
    this.busy(true)
    try {
      const config = await this.readConfig()
      const seen = JSON.stringify(this.backups)
      this.takeBackups(config)
      if (this.backupsAreOld || JSON.stringify(this.backups) !== seen) {
        this.problem = 'The backups changed on Hermes since you opened this. Here’s the list now; nothing was saved.'
        return false
      }
      const http = this.http()!
      await http(profilePath('/api/config', this.profile), { method: 'PUT', body: { config: { fallback_providers: edit(rows(field(config, 'fallback_providers'))) }, profile: this.profile } })
      this.takeBackups(await this.readConfig())
      return true
    } catch (error) {
      this.problem = `The backups weren’t changed. ${gatewayReason(error)}`
      return false
    } finally {
      this.busy(false)
    }
  }

  /** The config as written, without defaults or filled-in keys. */
  private async readConfig(): Promise<unknown> {
    const http = this.http()
    if (!http) throw new Error('You’re not connected to Hermes.')
    return http<unknown>(profilePath('/api/config', this.profile, '&include_defaults=false'))
  }

  private takeBackups(config: unknown) {
    this.backups = parseBackups(config)
    this.backupsAreOld = hasOldBackups(config)
  }

  private busy(is: boolean) {
    this.isBusy = is
    this.changed()
  }

  showDemo(values: { current: ModelRoute; providers: BotProvider[]; backups: ModelRoute[]; notWorking?: string }) {
    this.isDemo = true
    this.current = values.current
    this.providers = values.providers
    this.backups = values.backups
    this.notWorking = values.notWorking ?? null
    this.phase = 'ready'
    this.changed()
  }
}
