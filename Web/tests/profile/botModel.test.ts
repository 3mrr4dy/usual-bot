import { describe, expect, it, vi } from 'vitest'
import type { GatewayHTTP } from '@/gateway/http'
import type { RPC } from '@/gateway/rpc'
import { BotModel, hasOldBackups, parseBotProvider, routeTrouble } from '@/model/profile/BotModel'

const now = Date.parse('2026-01-01T12:00:00Z')
const row = (extra: object) => parseBotProvider({ slug: 'a', name: 'A', models: ['one', 'two'], ...extra })!
const backup = { provider: 'b', model: 'three', base_url: 'http://192.0.2.1/v1' }

function gateway(options: { config?: Record<string, unknown>; configure?: unknown; check?: unknown } = {}) {
  let config = options.config ?? { fallback_providers: [backup] }
  const request = vi.fn(async (method: string, _params: Record<string, unknown>) => {
    if (method === 'model.options') return { provider: 'a', model: 'one', providers: [{ slug: 'a', name: 'A', models: ['one', 'two'] }] }
    if (method === 'setup.runtime_check') return options.check ?? { ok: true }
    return options.configure ?? { applied: { model: true } }
  })
  const http = vi.fn(async (_path: string, init?: { method?: string; body?: { config: Record<string, unknown> } }) => {
    if (init?.method === 'PUT') config = { ...config, ...init.body!.config }
    return config
  })
  const bot = new BotModel('ops', () => ({ request }) as unknown as RPC, () => http as unknown as GatewayHTTP)
  return { bot, request, http, set: (next: Record<string, unknown>) => (config = next), config: () => config }
}

describe('whether a model can answer', () => {
  it('stops every model of a login that waits, and only the named ones otherwise, until the time passes', () => {
    const account = row({ limit: { scope: 'account', resets_at: '2026-01-01T13:00:00Z' } })
    expect(routeTrouble(account, 'two', now)).toEqual({ kind: 'limited', until: Date.parse('2026-01-01T13:00:00Z') })
    expect(routeTrouble(account, 'two', now + 3_600_001)).toBeNull()
    const models = row({ limit: { scope: 'models', models: { one: '2026-01-01T13:00:00Z' } }, unavailable_models: ['two'] })
    expect(routeTrouble(models, 'one', now)?.kind).toBe('limited')
    expect(routeTrouble(models, 'two', now)?.kind).toBe('notOnPlan')
  })

  it('doesn’t make up a time', () => {
    expect(routeTrouble(row({ limit: { scope: 'account' } }), 'one', now)).toEqual({ kind: 'limited', until: null })
  })
})

describe('one Bot’s model', () => {
  it('changes that profile only, and waits for a yes to a dearer one', async () => {
    const { bot, request } = gateway({ configure: { confirm_required: true, confirm_message: 'It costs more.' } })
    await bot.refresh()
    expect(await bot.choose({ provider: 'a', model: 'two' })).toEqual({ kind: 'needsConfirmation', message: 'It costs more.' })
    expect(bot.current).toEqual({ provider: 'a', model: 'one' })
    expect(request).toHaveBeenLastCalledWith('profiles.configure', { name: 'ops', provider: 'a', model: 'two' })
    expect(request.mock.calls.filter(([method]) => method !== 'profiles.configure').every(([, params]) => params.profile === 'ops')).toBe(true)
  })

  it('never moves by itself when the model can’t reply', async () => {
    const { bot, request, http } = gateway({ check: { ok: false, error: 'Signed out' } })
    await bot.refresh()
    expect(bot.trouble()).toEqual({ kind: 'broken', message: 'Signed out' })
    expect(request).not.toHaveBeenCalledWith('profiles.configure', expect.anything())
    expect(http.mock.calls.every(([, init]) => init?.method === undefined)).toBe(true)
  })

  it('keeps what else a backup’s row holds when another is added', async () => {
    const { bot, config, http } = gateway()
    await bot.refresh()
    expect(await bot.addBackup({ provider: 'a', model: 'two' })).toBe(true)
    // Only the list, for this profile: Hermes merges the rest of the file as it is.
    expect(http.mock.calls.filter(([, init]) => init?.method === 'PUT')).toEqual([
      ['/api/config?profile=ops', { method: 'PUT', body: { profile: 'ops', config: { fallback_providers: [backup, { provider: 'a', model: 'two' }] } } }]
    ])
    expect(config().fallback_providers).toEqual([backup, { provider: 'a', model: 'two' }])
    expect(await bot.removeBackup({ provider: 'b', model: 'three' })).toBe(true)
    expect(config().fallback_providers).toEqual([{ provider: 'a', model: 'two' }])
  })

  it('writes nothing over backups that changed elsewhere, and shows them', async () => {
    const { bot, set, config } = gateway()
    await bot.refresh()
    set({ fallback_providers: [] })
    expect(await bot.addBackup({ provider: 'a', model: 'two' })).toBe(false)
    expect(config().fallback_providers).toEqual([])
    expect(bot.backups).toEqual([])
    expect(bot.problem).not.toBeNull()
  })

  it('leaves backups kept the old way to the file', () => {
    expect(hasOldBackups({ fallback_model: { provider: 'b', model: 'three' } })).toBe(true)
    expect(hasOldBackups({ fallback_providers: { provider: 'b' } })).toBe(true)
    expect(hasOldBackups({ fallback_providers: [backup] })).toBe(false)
  })
})
