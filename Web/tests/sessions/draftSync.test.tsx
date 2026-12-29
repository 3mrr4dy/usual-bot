// @vitest-environment jsdom
/**
 * Two browsers and the real server route between them. Browser storage is per gateway ID, so each
 * browser here knows the one gateway by an ID of its own and shares nothing but the server.
 */
import 'fake-indexeddb/auto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { SessionDraftConflict } from '@/features/sessionWorkspace/SessionDraftConflict'
import { draftSyncOf } from '@/model/chat/draftSync'
import { sessionContact, workspaceOf } from '@/model/chat/workspace'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import type { OfflineCache } from '@/model/offline/OfflineCache'
import type { DraftSyncRequest } from '@shared/sessionDrafts'
import { createApp } from '../../server/app'
import { StateStore } from '../../server/state'
import { FakeLink, fakeSharedStore } from '../model/fakes'

const models: GatewayModel[] = []
let dir: string
let store: StateStore
let calls: DraftSyncRequest[]
let offline: boolean

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'usual-two-browsers-'))
  store = new StateStore(dir)
  await store.update((state) => state.gateways.push({ id: 'work', name: 'Work', address: 'https://example.org', tokens: { userId: 'alice', provider: 'basic', accessToken: 'example', refreshToken: 'example', expiresAt: 4000000000 } }))
  const { app } = createApp(store)
  calls = []
  offline = false
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (offline) throw new TypeError('offline')
    calls.push(JSON.parse(String(init.body)))
    return app.request(url.replace(/gateways\/[^/]+/, 'gateways/work'), { method: init.method, body: init.body, headers: { host: 'localhost', 'content-type': 'application/json' } })
  })
})
afterEach(async () => {
  for (const model of models.splice(0)) model.stop()
  vi.unstubAllGlobals()
  localStorage.clear()
  await rm(dir, { recursive: true, force: true })
})

/** A page open in browser `name`; opening it again is a reload. */
async function browser(name: string) {
  const link = new FakeLink()
  link.set('online', null)
  const model = new GatewayModel({
    summary: { id: name, name: 'Work', address: 'https://example.org', signedIn: true, provider: 'basic', userId: 'alice' },
    makeLink: () => link,
    sharedStore: fakeSharedStore()
  })
  models.push(model)
  link.answers['session.list'] = () => ({ sessions: [{ id: 'chat', source: 'local', preview: 'One' }, { id: 'branch', source: 'tui', preview: 'Two' }] })
  await workspaceOf(model).refresh()
  const sync = draftSyncOf(model)
  const settled = () => vi.waitFor(() => expect(sync.busy).toBe(false))
  return {
    model,
    sync,
    write: (text: string, id = 'chat') => model.drafts.setText(sessionContact(id), text),
    read: (id = 'chat') => model.drafts.text(sessionContact(id)),
    on: async () => {
      sync.setEnabled(true)
      await settled()
    },
    pull: () => sync.refresh(),
    settled
  }
}
const pair = async () => {
  const [a, b] = [await browser('a'), await browser('b')]
  await a.on()
  await b.on()
  return [a, b] as const
}

it('sends nothing until asked, and then only the text of listed sessions', async () => {
  const a = await browser('a')
  a.write('مسودة')
  a.model.drafts.setText('atlas', 'Bot secret')
  a.model.drafts.setText(sessionContact('gone'), 'unlisted secret')
  a.model.drafts.setQuotes(sessionContact('chat'), [{ author: 'x', excerpt: 'quote secret', lines: [], note: '' }])
  a.model.drafts.setOutbox(sessionContact('chat'), [{ id: '1', text: 'outbox secret', outbox: 'waiting', isHeld: false }])
  // A branch's box holds a copy of another conversation, whether made before or after this is on.
  workspaceOf(a.model).nameBranch('branch', 'title secret')
  a.write('copied secret', 'branch')
  await a.pull()
  expect(calls).toEqual([])
  await a.on()
  expect(calls.flatMap((call) => call.changes)).toEqual([{ profile: 'default', session: 'chat', text: 'مسودة', base: 0 }])
  expect(JSON.stringify([calls, await store.read()])).not.toContain('secret')
})

