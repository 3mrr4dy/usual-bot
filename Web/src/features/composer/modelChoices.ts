/**
 * Port of `ModelControls` (UsualUI/Thread/ModelControls.swift) and `ModelChoices`
 * (UsualUI/Thread/ModelPicker.swift): how a chat's model and thinking level read, and what the
 * model list shows for a search. Kept apart from the views so it can be tested.
 */
import type { ChatModel, ChatModelProvider, ReasoningLevel } from '@/model/chat/chatModel'
import { effortName, modelLevels, reasons, shownReasoning } from '@/model/chat/chatModel'
import { matchesModel } from '@/features/composer/modelAuthors'
import { modelName } from '@/model/chat/modelName'

/** A model ID as people say it (`modelName`): `x-ai/grok-5` reads "Grok 5", and one without a rule loses only its vendor folder. */
export function shortModel(name: string): string {
  return modelName(name)
}

const levelNames: Record<ReasoningLevel, string> = {
  none: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent',
  enabled: 'On'
}

export function levelName(level: ReasoningLevel): string {
  return levelNames[level]
}

/** A level in the provider's own words when the gateway passes them on, else ours. */
export function levelLabel(providers: readonly ChatModelProvider[], model: ChatModel, level: ReasoningLevel): string {
  return effortName(providers, model, level) ?? levelName(level)
}

/** Whether `model` takes a thinking level; assumed when the catalogue doesn't say. */
export function takesReasoning(providers: readonly ChatModelProvider[], model: ChatModel): boolean {
  const provider = providers.find((item) => item.slug === model.provider)
  return provider ? reasons(provider, model.name) : true
}

export type Thinking =
  /** The model doesn't think, or its provider isn't in the catalogue yet: nothing to say. */
  | { kind: 'none' }
  /** It may think, but the gateway names no level to pick. */
  | { kind: 'managed' }
  /** It takes the one level. */
  | { kind: 'fixed'; level: ReasoningLevel }
  /** `current` is absent on the provider's own default, when that isn't reported. */
  | { kind: 'choice'; levels: ReasoningLevel[]; current?: ReasoningLevel }

/** What can be said, or picked, about how hard `model` thinks. Never a level the gateway didn't name. */
export function thinkingOf(providers: readonly ChatModelProvider[], model: ChatModel): Thinking {
  if (!providers.some((item) => item.slug === model.provider) || !takesReasoning(providers, model)) return { kind: 'none' }
  const levels = modelLevels(providers, model)
  if (levels.length === 0) return { kind: 'managed' }
  if (levels.length === 1) return { kind: 'fixed', level: levels[0]! }
  const current = shownReasoning(providers, model)
  return { kind: 'choice', levels, current: current && levels.includes(current) ? current : undefined }
}

/** "Always High": a level that's shown, not picked. */
export function fixedLevelWords(providers: readonly ChatModelProvider[], model: ChatModel, level: ReasoningLevel): string {
  if (level === 'none') return levelLabel(providers, model, level)
  return level === 'enabled' ? 'Always on' : `Always ${levelLabel(providers, model, level)}`
}

export interface ModelGroup {
  provider: ChatModelProvider
  models: string[]
}

/** The chat's provider first, then the others, each narrowed by the search's words: a model's name or ID, its maker or its provider. */
export function modelGroups(providers: readonly ChatModelProvider[], current: ChatModel, query: string): ModelGroup[] {
  const ordered = [...providers.filter((item) => item.slug === current.provider), ...providers.filter((item) => item.slug !== current.provider)]
  return ordered.flatMap((provider) => {
    // The chat's model may sit outside an aggregator's shortlist.
    const names = provider.slug === current.provider && !provider.models.includes(current.name) ? [current.name, ...provider.models] : provider.models
    const matching = names.filter((name) => matchesModel(query, provider, name))
    return matching.length === 0 ? [] : [{ provider, models: matching }]
  })
}

/** Whether `name` is the model the roster lists as the Bot's default. */
export function isBotDefault(details: { model?: string | null; provider?: string | null } | null | undefined, name: string, provider: string): boolean {
  if (!details?.model) return false
  return details.model === name && (details.provider ? details.provider === provider : true)
}

/** How full the context must be for the bar to turn amber and Compress to stand out. Hermes's own automatic threshold isn't reported, so the app doesn't name one. */
export const fillingPercent = 70

/** Whether the prompt cache is warm, and how long for, in words. */
export function promptCacheWords(warmUntil: number, now = Date.now()): string {
  if (warmUntil <= now) return 'Prompt cache cold: the next message costs full price'
  const minutes = Math.floor((warmUntil - now) / 60_000)
  if (minutes < 1) return 'Prompt cached for under a minute more'
  return `Prompt cached for ${minutes} more min`
}
