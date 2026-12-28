/** A chat started over in one browser is listed in another: both browsers' models against the real server app. */
import 'fake-indexeddb/auto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { startedOver } from '@/model/chat/freshChat'
import { readSessionList } from '@/model/chat/sessionCatalog'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { createApp } from '../../server/app'
import { StateStore } from '../../server/state'
import { FakeLink, fakeHTTP, fakeSharedStore, profile, TestThread } from '../model/fakes'

const endedAt = 1_700_000_000_000
const preview = 'Only for the first browser'
const signedInAs = (userId: string) => ({ accessToken: 'a', refreshToken: 'r', expiresAt: 4_000_000_000, provider: 'basic', userId })

let dir: string
let store: StateStore
let browsers: GatewayModel[]
let requests: Array<{ method: string; path: string; body: string }>

beforeEach(async () => {
  browsers = []
  requests = []
  dir = await mkdtemp(join(tmpdir(), 'usualbot-handoff-'))
  store = new StateStore(dir)
  await store.update((state) => {
    for (const id of ['home', 'work']) state.gateways.push({ id, name: id, address: `https://${id}.example.com`, tokens: signedInAs('me') })
  })
  const { app } = createApp(store)
  // The page's requests go to our server's routes; anything meant for a real host is refused.
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (typeof path !== 'string' || !path.startsWith('/api/')) throw new Error(`Unexpected request to ${path}`)
    requests.push({ method: init.method ?? 'GET', path, body: String(init.body ?? '') })
    const headers = new Headers(init.headers)
    headers.set('host', 'localhost')
    return app.request(path, { ...init, headers })
  })
})

afterEach(async () => {
  for (const model of browsers) model.stop()
  vi.unstubAllGlobals()
  await rm(dir, { recursive: true, force: true })
})

/** A browser with nothing kept: its own model, link and cache. */
async function openBrowser(id = 'home') {
  const link = new FakeLink()
  link.answers['profiles.list'] = () => ({ profiles: [profile('default'), profile('scout')] })
  link.answers['groups.list'] = () => ({ rooms: [] })
  link.answers['client.activity'] = () => ({})
  link.answers['session.close'] = () => ({})
  const model = new GatewayModel({
    summary: { id, name: id, address: `https://${id}.example.com`, signedIn: true },
    makeLink: () => link,
    http: fakeHTTP({}),
    cache: new OfflineCache(`${dir}-${browsers.length}`),
    sharedStore: fakeSharedStore(),
    makeThread: (context, contactId, cached) => new TestThread(context, contactId, cached)
  })
  browsers.push(model)
  await model.start()
  link.set('online', null)
  await vi.waitFor(() => expect(model.contact('scout')).not.toBeNull())
  expect(chatKeeps(model).earlier('scout')).toEqual([])
  return model
}

async function earlierIn(model: GatewayModel, contactId = 'scout') {
  const { sessions, problem } = await readSessionList(model, model.contact(contactId)!)
  expect(problem).toBeNull()
  return sessions.filter((entry) => !entry.current)
}

/** Starts Scout's chat over; the returned step opens the next chat, which confirms the old one is over. */
function retire(model: GatewayModel) {
  const thread = model.thread(model.contact('scout')!) as TestThread
  thread.attach('live-1')
  thread.storedSessionId = 'retired'
  startedOver(model, 'scout', thread, { id: 'retired', endedAt, startedAt: null, preview })
  return async () => {
    thread.storedSessionId = 'next'
    thread.update()
    await vi.waitFor(async () => expect((await store.read()).gateways[0].sessionIndex).toBeDefined())
  }
}

it('hands a retired chat to another browser once it’s confirmed, without its preview', async () => {
  const first = await openBrowser()
  const second = await openBrowser()
  const confirm = retire(first)
  await earlierIn(first)
  expect(await earlierIn(second)).toEqual([])

  await confirm()
  expect(await earlierIn(second)).toEqual([{ id: 'retired', endedAt, startedAt: null, preview: null, current: false, source: 'gateway' }])
  expect((await earlierIn(first))[0]).toMatchObject({ id: 'retired', preview })
  expect(requests.some(({ method }) => method === 'POST')).toBe(true)
  expect(JSON.stringify(requests)).not.toContain(preview)
})

it('keeps it from other Bots, other gateways and other accounts', async () => {
  await retire(await openBrowser())()
  const second = await openBrowser()
  expect(await earlierIn(second, 'default')).toEqual([])
  expect(await earlierIn(await openBrowser('work'))).toEqual([])

  const signIn = (userId: string) => store.update((state) => void (state.gateways[0].tokens = signedInAs(userId)))
  await signIn('someone-else')
  expect(await earlierIn(second)).toEqual([])
  // Withheld, not lost: the account it belongs to still has it.
  await signIn('me')
  expect((await earlierIn(second)).map(({ id }) => id)).toEqual(['retired'])
})
