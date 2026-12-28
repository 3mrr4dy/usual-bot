/** A Bot's sessions from the shared index, this browser and the chat it has now. */
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { startedOver } from '@/model/chat/freshChat'
import { listSessions, readSessionList, sessionListLimit } from '@/model/chat/sessionCatalog'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, settle, TestThread } from '../model/fakes'

interface Sent {
  method: string
  path: string
  body: { profile: string; sessions: Array<{ id: string }> } | null
}

const made: GatewayModel[] = []
let count = 0
let sent: Sent[] = []
/** Our server's `session-index`. */
let answer: (request: Sent) => Response

const index = (...sessions: object[]) => Response.json({ sessions })
const shared = (id: string, endedAt: number) => ({ id, endedAt, startedAt: 50 })
const kept = (id: string, endedAt: number) => ({ id, endedAt, startedAt: null, preview: `Last of ${id}` })
const ids = (list: Array<{ id: string }>) => list.map((entry) => entry.id)

beforeEach(() => {
  sent = []
  answer = () => index()
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const request: Sent = { method: init.method ?? 'GET', path, body: typeof init.body === 'string' ? JSON.parse(init.body) : null }
    sent.push(request)
    return answer(request)
  })
})

afterEach(() => {
  for (const model of made.splice(0)) model.stop()
  vi.unstubAllGlobals()
})

async function setUp() {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: [profile('default'), profile('scout')] })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  link.answers['session.close'] = () => ({})
  const http = fakeHTTP({})
  const id = `gw-catalog-${count++}`
  const model = new GatewayModel({
    summary: { id, name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(id),
    sharedStore: fakeSharedStore(),
    makeThread: (context, contactId, cached) => new TestThread(context, contactId, cached)
  })
  made.push(model)
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.rosterReads).toBeGreaterThan(0))
  const contact = model.contact('scout')!
  contact.chatId = 'now'
  sent = []
  http.calls.length = 0
  return { model, link, http, contact, path: `/api/gateways/${id}/session-index` }
}

it('reads the index when this browser knows no earlier chat, and asks the gateway for nothing', async () => {
  const { model, http, contact, path } = await setUp()
  answer = () => index(shared('a', 100), shared('b', 200), { id: 7, endedAt: 1 }, { id: 'undated' })
  expect(await readSessionList(model, contact)).toEqual({
    problem: null,
    sessions: [
      expect.objectContaining({ id: 'now', title: 'Bot Chat', current: true, source: 'local' }),
      { id: 'b', endedAt: 200, startedAt: 50, preview: null, current: false, source: 'gateway' },
      { id: 'a', endedAt: 100, startedAt: 50, preview: null, current: false, source: 'gateway' }
    ]
  })
  expect(sent).toEqual([{ method: 'GET', path: `${path}?profile=scout`, body: null }])
  expect(http.calls).toEqual([])
})

it('shares the earlier chats’ IDs and dates, without previews or the chat in use', async () => {
  const { model, contact, path } = await setUp()
  chatKeeps(model).setEarlier('scout', [kept('now', 400), kept('here', 300)])
  answer = () => index(shared('here', 300), shared('there', 200))
  const list = await listSessions(model, contact)
  expect(sent).toEqual([{ method: 'POST', path, body: { profile: 'scout', sessions: [{ id: 'here', endedAt: 300, startedAt: null }] } }])
  expect(list.find((entry) => entry.id === 'here')).toEqual({ id: 'here', endedAt: 300, startedAt: 50, preview: 'Last of here', current: false, source: 'gateway' })
})

it('shares the newest 100', async () => {
  const { model, contact } = await setUp()
  chatKeeps(model).setEarlier('scout', Array.from({ length: 120 }, (_, at) => kept(`s${at}`, at + 1)))
  await listSessions(model, contact)
  expect(sent[0].body?.sessions).toHaveLength(100)
  expect(sent[0].body?.sessions[0].id).toBe('s119')
})

