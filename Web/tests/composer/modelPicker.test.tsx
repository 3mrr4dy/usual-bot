// @vitest-environment jsdom
/** Who makes and who serves a model, and the levels a chat's model is offered with. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThinkingControl } from '@/features/composer/ChatModelSection'
import { authorGroups, authorOf, matchesModel, sameNamed } from '@/features/composer/modelAuthors'
import { fixedLevelWords, levelLabel, thinkingOf } from '@/features/composer/modelChoices'
import { ModelList } from '@/features/composer/ModelPicker'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type ChatModelProvider, parseChatModelProvider } from '@/model/chat/chatModel'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

const provider = (fields: Partial<ChatModelProvider> = {}): ChatModelProvider => ({ slug: 'opencode-go', name: 'OpenCode Go', models: [], limits: [], withoutReasoning: [], ...fields })
const go = provider({ models: ['glm-5.1', 'deepseek-v4', 'kimi-k2.5', 'gpt-5.1', 'claude-sonnet-5-5', 'house-blend'] })

describe('who made a model', () => {
  it.each([
    ['anthropic/claude-sonnet-5-5', 'Anthropic'],
    ['openai/gpt-oss-120b', 'OpenAI'],
    ['qwen3-coder', 'Qwen'],
    ['moonshotai/kimi-k2.5', 'Kimi'],
    ['o5-mini', 'OpenAI'],
    ['acme-labs/thing', 'Acme Labs'],
    ['accounts/fireworks/models/deepseek-v4', 'DeepSeek'],
    ['accounts/fireworks/models/thing', 'Other'],
    ['olympus', 'Other']
  ])('reads %s as %s', (model, name) => {
    expect(authorOf(go, model).name).toBe(name)
  })

  it('takes the gateway’s word over the name, with or without the provider’s folder', () => {
    const named = provider({ labNames: { 'house-blend': 'moonshotai', 'gpt-like': 'acme' } })
    expect(authorOf(named, 'opencode-go/house-blend').name).toBe('Kimi')
    expect(authorOf(named, 'gpt-like').name).toBe('Acme')
  })

  it('leads with the maker of the model in use, and leaves Other last', () => {
    expect(authorGroups(go, go.models, 'kimi-k2.5').map((group) => group.author.name)).toEqual(['Kimi', 'Anthropic', 'DeepSeek', 'OpenAI', 'Z.ai', 'Other'])
  })

  it('finds a model by its maker, in Arabic too, and by its provider', () => {
    const found = (query: string) => go.models.filter((model) => matchesModel(query, go, model))
    expect(found('anthropic')).toEqual(['claude-sonnet-5-5'])
    expect(found('كلود')).toEqual(['claude-sonnet-5-5'])
    expect(found('opencode kimi')).toEqual(['kimi-k2.5'])
  })

  it('tells apart two versions whose names read the same', () => {
    expect([...sameNamed(['claude-opus-4-1', 'claude-opus-4-1-20250805', 'gpt-5.1'])]).toEqual(['claude-opus-4-1', 'claude-opus-4-1-20250805'])
  })
})

const parsed = parseChatModelProvider({
  slug: 'go',
  name: 'Go',
  models: ['full', 'toggle', 'single', 'always', 'silent', 'never'],
  capabilities: {
    full: { reasoning_efforts: [{ id: 'low', label: 'Light' }, 'high', 'max'] },
    toggle: { can_disable_reasoning: true },
    single: { can_disable_reasoning: false, reasoning_efforts: ['high'] },
    silent: {},
    never: { reasoning: false }
  }
})!
const on = (name: string, reasoning?: 'low' | 'high') => ({ name, provider: 'go', reasoning })

describe('thinking', () => {
  it('offers only what the gateway names', () => {
    expect(thinkingOf([parsed], on('full', 'high'))).toEqual({ kind: 'choice', levels: ['none', 'low', 'high', 'max'], current: 'high' })
    expect(thinkingOf([parsed], on('toggle', 'high'))).toEqual({ kind: 'choice', levels: ['none', 'enabled'], current: 'enabled' })
    expect(thinkingOf([parsed], on('single'))).toEqual({ kind: 'fixed', level: 'high' })
    expect(thinkingOf([parsed], on('silent', 'high'))).toEqual({ kind: 'managed' })
    expect(thinkingOf([parsed], on('never'))).toEqual({ kind: 'none' })
    expect(thinkingOf([], on('full'))).toEqual({ kind: 'none' })
  })

  it('uses the provider’s word for a level, and ours without one', () => {
    expect(levelLabel([parsed], on('full'), 'low')).toBe('Light')
    expect(levelLabel([parsed], on('toggle'), 'enabled')).toBe('On')
    expect(fixedLevelWords([parsed], on('single'), 'high')).toBe('Always High')
    expect(fixedLevelWords([parsed], on('single'), 'enabled')).toBe('Always on')
  })
})

let page: HTMLElement
let root: Root
beforeEach(() => {
  page = document.body.appendChild(document.createElement('div'))
  root = createRoot(page)
})
afterEach(async () => {
  await act(async () => root.unmount())
  page.remove()
})
const radios = () => [...page.querySelectorAll<HTMLElement>('[role=radio]')]

describe('the thinking control', () => {
  const setReasoning = vi.fn()
  const show = (name: string, reasoning?: 'low' | 'high') =>
    act(async () => root.render(<ThinkingControl thread={{ modelProviders: [parsed], contactId: 'session:1', setReasoning } as unknown as ChatThread} model={on(name, reasoning)} agentName="Scout" />))

  it('picks a level with one press, and never unpicks the one in use', async () => {
    await show('full', 'low')
    expect(radios().map((item) => [item.textContent, item.getAttribute('aria-checked')])).toEqual([['Off', 'false'], ['Light', 'true'], ['High', 'false'], ['Max', 'false']])
    await act(async () => radios()[1]!.click())
    expect(setReasoning).not.toHaveBeenCalled()
    await act(async () => radios()[3]!.click())
    expect(setReasoning).toHaveBeenCalledExactlyOnceWith('max')
  })

  it('says what it can’t change, with nothing to press', async () => {
    await show('silent')
    expect(page.textContent).toBe('ThinkingManaged by provider')
    await show('single')
    expect(page.textContent).toBe('ThinkingAlways High')
    expect(radios()).toHaveLength(0)
  })
})

describe('the model list', () => {
  it('heads one service’s models by who made them, folds the others, and marks the one in use', async () => {
    const claude = provider({ slug: 'anthropic', name: 'Anthropic', models: ['claude-opus-5-5'] })
    const thread = { modelProviders: [claude, go], model: { name: 'deepseek-v4', provider: 'opencode-go' }, contactId: 'session:1' } as unknown as ChatThread
    await act(async () => root.render(<ModelList thread={thread} agentName="Scout" agentDefault={undefined} picking={{ switchTo: vi.fn(), makeDefault: vi.fn(), alerts: <></> }} dismiss={() => undefined} phone={false} />))
    const groups = [...page.querySelectorAll('[data-models] [role=group]')].map((item) => item.getAttribute('aria-label'))
    expect(groups).toEqual(['OpenCode Go', 'DeepSeek', 'Anthropic', 'Kimi', 'OpenAI', 'Z.ai', 'Other', 'Anthropic'])
    expect(page.querySelector('[aria-current]')?.textContent).toBe('DeepSeek V4')
    const other = page.querySelector<HTMLButtonElement>('[aria-expanded]')!
    expect(other.getAttribute('aria-expanded')).toBe('false')
    await act(async () => other.click())
    expect(page.textContent).toContain('Claude Opus 5.5')
  })
})
