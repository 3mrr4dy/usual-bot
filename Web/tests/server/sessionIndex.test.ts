/** The earlier Bot Chats the server keeps per profile: what it accepts, keeps, and deletes. */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../server/app'
import { StateStore, type Tokens } from '../../server/state'
import type { IndexedSession, SessionIndexResponse } from '../../shared/sessionIndex'

const path = '/api/gateways/gw/session-index'
const tokens = (userId = 'me', expiresAt = 4_000_000_000): Tokens => ({ accessToken: 'secret-a', refreshToken: 'secret-r', expiresAt, provider: 'basic', userId })
const chat = (n: number, startedAt: number | null = null): IndexedSession => ({ id: `chat_${n}`, endedAt: 1_700_000_000_000 + n, startedAt })

let dir: string
let store: StateStore
let app: ReturnType<typeof createApp>['app']

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'usualbot-index-'))
  store = new StateStore(dir)
  await store.update((state) => {
    state.gateways.push({ id: 'gw', name: 'Home', address: 'http://100.101.102.103:9119', tokens: tokens() })
  })
  app = createApp(store).app
  vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }))
})

afterEach(async () => {
  vi.unstubAllGlobals()
  await rm(dir, { recursive: true, force: true })
})

const request = (url: string, init: RequestInit = {}) => app.request(url, { ...init, headers: { host: 'localhost', ...init.headers } })
const post = (body: unknown, headers: Record<string, string> = {}) =>
  request(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...headers } })
const list = async (profile = 'ada') => ((await (await request(`${path}?profile=${profile}`)).json()) as SessionIndexResponse).sessions
const signInAs = (userId: string) =>
  store.update((state) => {
    state.gateways[0].tokens = tokens(userId)
  })

describe('keeping earlier chats', () => {
  it('merges by ID, newest first, per profile, and survives a restart', async () => {
    await post({ profile: 'ada', sessions: [chat(1, 5), chat(2)] })
    const answer = await post({ profile: 'ada', sessions: [chat(3), chat(1)] })
    const expected = [chat(3), chat(2), chat(1, 5)]
    expect(await answer.json()).toEqual({ sessions: expected })
    expect(await list('bob')).toEqual([])
    app = createApp(new StateStore(dir)).app
    expect(await list()).toEqual(expected)
  })

  it('keeps both of two posts sent at once', async () => {
    await Promise.all([post({ profile: 'ada', sessions: [chat(1)] }), post({ profile: 'ada', sessions: [chat(2)] })])
    expect(await list()).toEqual([chat(2), chat(1)])
  })

  it('keeps the newest 500', async () => {
    for (let page = 0; page < 6; page++) {
      await post({ profile: 'ada', sessions: Array.from({ length: 100 }, (_, n) => chat(page * 100 + n)) })
    }
    const kept = await list()
    expect(kept).toHaveLength(500)
    expect([kept[0], kept[499]]).toEqual([chat(599), chat(100)])
  })

  it('makes room for a new profile by dropping the stalest', async () => {
    for (let n = 0; n <= 50; n++) await post({ profile: `bot${n}`, sessions: [chat(n)] })
    expect(await list('bot0')).toEqual([])
    expect(await list('bot1')).toEqual([chat(1)])
    expect(await list('bot50')).toEqual([chat(50)])
  })

  it('never keeps a title or preview, nor lists the index with the gateway or its settings', async () => {
    await post({ profile: 'ada', sessions: [{ ...chat(1), title: 'private', preview: 'private' }] })
    expect(await list()).toEqual([chat(1)])
    expect(await readFile(store.path, 'utf8')).not.toContain('private')
    for (const url of ['/api/app', '/api/gateways/gw/shared']) expect(await (await request(url)).text()).not.toContain('chat_1')
  })
})

describe('what it refuses', () => {
  it.each([
    ['no body', null],
    ['no sessions', { profile: 'ada' }],
    ['a bad profile', { profile: '__proto__', sessions: [chat(1)] }],
    ['a bad ID', { profile: 'ada', sessions: [chat(1), { ...chat(2), id: '../x' }] }],
    ['a time that isn’t a number', { profile: 'ada', sessions: [{ ...chat(1), endedAt: '1' }] }],
    ['a time far ahead', { profile: 'ada', sessions: [{ ...chat(1), endedAt: Date.now() * 2 }] }],
    ['a missing start', { profile: 'ada', sessions: [{ id: 'x', endedAt: 1 }] }],
    ['over 100 chats', { profile: 'ada', sessions: Array.from({ length: 101 }, (_, n) => chat(n)) }]
  ])('%s', async (_, body) => {
    expect((await post(body)).status).toBe(400)
    expect(await list()).toEqual([])
  })

  it('a body too large, a missing profile, another website, and a gateway that’s gone or signed out', async () => {
    const body = { profile: 'ada', sessions: [chat(1)] }
    expect((await post({ ...body, extra: 'x'.repeat(70_000) })).status).toBe(413)
    expect((await request(path)).status).toBe(400)
    expect((await post(body, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await post(body, { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await request('/api/gateways/other/session-index?profile=ada')).status).toBe(404)
    await request('/api/gateways/gw/sign-out', { method: 'POST' })
    expect((await post(body)).status).toBe(401)
    expect((await request(`${path}?profile=ada`)).status).toBe(401)
  })
})

describe('deleting it', () => {
  beforeEach(async () => {
    await post({ profile: 'ada', sessions: [chat(1)] })
  })

  it.each([
    ['signing out', '/api/gateways/gw/sign-out', 'POST'],
    ['removing the gateway', '/api/gateways/gw', 'DELETE']
  ])('%s takes it off the disk', async (_, url, method) => {
    expect((await request(url, { method })).status).toBe(204)
    expect(await readFile(store.path, 'utf8')).not.toContain('chat_1')
  })

  it('a sign-in that ran out keeps it for the same account', async () => {
    await store.update((state) => {
      state.gateways[0].tokens = tokens('me', 1)
    })
    expect((await request('/api/gateways/gw/account')).status).toBe(401)
    expect((await request(`${path}?profile=ada`)).status).toBe(401)
    await signInAs('me')
    expect(await list()).toEqual([chat(1)])
  })

  it('another account never sees it, and replaces it', async () => {
    await signInAs('someone-else')
    expect(await list()).toEqual([])
    await post({ profile: 'ada', sessions: [chat(2)] })
    expect(await list()).toEqual([chat(2)])
    expect(await readFile(store.path, 'utf8')).not.toContain('chat_1')
  })
})