it('carries text and its clearing to the other browser, and sends nothing when nothing changed', async () => {
  const [a, b] = await pair()
  a.write('Book the train')
  await a.pull()
  await b.pull()
  expect(b.read()).toBe('Book the train')
  b.write('Book the train at 9')
  await b.pull()
  await a.pull()
  expect(a.read()).toBe('Book the train at 9')
  // Sent from A: B's untouched copy goes too, rather than looking unsent.
  a.write('')
  await a.pull()
  await b.pull()
  expect(b.read()).toBe('')
  calls = []
  await b.pull()
  expect(calls.flatMap((call) => call.changes)).toEqual([])
})

it('keeps both texts when both changed, until one is chosen, and refuses a choice made on an older text', async () => {
  const [a, b] = await pair()
  a.write('from A')
  b.write('من المتصفح التاني')
  await a.pull()
  await b.pull()
  expect([b.read(), b.sync.conflicts.get('chat')?.text]).toEqual(['من المتصفح التاني', 'from A'])
  const shown = b.sync.conflicts.get('chat')!
  a.write('from A, longer')
  await a.pull()
  await b.pull()
  expect(b.sync.resolve('chat', 'theirs', shown)).toBe(false)
  expect(b.read()).toBe('من المتصفح التاني')
  expect(b.sync.resolve('chat', 'both', b.sync.conflicts.get('chat')!)).toBe(true)
  await b.settled()
  await a.pull()
  expect(a.read()).toBe('من المتصفح التاني\n\nfrom A, longer')
  expect(a.sync.conflicts.size + b.sync.conflicts.size).toBe(0)
})

it('after a reload offline edits go up, but a text it can’t place asks instead of replacing', async () => {
  const [a, b] = await pair()
  a.write('one')
  await a.pull()
  await b.pull()
  offline = true
  const stop = b.sync.watch('chat')
  b.write('one, edited offline')
  await vi.waitFor(() => expect(localStorage.getItem('usualbot.draftSyncBases.b')).toContain('.19'), { timeout: 2000 })
  stop()
  offline = false
  const again = await browser('b')
  await again.pull()
  expect([again.read(), again.sync.conflicts.size]).toEqual(['one, edited offline', 0])
  await a.pull()
  expect(a.read()).toBe('one, edited offline')

  // Another tab wrote this without its revision.
  again.write('from a stale tab')
  again.model.drafts.save()
  const third = await browser('b')
  await third.pull()
  expect([third.read(), third.sync.conflicts.get('chat')?.text]).toEqual(['from a stale tab', 'one, edited offline'])
})

it('deleting ends it in every browser and leaves each one’s own text', async () => {
  const [a, b] = await pair()
  a.write('mine')
  await a.pull()
  await b.pull()
  await a.sync.deleteEverywhere()
  expect((await store.read()).gateways[0].sessionDrafts).toBeUndefined()
  b.write('mine, more')
  await b.pull()
  expect([a.sync.enabled, b.sync.enabled, a.read(), b.read()]).toEqual([false, false, 'mine', 'mine, more'])
  expect(b.sync.problem).toContain('deleted')
  expect((await store.read()).gateways[0].sessionDrafts).toBeUndefined()
})

it('sign-out forgets the choice, and a late answer brings nothing back', async () => {
  const [a, b] = await pair()
  a.write('late')
  await a.pull()
  const pulling = b.pull()
  await GatewayStore.wipe('b', { delete: async () => undefined } as unknown as OfflineCache)
  await pulling
  expect([b.sync.enabled, b.read()]).toEqual([false, ''])
  expect(Object.keys(localStorage).filter((key) => key.includes('draftSync') && key.endsWith('.b'))).toEqual([])
})

it('shows both drafts and puts back the chosen one', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const [a, b] = await pair()
  a.write('from A')
  b.write('from B')
  await a.pull()
  await b.pull()
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  const button = (name: string) => [...document.querySelectorAll('button')].find((item) => item.textContent === name)!
  act(() => root.render(<SessionDraftConflict gateway={b.model} id="chat" />))
  act(() => button('Compare').click())
  const dialog = document.querySelector('[role=dialog]')!
  expect(dialog.textContent).toContain('from A')
  expect(dialog.textContent).toContain('from B')
  await act(async () => {
    button('Use the Other').click()
    await b.settled()
  })
  expect(b.read()).toBe('from A')
  expect(host.textContent).toBe('')
  act(() => root.unmount())
  host.remove()
})
