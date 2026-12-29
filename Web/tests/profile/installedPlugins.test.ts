import { describe, expect, it } from 'vitest'
import { installedPlugins, pluginRows } from '@/model/apps/installedPlugins'
import { makeContact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { FakeLink } from '../model/fakes'

const fixture = { plugins: [
  { key: 'calendar/example', name: 'Example', status: 'not enabled', source: 'bundled', description: 'Calendar', install_dir: 'PRIVATE', settings_schema: { token: 'PRIVATE' } },
  { key: 'usual-bot', name: 'usual-bot', status: 'enabled' },
  { name: 'no canonical key' }
] }

function setup() {
  const link = new FakeLink()
  link.set('online', null)
  link.answers['plugins.manage'] = ({ action }) => action === 'list' ? fixture : { ok: true, restart_required: true }
  const gateway = { onlineLink: link, connection: 1 } as unknown as GatewayModel
  const list = installedPlugins(gateway, makeContact({ id: 'agent', name: 'Bot', details: { profile: 'work' } }))
  return { gateway, link, list }
}

describe('Hermes plugins by profile', () => {
  it('only retains safe metadata with a canonical identifier', () => {
    const rows = pluginRows(fixture)
    expect(rows).toHaveLength(2)
    expect(JSON.stringify(rows)).not.toContain('PRIVATE')
    expect(rows[0]).toMatchObject({ bundled: true, enabled: false, canToggle: true })
    expect(rows[1].canToggle).toBe(false)
    expect(() => pluginRows({})).toThrow()
  })

  it('merges concurrent reads, guards overlapping toggles, and never sends force or another profile', async () => {
    const { list, link, gateway } = setup()
    await Promise.all([list.refresh(), list.refresh()])
    expect(link.sent).toHaveLength(1)
    expect(link.sent[0].params).toEqual({ action: 'list', profile: 'work' })
    const [item, own] = list.items
    expect(await list.setEnabled(own, false)).toBe(false)
    expect(await Promise.all([list.setEnabled(item, true), list.setEnabled(item, true)])).toEqual([true, false])
    expect(link.sent.at(-1)?.params).toEqual({ profile: 'work', action: 'toggle', key: 'calendar/example', enable: true })
    expect(list.items[0].enabled).toBe(true)
    expect(list.notice).toContain('Restart')
    expect(installedPlugins(gateway, makeContact({ id: 'default', name: 'Other' })).items).toEqual([])
  })

  it('preserves the last confirmed state after refusal, a lost connection or a failed refresh', async () => {
    const { list, link, gateway } = setup()
    await list.refresh()
    link.answers['plugins.manage'] = () => ({ ok: false, error: 'SECRET' })
    expect(await list.setEnabled(list.items[0], true)).toBe(false)
    expect(list.error).not.toContain('SECRET')
    link.answers['plugins.manage'] = () => { gateway.connection++; return { ok: true } }
    expect(await list.setEnabled(list.items[0], true)).toBe(false)
    link.answers['plugins.manage'] = () => { throw new Error('SECRET') }
    await list.refresh()
    expect(list.items[0].enabled).toBe(false)
    expect(list.error).not.toContain('SECRET')
  })
})
