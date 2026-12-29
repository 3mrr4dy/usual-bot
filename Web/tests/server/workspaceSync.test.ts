import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createApp } from '../../server/app'
import { StateStore } from '../../server/state'

let dir: string
let store: StateStore
let app: ReturnType<typeof createApp>['app']
const gateway = '/api/gateways/work'
const account = { provider: 'basic', userId: 'alice' }
const request = (changes: unknown[], initial = false, who = account) => app.request(gateway + '/session-labels', {
  method: 'POST', headers: { host: 'localhost', 'content-type': 'application/json' },
  body: JSON.stringify({ ...who, changes, initial })
})

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'usual-labels-'))
  store = new StateStore(dir)
  await store.update(state => state.gateways.push({ id: 'work', name: 'Work', address: 'https://example.org',
    tokens: { ...account, accessToken: 'example', refreshToken: 'example', expiresAt: 4000000000 } }))
  app = createApp(store).app
})
afterEach(async () => { await rm(dir, { recursive: true, force: true }) })

it('combines distinct changes from two browsers and protects a newer choice from an old import', async () => {
  await request([{ id: 'one', title: 'الاحتياطية', draft: 'private', preview: 'private', createdHere: true }])
  await Promise.all([request([{ id: 'one', pinned: true }]), request([{ id: 'one', archived: false }])])
  const answer = await request([{ id: 'one', title: 'old', archived: true }, { id: '@work:one', pinned: false }], true)
  expect(answer.status).toBe(200)
  expect((await answer.json()).labels).toEqual(expect.arrayContaining([
    { id: 'one', title: 'الاحتياطية', pinned: true, archived: false }, { id: '@work:one', pinned: false }
  ]))
  app = createApp(new StateStore(dir)).app
  expect((await (await request([])).json()).labels).toHaveLength(2)
  expect(JSON.stringify(await store.read())).not.toContain('private')
})

it('rejects stale browser writes after an account change and removes labels on sign-out', async () => {
  await request([{ id: 'one', title: 'mine' }])
  await store.update(state => { state.gateways[0].tokens!.userId = 'bob' })
  expect((await request([{ id: 'one', pinned: true }])).status).toBe(409)
  expect((await (await request([], false, { ...account, userId: 'bob' })).json()).labels).toEqual([])
  await app.request(gateway + '/sign-out', { method: 'POST', headers: { host: 'localhost' } })
  expect((await request([])).status).toBe(401)
  expect((await store.read()).gateways[0].sessionLabels).toBeUndefined()
})

it('rejects malformed changes atomically', async () => {
  for (const bad of [{ id: '../other' }, { id: 'x', pinned: 'yes' }, { id: 'x', title: 'x'.repeat(600) }]) {
    expect((await request([{ id: 'one', pinned: true }, bad])).status).toBe(400)
  }
  expect((await (await request([])).json()).labels).toEqual([])
})
