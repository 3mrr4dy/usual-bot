/**
 * Port of HermesKit/Chat/ChatModel.swift's values and ChatThread+Usage.swift's `ChatUsage` and
 * `PromptCache`. `ModelProvider`'s limits are the usage port's (`model/usage/planLimit.ts`); a chat
 * adds which models can't take a reasoning level.
 */
import { field, int, isObject, nonBlank, num, str } from '@/gateway/json'
import { type ModelProvider, parseModelProvider } from '@/model/usage/planLimit'

/** How hard the Bot thinks before answering: Hermes's levels, lowest first, and off (`none`). */
export const reasoningLevels = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent', 'enabled'] as const
export type ReasoningLevel = (typeof reasoningLevels)[number]

export function parseReasoning(value: unknown): ReasoningLevel | undefined {
  return typeof value === 'string' && (reasoningLevels as readonly string[]).includes(value) ? (value as ReasoningLevel) : undefined
}

/**
 * What Hermes sends for `level` on a model that takes only `allowed`, so the page shows and sends the
 * same: the level itself when allowed, else the nearest weaker one, else the weakest. Off never
 * stands in for a level (`agent/reasoning_effort.py`, `clamp_effort`).
 */
export function nearestLevel(level: ReasoningLevel, allowed: readonly ReasoningLevel[]): ReasoningLevel {
  if (allowed.length === 0 || allowed.includes(level)) return level
  const rank = (item: ReasoningLevel) => reasoningLevels.indexOf(item)
  const levels = allowed.filter((item) => item !== 'none').sort((lhs, rhs) => rank(lhs) - rank(rhs))
  return levels.filter((item) => rank(item) < rank(level)).pop() ?? levels[0] ?? level
}

/** The model a chat runs on and how hard it thinks, as the gateway reports it (`session.info`). */
export interface ChatModel {
  name: string
  provider: string
  /** Absent while the gateway hasn't said, or when the chat uses the provider's default. */
  reasoning?: ReasoningLevel
  wire?: ReasoningLevel
}

/** From a `session.info` payload, or the `info` a resume or create returns. */
export function parseChatModel(info: unknown): ChatModel | null {
  const name = nonBlank(str(field(info, 'model')))
  if (name === undefined) return null
  return { name, provider: str(field(info, 'provider')) ?? '', reasoning: parseReasoning(field(info, 'reasoning_effort')), wire: parseReasoning(field(info, 'reasoning_effort_wire')) }
}

/** A provider in the gateway's catalog, with the models whose entry says they can't take a reasoning level. */
export interface ChatModelProvider extends ModelProvider {
  withoutReasoning: string[]
  /** The levels a model declares it takes (Hermes 1.0's `reasoning_efforts`); absence is unknown. */
  declaredLevels?: Record<string, ReasoningLevel[]>
  /** Models that always think, so Off isn't offered (`can_disable_reasoning: false`). */
  withoutOff?: string[]
  labNames?: Record<string, string>
  effortLabels?: Record<string, Partial<Record<ReasoningLevel, string>>>
  defaults?: Record<string, ReasoningLevel>
}

export function parseChatModelProvider(row: unknown): ChatModelProvider | null {
  const provider = parseModelProvider(row)
  if (!provider) return null
  const capabilities = field(row, 'capabilities')
  const withoutReasoning: string[] = []
  const declaredLevels: Record<string, ReasoningLevel[]> = Object.create(null)
  const withoutOff: string[] = []
  const labNames: NonNullable<ChatModelProvider['labNames']> = Object.create(null)
  const effortLabels: NonNullable<ChatModelProvider['effortLabels']> = Object.create(null)
  const defaults: Record<string, ReasoningLevel> = Object.create(null)
  const raw = field(row, 'models')
  const all = Array.isArray(raw) ? raw.flatMap(m => nonBlank(str(m) ?? str(field(m, 'id'))) ?? []) : []
  const excluded = new Set<string>()
  if (isObject(capabilities)) {
    for (const [model, entry] of Object.entries(capabilities)) {
      const lab = nonBlank(str(field(entry, 'model_lab')))
      if (lab) labNames[model] = lab
      if (field(entry, 'chat_model') === false) excluded.add(model)
      const rc = field(entry, 'reasoning')
      if (rc === false || field(rc, 'supported') === false) {
        withoutReasoning.push(model)
        continue
      }
      const toggle = field(entry, 'can_disable_reasoning') ?? field(rc, 'toggle')
      const listed = field(entry, 'reasoning_efforts') ?? field(entry, 'supported_efforts') ?? field(rc, 'effort') ?? field(rc, 'supported_efforts')
      const levels = new Set<ReasoningLevel>()
      for (const option of Array.isArray(listed) ? listed : []) {
        const id = str(option) ?? str(field(option, 'id')) ?? str(field(option, 'value'))
        const level = parseReasoning(id?.trim().toLowerCase())
        if (!level || level === 'enabled') continue
        levels.add(level)
        const label = nonBlank(str(field(option, 'label')) ?? str(field(option, 'name')) ?? str(field(field(entry, 'reasoning_labels'), level)))
        if (label && label.length <= 48) (effortLabels[model] ??= {})[level] = label
      }
      if (field(entry, 'persistent_reasoning') === true) levels.add('persistent')
      if (toggle === false || field(rc, 'mandatory') === true) withoutOff.push(model)
      if (!levels.size && toggle === true) levels.add('enabled')
      if (levels.size) declaredLevels[model] = [...levels]
      const fallback = parseReasoning(field(entry, 'reasoning_default') ?? field(field(rc, 'default'), 'value'))
      if (fallback && levels.has(fallback)) defaults[model] = fallback
    }
  }
  const models = [...new Set([...provider.models, ...all])].filter(name => !excluded.has(name) && !/(?:^|[-/])embeddings?(?:-|$)/i.test(name))
  return { ...provider, models, withoutReasoning, declaredLevels, withoutOff, labNames, effortLabels, defaults }
}

