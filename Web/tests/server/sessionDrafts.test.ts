import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { createApp } from '../../server/app'
import { StateStore } from '../../server/state'
import type { DraftSyncResponse } from '../../shared/sessionDrafts'

let dir: string
let store: StateStore
let app: ReturnType<typeof createApp>['app']
const path = '/api/gateways/work/session-drafts'
const account = { provider: 'basic', userId: 'alice' }
const call = (body: object, method = 'POST', headers = {}) => app.request(path, { method, headers: { host: 'localhost', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
const change = (text: string, base = 0, session = 'one', profile = 'default') => ({ profile, session, text, base })
const sync = async (epoch: string | null, changes: object[] = [], since = 0) => (await call({ ...account, epoch, since, changes })).json() as Promise<DraftSyncResponse>

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'usual-drafts-'))
  store = new StateStore(dir)
  await store.update((state) => state.gateways.push({ id: 'work', name: 'Work', address: 'https://example.org', tokens: { ...account, accessToken: 'example', refreshToken: 'example', expiresAt: 4000000000 } }))
  app = createApp(store).app
})
afterEach(() => rm(dir, { recursive: true, force: true }))

it('takes a write only over the revision it was made from, and keeps nothing but text', async () => {
  const { epoch, drafts } = await sync(null, [{ ...change('مسودة'), quotes: ['private'], outbox: ['private'] }])
  expect(drafts).toMatchObject([{ session: 'one', text: 'مسودة', revision: 1 }])
  const [a, b] = await Promise.all([sync(epoch, [change('from A', 1)]), sync(epoch, [change('from B', 1)])])
  expect([a.drafts[0].text, b.drafts[0].text]).toEqual(['from A', 'from A'])
  // The same ID on another profile is another session, and a text already read isn't sent again.
  const next = await sync(epoch, [change('other', 0, 'one', 'atlas')], 2)
  expect(next.drafts.map((item) => [item.profile, item.text])).toEqual([['default', undefined], ['atlas', 'other']])
  app = createApp(new StateStore(dir)).app
  expect((await sync(epoch)).drafts).toHaveLength(2)
  expect(JSON.stringify(await store.read())).not.toContain('private')
})

it('refuses another account, another site, a signed-out gateway and malformed or oversized drafts', async () => {
  const { epoch } = await sync(null, [change('mine')])
  const good = { ...account, epoch, since: 0, changes: [] }
  expect((await call({ ...good, userId: 'bob' })).status).toBe(409)
  expect((await call({ userId: 'bob', provider: 'basic' }, 'DELETE')).status).toBe(409)
  expect((await call(good, 'POST', { origin: 'https://evil.example' })).status).toBe(403)
  for (const bad of [change('x', 0, '../other'), change('x', -1), change('ع'.repeat(20_000), 0), { ...change('x'), text: 4 }]) {
    expect((await call({ ...good, changes: [change('ok', 0, 'two'), bad] })).status).toBe(400)
  }
  expect((await sync(epoch)).drafts).toHaveLength(1)
  await app.request('/api/gateways/work/sign-out', { method: 'POST', headers: { host: 'localhost' } })
  expect((await call(good)).status).toBe(401)
  expect((await store.read()).gateways[0].sessionDrafts).toBeUndefined()
})

it('never hands one account’s drafts to the next', async () => {
  await sync(null, [change('mine')])
  await store.update((state) => { state.gateways[0].tokens!.userId = 'bob' })
  expect((await store.read()).gateways[0].sessionDrafts).toBeUndefined()
})

it('deletes for every browser: one that joined before can’t write again', async () => {
  const { epoch } = await sync(null, [change('mine')])
  expect((await call(account, 'DELETE')).status).toBe(204)
  const late = await call({ ...account, epoch, since: 0, changes: [change('back', 1)] })
  expect([late.status, (await late.json()).error]).toEqual([409, 'drafts_deleted'])
  const fresh = await sync(null)
  expect(fresh.drafts).toEqual([])
  expect(fresh.epoch).not.toBe(epoch)
})

it('drops old drafts with any save, and keeps what it had when the limit is passed', async () => {
  const { epoch } = await sync(null, [change('old'), change('new', 0, 'two')])
  await store.update((state) => { state.gateways[0].sessionDrafts!.drafts[0].updatedAt -= 31 * 86_400_000 })
  expect((await store.read()).gateways[0].sessionDrafts!.drafts.map((item) => item.text)).toEqual(['new'])
  const big = 'x'.repeat(32 * 1024)
  let status = 200
  for (let batch = 0; batch < 5 && status === 200; batch++) {
    status = (await call({ ...account, epoch, since: 0, changes: Array.from({ length: 8 }, (_, index) => change(big, 0, `s${batch}-${index}`)) })).status
  }
  expect(status).toBe(409)
  expect((await sync(epoch)).drafts).toHaveLength(25)
})