it('leaves out an entry the server would refuse the whole save for', async () => {
  const { model, contact } = await setUp()
  chatKeeps(model).setEarlier('scout', [kept('bad id', 300), { ...kept('undated', 1), endedAt: null as never }, { ...kept('here', 200), startedAt: undefined as never }])
  await listSessions(model, contact)
  expect(sent[0].body?.sessions).toEqual([{ id: 'here', endedAt: 200, startedAt: null }])
})

it('keeps the chat in use as the current one even when the index lists it', async () => {
  const { model, contact } = await setUp()
  model.thread(contact).storedSessionId = 'open'
  answer = () => index(shared('open', 900), shared('now', 800))
  expect((await listSessions(model, contact)).map(({ id, current }) => [id, current])).toEqual([['open', true], ['now', false]])
})

it('lists up to the limit, the current chat included', async () => {
  const { model, contact } = await setUp()
  answer = () => index(...Array.from({ length: 500 }, (_, at) => shared(`s${at}`, at + 1)))
  const list = await listSessions(model, contact)
  expect(list).toHaveLength(sessionListLimit)
  expect(list[0].id).toBe('now')
})

it.each([
  ['offline', () => { throw new TypeError('fetch failed') }],
  ['unsupported', () => new Response('404 Not Found', { status: 404 })],
  ['unsupported', () => Response.json({ error: 'not_found', message: 'No such API.' }, { status: 404 })],
  ['unavailable', () => Response.json({ error: 'unknown_gateway', message: 'Gone' }, { status: 404 })],
  ['unavailable', () => Response.json({ error: 'failed', message: 'Busy' }, { status: 503 })],
  ['unavailable', () => Response.json({})]
])('lists what this browser knows, and says %s', async (problem, failing) => {
  const { model, contact } = await setUp()
  chatKeeps(model).setEarlier('scout', [kept('here', 300)])
  answer = failing
  const list = await readSessionList(model, contact)
  expect(list.problem).toBe(problem)
  expect(list.sessions.map(({ id, source }) => [id, source])).toEqual([['now', 'local'], ['here', 'local']])
})

it('still reads the index when a save is refused', async () => {
  const { model, contact } = await setUp()
  chatKeeps(model).setEarlier('scout', [kept('here', 300)])
  answer = ({ method }) => (method === 'POST' ? Response.json({ error: 'invalid' }, { status: 400 }) : index(shared('there', 200)))
  expect(ids(await listSessions(model, contact))).toEqual(['now', 'here', 'there'])
})

it('shares a retired chat once the Bot’s next one opens, not before', async () => {
  const { model, contact } = await setUp()
  const thread = model.thread(contact) as TestThread
  thread.attach('live-1')
  thread.storedSessionId = 'now'
  startedOver(model, 'scout', thread, kept('now', 300))
  await listSessions(model, contact)
  expect(sent.map((request) => request.method)).toEqual(['GET'])
  sent = []
  thread.storedSessionId = 'next'
  thread.update()
  await settle()
  expect(sent.map(({ method, body }) => [method, body?.profile, ids(body?.sessions ?? [])])).toEqual([['POST', 'scout', ['now']]])
})

it('doesn’t share a chat Hermes opened again', async () => {
  const { model, contact } = await setUp()
  const thread = model.thread(contact) as TestThread
  thread.attach('live-1')
  thread.storedSessionId = 'now'
  startedOver(model, 'scout', thread, kept('now', 300))
  thread.storedSessionId = 'now'
  thread.update()
  await settle()
  expect(sent).toEqual([])
})

it('asks nothing for a room or in the demo', async () => {
  const { model } = await setUp()
  expect(await listSessions(model, makeContact({ id: 'room:1', name: 'Room', kind: 'room' }))).toEqual([])
  const demo = new GatewayModel({ summary: { id: 'demo-catalog', name: 'Demo', address: 'https://hermes.example.com', signedIn: true }, isDemo: true })
  made.push(demo)
  chatKeeps(demo).setEarlier('atlas', [kept('demo-old', 1000)])
  expect(ids(await listSessions(demo, makeContact({ id: 'atlas', name: 'Atlas' })))).toEqual(['demo-current-atlas', 'demo-old'])
  expect(sent).toEqual([])
})
