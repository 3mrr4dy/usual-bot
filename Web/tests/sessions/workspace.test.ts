import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { contactPath, parseRoute } from '@/features/shell/routes'
import { regularSessions, sessionContact, workspaceOf } from '@/model/chat/workspace'
import { readSessionTools, toolSummary } from '@/model/chat/sessionTools'
import { makeContact } from '@/model/contact'
import { followProfileChanges } from '@/model/gateway/roster'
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
  // Never `/chats/`: that would give the Session a Bot Chat's context.
  expect(new Set(http.calls)).toEqual(new Set(['PUT /api/plugins/usual-bot/sessions/alpha']))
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

it('continues the right list after the fifth page, retaining older tabs across refresh and failed reads', async () => {
  const { link, space } = setup()
  let fail = false
  link.answers['session.list'] = ({ scope, cursor }) => {
    if (scope === 'live') return { sessions: [{ id: 'live', source: 'local' }] }
    const n = Number(cursor ?? 1)
    if (fail && n === 6) throw new Error('unavailable')
    return { sessions: [{ id: 's' + n, source: 'gui' }], next_cursor: n < 7 ? String(n + 1) : null }
  }
  await space.refresh()
  expect(space.hasMore).toBe(true)
  expect(space.rows).toHaveLength(6)
  fail = true
  await space.loadMore(null)
  expect(space.rows).toHaveLength(6)
  expect(space.hasMore).toBe(true)
  fail = false
  await space.loadMore(null)
  expect(space.hasMore).toBe(false)
  expect(space.rows).toHaveLength(8)
  expect(link.sent.filter(c => c.params.scope === 'live')).toHaveLength(1)
  expect(link.sent.filter(c => c.params.cursor === '2')).toHaveLength(1)
  await space.refresh()
  expect(space.rows.map(r => r.id)).toContain('s7')
  expect(space.hasMore).toBe(false)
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

it('keeps a visible session, draft and live handle across roster updates and reconnects only to it', async () => {
  const { link, model, space } = setup()
  link.answers['session.list'] = () => ({ sessions: [{ source: 'tui', id: 'stable' }] })
  link.answers['session.resume'] = () => ({ session_id: 'handle', stored_session_id: 'stable' })
  await space.refresh()
  space.attach('stable')
  const key = sessionContact('stable')
  model.setVisibleContact(key)
  const thread = model.thread(key)
  await vi.waitFor(() => expect(thread.canSend).toBe(true))
  model.drafts.setText(key, 'مسودة التجديدات')
  link.answers['session.list'] = () => ({ sessions: [] })
  for (let i = 0; i < 3; i++) {
    followProfileChanges(model, [])
    await space.refresh()
    expect(space.rows[0]).toMatchObject({ id: 'stable', draft: true })
    expect(model.existingThread(key)).toBe(thread)
    expect(model.visibleContactId).toBe(key)
    expect(model.drafts.text(key)).toBe('مسودة التجديدات')
    expect(thread.sessionId).toBe('handle')
  }
  thread.detach()
  model.attachVisibleChat()
  await vi.waitFor(() => expect(thread.canSend).toBe(true))
  expect(link.sent.filter(call => call.method === 'session.resume').map(call => call.params))
    .toEqual(Array(2).fill({ session_id: 'stable', profile: 'default' }))
})

it('isolates matching stored IDs, tools, drafts and new sessions by profile even if a list request fails', async () => {
  const { link, model, space } = setup()
  model.contacts = [makeContact({ id: 'renewals', name: 'التجديدات' })]
  link.answers['session.list'] = () => ({ sessions: [{ id: 'shared', source: 'tui' }] })
  link.answers['session.resume'] = ({ profile }) => ({ session_id: 'live-' + String(profile), stored_session_id: 'shared' })
  await space.refresh()
  expect(space.rows.map(row => row.id)).toEqual(['shared', '@renewals:shared'])
  const key = sessionContact('@renewals:shared')
  space.attach('@renewals:shared')
  await vi.waitFor(() => expect(model.thread(key).canSend).toBe(true))
  expect(link.sent).toContainEqual({ method: 'session.resume', params: { session_id: 'shared', profile: 'renewals' } })
  model.drafts.setText(key, 'دومين')
  expect(model.drafts.text(sessionContact('shared'))).toBe('')
  link.answers['session.info'] = () => ({ enabled_toolsets: ['catalog'], tools: { other: ['tool_search'] } })
  expect(await readSessionTools(model, key)).toMatchObject({ groups: ['catalog'], loaded: ['tool_search'] })
  expect(link.sent.at(-1)).toEqual({ method: 'session.info', params: { session_id: 'live-renewals', profile: 'renewals' } })
  link.answers['session.list'] = ({ profile }) => {
    if (profile === 'renewals') throw new Error('offline')
    return { sessions: [] }
  }
  await space.refresh()
  expect(space.rows.map(row => row.id)).toEqual(['@renewals:shared'])
  expect(space.error).toContain('التجديدات')
  space.chooseProfile('renewals')
  link.answers['session.create'] = () => ({ session_id: 'active', stored_session_id: 'second' })
  expect(await space.create()).toBe('@renewals:second')
  expect(link.sent).toContainEqual({ method: 'session.create', params: { profile: 'renewals', source: 'tui', hidden: false, follow_profile_config: true } })
})

it('does not expose raw launch parameters or describe disabled tools as available', () => {
  const result = toolSummary({ info: {
    enabled_toolsets: ['catalog', 'files', 'catalog'], launch_request: { secret: 'private' },
    tool_availability: { unavailable_toolsets: ['files'], disabled_tools: ['store'] },
    tools: { other: ['store', 'search'] }
  } })
  expect(result).toMatchObject({ groups: ['catalog'], loaded: ['search'], unavailable: ['files'] })
  expect(JSON.stringify(result)).not.toContain('private')
  expect(() => toolSummary({})).toThrow()
})

it('does not reload session history for unrelated bot activity', () => {
  const { model, space } = setup()
  model.contacts = [makeContact({ id: 'default', name: 'Main', chatId: 'bot' })]
  expect(space.concerns({ changes: [{ profile: 'default', session_ids: ['bot'] }] })).toBe(false)
  expect(space.concerns({ changes: [{ profile: 'unknown', session_ids: ['chat'] }] })).toBe(false)
  expect(space.concerns({ changes: [{ profile: 'default', deleted_ids: ['chat'] }] })).toBe(true)
  expect(space.concerns({ full_refresh: true })).toBe(true)
})

it('opens a selected row before other profiles reply and rejects stale reads after reconnect', async () => {
  const { link, space, model } = setup()
  model.contacts = [makeContact({ id: 'work', name: 'Work' })]
  let finish!: (data: unknown) => void
  const slow = new Promise<unknown>(resolve => { finish = resolve })
  link.answers['session.list'] = ({ profile }) => profile === 'work'
    ? { sessions: [{ id: '123', title: 'First', source: 'tui' }] } : slow
  const pending = space.refresh('@work:123')
  await vi.waitFor(() => expect(space.rows.map(row => row.id)).toEqual(['@work:123']))
  expect(space.loading).toBe(true)
  expect(link.sent[0].params.profile).toBe('work')
  model.connection++
  link.answers['session.list'] = () => ({ sessions: [{ id: 'new', source: 'web' }] })
  await space.refresh()
  finish({ sessions: [{ id: 'stale', source: 'web' }] })
  await pending
  expect(space.loadedOn).toBe(model.connection)
  expect(space.rows.map(row => row.id)).toEqual(['new', '@work:new'])
})

it('keeps the stored title when the live picker has no preview and reports partial failures separately', async () => {
  const { link, space } = setup()
  link.answers['session.list'] = ({ scope }) => ({ sessions: [{ id: 'id', source: 'tui', title: scope === 'stored' ? 'روابط' : undefined }] })
  await space.refresh()
  expect(space.rows[0].title).toBe('روابط')
  link.answers['session.create'] = () => { throw new Error('create failed') }
  await space.create()
  link.answers['session.list'] = ({ scope }) => {
    if (scope === 'live') throw new Error('live failed')
    return { sessions: [{ id: 'second', source: 'desktop' }] }
  }
  await space.refresh()
  expect(space.rows.map(row => row.id)).toEqual(['second', 'id'])
  expect(space.listError).toContain('live failed')
  expect(space.createError).toContain('create failed')
})

it('filters a renamed Bot Chat from both lists by its profile and stored id', async () => {
  const { link, space, model } = setup()
  model.contacts = [makeContact({ id: 'default', name: 'Main', chatId: 'private' }), makeContact({ id: 'work', name: 'Work' })]
  link.answers['session.list'] = () => ({ sessions: [{ id: 'private', source: 'web', title: 'Something else' }] })
  await space.refresh()
  expect(space.rows.map(row => row.id)).toEqual(['@work:private'])
})

it('starts a session on a named profile without changing the one picked, and refuses an unknown one', async () => {
  const { link, space, model } = setup()
  model.contacts = [makeContact({ id: 'b', name: 'Work', chatId: 'bot', details: { profile: 'work' } })]
  link.answers['session.create'] = () => ({ session_id: 'live', stored_session_id: 'branch' })
  expect(await space.create('gone')).toBeNull()
  expect(space.createError).toContain('no longer')
  expect(link.sent.filter((call) => call.method === 'session.create')).toHaveLength(0)
  expect(await space.create('work')).toBe('@work:branch')
  expect(link.sent.find((call) => call.method === 'session.create')?.params).toMatchObject({ profile: 'work' })
  expect(space.newProfile).toBe('default')
})

it('keeps sessions when a whole list comes back empty once, and lets them go when it does twice', async () => {
  const { link, space } = setup()
  link.answers['session.list'] = () => ({ sessions: [{ source: 'tui', id: 'a' }, { source: 'tui', id: 'b' }] })
  await space.refresh()
  link.answers['session.list'] = () => ({ sessions: [] })
  await space.refresh()
  expect(space.rows.map((row) => row.id)).toEqual(['a', 'b'])
  expect(space.listError).toContain('listed no sessions')
  await space.refresh()
  expect(space.rows).toHaveLength(0)
  expect(space.listError).toBeNull()
})
