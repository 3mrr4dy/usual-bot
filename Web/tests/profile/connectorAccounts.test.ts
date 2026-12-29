import { describe, expect, it, vi } from 'vitest'
import { ConnectorList, mergeConnectors } from '@/model/apps/ConnectorList'
import { FakeLink } from '../model/fakes'

function delayedReply() {
  let resolve!: (reply: unknown) => void
  const promise = new Promise<unknown>(done => { resolve = done })
  return { promise, resolve }
}

function setup() {
  const link = new FakeLink()
  link.set('online', null)
  const list = new ConnectorList('work', () => link, 1)
  const rows = ['left', 'right'].map(id => ({ connection_id: id, connector: 'mail', label: 'Mailbox ' + id, active: true, status: 'active' }))
  link.answers['connectors.list'] = () => ({ available: true, connectors: [{ connector: 'mail', connected: true }] })
  link.answers['connectors.catalog'] = () => ({ connectors: [{ slug: 'mail', name: 'Mail' }] })
  link.answers['connectors.accounts'] = () => ({ accounts: rows })
  return { link, list, rows }
}

describe('account controls', () => {
  it('loads the account IDs when sign-in finishes during a stale refresh', async () => {
    const { list, link, rows } = setup()
    await list.refresh()
    const stale = delayedReply()
    const listAgain = link.answers['connectors.list']
    link.answers['connectors.list'] = () => stale.promise
    const refreshing = list.refresh()
    link.answers['connectors.list'] = listAgain
    rows.push({ ...rows[0], connection_id: 'new' })
    link.answers['connectors.connect'] = () => ({ op_id: 'one', targets: [{ name: 'mail', state: 'connected' }] })
    await list.connect(list.connectors[0], () => {})
    stale.resolve({ available: false })
    await refreshing
    await vi.waitFor(() => expect(list.connectors[0].accountIds).toContain('new'))
  })

  it('skips cancelled sign-in even when its ID arrives late', async () => {
    const { list, link } = setup()
    await list.refresh()
    const pending = delayedReply()
    const open = vi.fn()
    link.answers['connectors.connect'] = () => pending.promise
    link.answers['connection.respond'] = () => ({})
    const operation = list.connect(list.connectors[0], open)
    await list.cancelConnecting(list.connectors[0])
    pending.resolve({ op_id: 'late', targets: [{ name: 'mail', state: 'initiated', connect_url: 'https://example.org' }] })
    await operation
    expect(open.mock.calls).toEqual([[null]])
    expect(link.sent.at(-1)).toMatchObject({ method: 'connection.respond', params: {
      op_id: 'late', profile: 'work', result: { targets: [{ name: 'mail', status: 'skipped' }] }
    } })
  })

  it('never turns a general disconnect into a bulk delete', async () => {
    const { list, link } = setup()
    link.answers['connectors.accounts.remove'] = () => ({ status: 'removed' })
    await list.refresh()
    await list.disconnect(list.connectors[0])
    expect(link.sent.filter(c => c.method.endsWith('remove'))).toEqual([])
  })

  it('renames and removes only the selected account, within its original profile', async () => {
    const { list, link, rows } = setup()
    link.answers['connectors.accounts.rename'] = ({ alias }) => Object.assign(rows[1], { alias })
    link.answers['connectors.accounts.remove'] = ({ connection_id }) => {
      rows.splice(1, 1)
      return { status: 'removed', connector: 'mail', connection_id }
    }
    await list.refresh()
    expect(await list.renameAccount(list.connectors[0], 'right', '  الفريق  ')).toBe(true)
    expect(list.noticeFor('mail')).toBe('Account renamed.')
    expect(list.noticeFor('github')).toBeNull()
    expect(list.connectors[0].accounts?.[1].alias).toBe('الفريق')
    expect(await list.disconnectAccount(list.connectors[0], 'right')).toBe(true)
    expect(list.connectors[0]).toMatchObject({ accountIds: ['left'], isConnected: true })
    expect(await list.disconnectAccount(list.connectors[0], 'unknown')).toBe(false)
    expect(link.sent.filter(c => /rename|remove/.test(c.method)).map(c => c.params)).toEqual([
      { profile: 'work', connection_id: 'right', alias: 'الفريق' },
      { profile: 'work', connection_id: 'right' }
    ])
  })

  it('reads the catalog only on demand, coalesces requests and ignores unknown fields', async () => {
    const { list, link } = setup()
    link.answers['connectors.tools'] = () => ({ connector: 'mail', stale: true, secret: 'PRIVATE',
      tools: [{ name: 'Import', slug: 'import', facet: 'newer', token: 'PRIVATE' }, { name: 'Archive', slug: 'archive', facet: 'destructive' }] })
    await list.refresh()
    const load = () => list.loadTools(list.connectors[0])
    const [a, b] = await Promise.all([load(), load()])
    expect(a).toEqual(b)
    expect(a.stale).toBe(true)
    expect(a.tools.map(t => t.facet)).toEqual(['unclassified', 'destructive'])
    expect(JSON.stringify(a)).not.toContain('PRIVATE')
    expect(link.sent.filter(c => c.method === 'connectors.tools')).toHaveLength(1)
    link.answers['connectors.tools'] = () => ({ connector: 'another', tools: [] })
    await expect(list.loadTools(list.connectors[0], true)).rejects.toThrow()
  })

  it('keeps the remaining account after a failed disconnect and hides provider diagnostics', async () => {
    const { list, link } = setup()
    link.answers['connectors.accounts.remove'] = () => { throw new Error('PRIVATE') }
    await list.refresh()
    expect(await list.disconnectAccount(list.connectors[0], 'left')).toBe(false)
    expect(list.connectors[0].accountIds).toHaveLength(2)
    expect(list.problem).not.toContain('PRIVATE')
    expect(list.problemFor('mail')).toBeTruthy()
    expect(list.problemFor('github')).toBeNull()
  })

  it('does not lose an account missing from a partial catalog, or expose revoked accounts as active', () => {
    const [item] = mergeConnectors(null, null, { accounts: [
      { connection_id: 'one', connector: 'mail', status: 'revoked', label: 'Inbox', secret: 'PRIVATE' },
      { connection_id: 'old', connector: 'mail', disabled: true },
      { connection_id: 'one', connector: 'mail', status: 'revoked' }
    ] })
    expect(item.accountIds).toEqual(['one'])
    expect(item.accounts?.[0]).toMatchObject({ active: false, status: 'revoked', label: 'Inbox' })
    expect(JSON.stringify(item)).not.toContain('PRIVATE')
  })

  it('does not reconnect a cancelled demo sign-in when the delay ends', async () => {
    vi.useFakeTimers()
    try {
      const { list } = setup()
      list.showDemo([{ name: 'Mail', slug: 'mail', accountIds: [], isConnected: false }])
      const pending = list.connect(list.connectors[0], () => {})
      await list.cancelConnecting(list.connectors[0])
      await vi.advanceTimersByTimeAsync(2500)
      await pending
      expect(list.connectors[0].isConnected).toBe(false)
    } finally { vi.useRealTimers() }
  })
})
