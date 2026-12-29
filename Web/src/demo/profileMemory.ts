/** The demo's memories and models by Bot: Ledger has a change waiting for you and a sign-in that ended, Atlas has a backup model. */
import { demoProviders } from '@/demo/profileUsage'
import { type Memory, MemoryList, type PendingMemory } from '@/model/memory/MemoryList'
import { BotModel } from '@/model/profile/BotModel'

const notes = (...texts: string[]): Memory[] => texts.map((text, index) => ({ id: `demo-note-${index}`, source: 'notes', text, isCut: false }))
const aboutYou: Memory[] = [
  { id: 'demo-you-0', source: 'you', text: 'Prefers short answers with the numbers first.', isCut: false },
  { id: 'demo-you-1', source: 'you', text: 'يفضّل الردود بالعربية في الأمور المالية.', isCut: false }
]

const work: Record<string, Memory[]> = {
  ledger: notes('Invoices are numbered by year and month, such as 2026-10-004.', 'Hosting is billed on the 3rd. Compare it with last month before approving.'),
  ops: notes('db-1 is the primary database. Take a snapshot before any migration.')
}

const waiting: PendingMemory[] = [
  { id: '0000demo', source: 'notes', summary: 'Remember the new due date', changes: [{ before: null, after: 'Supplier invoices are due within 14 days, not 30.' }], isStale: false }
]

export function demoMemoryList(profile: string, isWork: boolean): MemoryList {
  const list = new MemoryList(profile, () => null)
  list.showDemo(isWork ? [...(work[profile] ?? notes('Releases go out on Thursdays.')), ...aboutYou] : [], isWork && profile === 'ledger' ? waiting : [])
  return list
}

export function demoBotModel(profile: string, now: number): BotModel {
  const bot = new BotModel(profile, () => null, () => null)
  bot.showDemo({
    current: { provider: 'anthropic', model: 'claude-sonnet-5-5' },
    providers: demoProviders(now).map((provider) => ({ ...provider, modelLimits: {}, notOnPlan: [] })),
    backups: profile === 'atlas' ? [{ provider: 'openrouter', model: 'deepseek/deepseek-v4' }] : [],
    ...(profile === 'ledger' ? { notWorking: 'This Bot’s Anthropic sign-in has ended.' } : {})
  })
  return bot
}