function keyFor(provider: ChatModelProvider, name: string): string {
  if (provider.models.includes(name) || Object.hasOwn(provider.declaredLevels ?? {}, name)) return name
  const prefix = provider.slug + '/'
  return name.startsWith(prefix) ? name.slice(prefix.length) : name
}

/** No synthetic effort ladder for a silent gateway or a provider-controlled model. */
export function levelsFor(provider: ChatModelProvider, model: string): ReasoningLevel[] {
  const key = keyFor(provider, model)
  if (!reasons(provider, key)) return []
  const declared = provider.declaredLevels?.[key]
  if (!Array.isArray(declared) || !declared.length) return []
  return reasoningLevels.filter(level => level === 'none' ? !provider.withoutOff?.includes(key) : declared.includes(level))
}

export function modelLevels(providers: readonly ChatModelProvider[], model: ChatModel): ReasoningLevel[] {
  const provider = providers.find(item => item.slug === model.provider)
  return provider ? levelsFor(provider, model.name) : []
}

export function effortName(providers: readonly ChatModelProvider[], model: ChatModel, level: ReasoningLevel): string | undefined {
  const p = providers.find(item => item.slug === model.provider)
  return p?.effortLabels?.[keyFor(p, model.name)]?.[level]
}

export function shownReasoning(providers: readonly ChatModelProvider[], model: ChatModel): ReasoningLevel | undefined {
  const p = providers.find(item => item.slug === model.provider)
  const levels = modelLevels(providers, model)
  const current = model.wire ?? model.reasoning
  if (!current) return p?.defaults?.[keyFor(p, model.name)] ?? (levels.length === 1 ? levels[0] : undefined)
  if (levels.includes('enabled')) return current === 'none' ? 'none' : 'enabled'
  return nearestLevel(current, levels)
}

export function reasons(provider: ChatModelProvider, model: string): boolean {
  return !provider.withoutReasoning.includes(keyFor(provider, model))
}

/** What came of asking to switch a chat's model. */
export type ModelSwitch =
  /** The chat runs on it now. */
  | { kind: 'switched' }
  /** A reply is being written; the switch happens when the next message starts. */
  | { kind: 'next' }
  /** The gateway wants a yes first (an expensive model, say); ask again with `confirmed`. */
  | { kind: 'needsConfirmation'; message: string }
  | { kind: 'failed'; message: string }

/** How much of the model's context a chat fills, and the tokens it has used (`session.usage`, and with every reply). Hermes keeps no cost for a chat. */
export interface ChatUsage {
  /** `null` before the first reply tells the gateway how full the context is. */
  context: { used: number; max: number; percent: number; estimated: boolean } | null
  input: number
  output: number
  calls: number
  compressions: number
}

export function parseChatUsage(json: unknown): ChatUsage | null {
  if (!isObject(json)) return null
  const count = (key: string) => int(json[key]) ?? 0
  const max = count('context_max')
  return {
    context: max > 0 ? { used: count('context_used'), max, percent: count('context_percent'), estimated: json.context_estimated === true } : null,
    input: count('input'),
    output: count('output'),
    calls: count('calls'),
    compressions: count('compressions')
  }
}

/**
 * Whether the provider still has this chat's prompt cached, so the next message reads it cheaply,
 * and until when (Hermes 0.23.6 and later). In the past once it's cold: Hermes says `0` when a model
 * switch or a compaction emptied it.
 */
export interface PromptCache {
  /** ms since 1970. */
  warmUntil: number
}

export function isWarm(cache: PromptCache, now = Date.now()): boolean {
  return cache.warmUntil > now
}

/**
 * The cache's time left wherever Hermes put it in `payload`: a live agent's usage says
 * `cache_warm_until`, while a chat with no agent since a restart, and the keep-alive frames, say
 * `prompt_cache_warm_until`. Leaving the field out means it doesn't know, which isn't "cold".
 */
export function reportedPromptCache(payload: unknown): PromptCache | null {
  for (const container of [field(payload, 'usage'), payload]) {
    for (const key of ['cache_warm_until', 'prompt_cache_warm_until']) {
      const seconds = num(field(container, key))
      if (seconds !== undefined && seconds >= 0) return { warmUntil: seconds * 1000 }
    }
  }
  return null
}

/** `12.3k`, `1.2M`: token counts for people. */
export function tokens(count: number): string {
  const short = (value: number) => (Math.round(value * 10) / 10).toString()
  if (count < 1_000) return `${count}`
  if (count < 1_000_000) return `${short(count / 1_000)}k`
  return `${short(count / 1_000_000)}M`
}
