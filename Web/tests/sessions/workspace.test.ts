import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { contactPath, parseRoute } from '@/features/shell/routes'
import { regularSessions, sessionContact, workspaceOf } from '@/model/chat/workspace'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { FakeLink, fakeHTTP, fakeSharedStore } from '../model/fakes'

const models: GatewayModel[] = []
afterEach(() => {
  for (const model of models.splice(0)) model.stop()
})

function setup() {
  const link = new FakeLink()
  const http = fakeHTTP({})
  const model = new GatewayModel({
    summary: { id: 'g', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link, http, sharedStore: fakeSharedStore()
  })
  models.push(model)
  link.set('online', null)
  link.answers['session.close'] = () => ({})
  return { link, model, space: workspaceOf(model), http }
}

it('filters hidden, automated and empty records, deduplicates a compression tip and retains interactive sessions', () => {
  const rows = regularSessions({ sessions: [
    { source: 'gui', id: 'empty', message_count: 0 },
    { source: 'local', id: 'local', preview: 'مواعيد الأسبوع', started_at: 42 },
    { source: 'oneshot', id: 'job' }, { source: 'subagent', id: 'task' },
    { source: 'tui', id: 'hidden', hidden: true }, { source: 'gui', id: 'bot', title: 'Bot Chat' },
    { source: 'web', id: 'archived', archived: true }, { source: 'desktop', id: 'bad/id' },
    { source: 'cli', id: 'old', resolved_id: 'new' }, { source: 'tui', id: 'new' }
  ] })
  expect(rows.map(row => row.id)).toEqual(['local', 'new'])
  expect(rows[0]).toMatchObject({ title: 'مواعيد الأسبوع', updatedAt: 42_000 })
  expect(() => regularSessions({})).toThrow()
})

it('only resumes listed sessions and cannot fall back to the Bot Chat after a disconnect', async () => {
  const { link, space, model, http } = setup()
  link.answers['session.list'] = () => ({ sessions: [{ source: 'tui', id: 'alpha' }] })
  link.answers['session.resume'] = () => ({ session_id: 'live', stored_session_id: 'alpha' })
  await space.refresh()
  space.attach('unknown')
  expect(model.sessionContacts.size).toBe(0)
  space.attach('alpha')
  const thread = model.thread(sessionContact('alpha'))
  await vi.waitFor(() => expect(thread.canSend).toBe(true))
  thread.detach()
  thread.open()
  await vi.waitFor(() => expect(thread.canSend).toBe(true))
  expect(link.sent.filter(call => call.method === 'session.list')).toEqual([
    { method: 'session.list', params: { profile: 'default', scope: 'stored', picker: true, include_hidden: false, limit: 100 } },
    { method: 'session.list', params: { profile: 'default', scope: 'live', picker: true, include_hidden: false, limit: 200 } }
  ])
  expect(link.sent.filter(call => call.method === 'session.resume').map(call => call.params)).toEqual(
    Array(2).fill({ session_id: 'alpha', profile: 'default' })
  )
  expect(model.contacts).toHaveLength(0)
  expect(http.calls).toHaveLength(0)
  link.answers['session.list'] = () => ({ sessions: [] })
  await space.refresh()
  expect(space.rows).toHaveLength(0)
  expect(space.last).toBeNull()
})

it('creates one visible session, keeps an unpublished draft, and isolates the history URL', async () => {
  const { link, space, model } = setup()
  link.answers['session.create'] = () => ({ session_id: 'live', stored_session_id: 'fresh' })
  link.answers['session.list'] = () => ({ sessions: [] })
  expect(await Promise.all([space.create(), space.create()])).toEqual(['fresh', null])
  expect(link.sent[0]).toEqual({ method: 'session.create', params: { profile: 'default', source: 'tui', hidden: false, follow_profile_config: true } })
  space.change('fresh', { title: 'مشروع', pinned: true })
  await space.refresh()
  expect(space.rows[0]).toMatchObject({ id: 'fresh', title: 'مشروع', pinned: true })
  expect(model.thread(sessionContact('fresh')).sessionId).toBe('live')
  expect(parseRoute(contactPath('g', sessionContact('fresh')))).toEqual({ kind: 'workspace', gatewayId: 'g', session: 'fresh' })
  expect(parseRoute('/g/g/c/session%3Afresh/profile').kind).toBe('unknown')
})

it('loads stored pages and sessions open in another client without duplicates or a hidden bot', async () => {
  const { link, space } = setup()
  link.answers['session.list'] = ({ scope, cursor, limit, include_hidden }) => {
    if (Number(limit) > 200 || include_hidden) throw new Error('invalid_params')
    if (scope === 'live') return { sessions: [
      { id: 'open', source: 'local', running: true }, { id: 'other', source: 'tui' },
      { id: 'default', source: 'local', title: 'Bot Chat' }
    ] }
    return cursor === 'p2' ? { sessions: [{ id: 'older', source: 'cli' }] }
      : { sessions: [{ id: 'open', source: 'local' }], next_cursor: 'p2' }
  }
  await space.refresh()
  expect(space.error).toBeNull()
  expect(space.rows.map(row => row.id)).toEqual(['open', 'older', 'other'])
  expect(space.rows[0].running).toBe(true)
  expect(link.sent).toHaveLength(3)
})

it('leaves an offline workspace retryable without creating a local chat', async () => {
  const { link, space } = setup()
  link.set('offline', null)
  expect(await space.create()).toBeNull()
  expect(space.error).toContain('Reconnect')
  expect(space.rows).toEqual([])
  expect(link.sent).toHaveLength(0)
})
