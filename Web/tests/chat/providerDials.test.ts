import { describe, it, expect } from 'vitest'
import { effortName, levelsFor, modelLevels, parseChatModel, parseChatModelProvider, reasons, shownReasoning } from '@/model/chat/chatModel'

const models = ['kimi-k3', 'deepseek-v4-pro', 'deepseek-v4.1-flash', 'minimax-m3', 'qwen3.8-max', 'gpt-6-luna', 'automatic', 'plain', 'text-embedding-3-small']
const go = parseChatModelProvider({
  slug: 'opencode-go', name: 'OpenCode Go', models, featured_models: ['gpt-6-luna'],
  capabilities: {
    'kimi-k3': { reasoning_efforts: ['max'], model_lab: 'moonshotai', can_disable_reasoning: false },
    'deepseek-v4-pro': { reasoning_efforts: ['high', 'max'], can_disable_reasoning: false },
    'deepseek-v4.1-flash': { reasoning_efforts: ['low', 'high', 'max'], can_disable_reasoning: false },
    'qwen3.8-max': { reasoning: { supported: true, toggle: true, effort: ['low','medium','xhigh'] } },
    'minimax-m3': { reasoning: true, can_disable_reasoning: true },
    'gpt-6-luna': { reasoning_efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'] },
    automatic: { reasoning: true },
    plain: { reasoning: false }
  }
})!

describe('model-specific effort controls', () => {
  it('distinguishes six, three, two, one, toggle, managed and unsupported models', () => {
    expect(levelsFor(go, 'gpt-6-luna')).toEqual(['none','low','medium','high','xhigh','max'])
    expect(levelsFor(go, 'opencode-go/deepseek-v4.1-flash')).toEqual(['low','high','max'])
    expect(levelsFor(go, 'deepseek-v4-pro')).toEqual(['high','max'])
    expect(levelsFor(go, 'kimi-k3')).toEqual(['max'])
    expect(levelsFor(go, 'minimax-m3')).toEqual(['none','enabled'])
    expect(levelsFor(go, 'qwen3.8-max')).toEqual(['none','low','medium','xhigh'])
    expect(levelsFor(go, 'automatic')).toEqual([])
    expect(reasons(go, 'plain')).toBe(false)
    expect(go.labNames?.['kimi-k3']).toBe('moonshotai')
    expect(go.models).toHaveLength(models.length - 1)
    expect(go.models).not.toContain('text-embedding-3-small')
  })

  it('allows a different effort vocabulary for the same model on another provider and respects the effective level', () => {
    const other = parseChatModelProvider({ slug: 'custom', models: ['kimi-k3'], capabilities: {
      'kimi-k3': { reasoning_efforts: [{ id: 'low', label: 'Quick' }, 'max'], can_disable_reasoning: false }
    } })!
    const model = parseChatModel({ model: 'kimi-k3', provider: 'custom', reasoning_effort: 'max', reasoning_effort_wire: 'low' })!
    expect(modelLevels([go, other], model)).toEqual(['low','max'])
    expect(shownReasoning([go, other], model)).toBe('low')
    expect(effortName([go, other], model, 'low')).toBe('Quick')
    expect(shownReasoning([go], { name: 'kimi-k3', provider: go.slug })).toBe('max')
  })
})
