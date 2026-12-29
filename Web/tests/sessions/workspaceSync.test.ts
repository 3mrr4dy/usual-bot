// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { workspaceOf } from '@/model/chat/workspace'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import type { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeSharedStore } from '../model/fakes'
import type { LabelRequest } from '@shared/sessionLabels'

const models: GatewayModel[] = []
afterEach(() => {
  for (const model of models.splice(0)) model.stop()
  vi.unstubAllGlobals()
  localStorage.clear()
})

async function setup() {
  const link = new FakeLink()
  link.set('online', null)
  const model = new GatewayModel({
    summary: { id: 'work', name: 'Work', address: 'https://example.org', signedIn: true, provider: 'basic', userId: 'alice' },
    makeLink: () => link, sharedStore: fakeSharedStore()
  })
  models.push(model)
  link.answers['session.list'] = () => ({ sessions: [
    { id: 'chat', source: 'local', preview: 'Private text' }, { id: 'branch', source: 'tui' }
  ] })
  const space = workspaceOf(model)
  await space.refresh()
  return space
}

it('shares explicit names and pins only when asked and excludes automatic titles and drafts', async () => {
  const calls: LabelRequest[] = []
  vi.stubGlobal('fetch', async (_: unknown, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)))
    return Response.json({ labels: [{ id: 'chat', pinned: true }] })
  })
  const space = await setup()
  space.nameBranch('branch', 'Private text (branch)')
  space.change('chat', { title: 'التجديدات' })
  expect(calls).toEqual([])
  space.sync.setEnabled(true)
  await vi.waitFor(() => expect(space.sync.busy).toBe(false))
  expect(calls).toEqual([{ userId: 'alice', provider: 'basic', initial: true, changes: [{ id: 'chat', title: 'التجديدات' }] }])
  expect(space.rows[0]).toMatchObject({ title: 'التجديدات', pinned: true })
  space.sync.setEnabled(false)
  space.change('chat', { archived: true })
  expect(calls).toHaveLength(1)
})

it('merges edits while a read is in flight and retries only the fields that failed', async () => {
  const calls: LabelRequest[] = []
  let finish!: () => void
  vi.stubGlobal('fetch', async (_: unknown, init: RequestInit) => {
    calls.push(JSON.parse(String(init.body)))
    if (calls.length === 1) await new Promise<void>(go => { finish = go })
    if (calls.length === 2) return new Response('', { status: 503 })
    return Response.json({ labels: [{ id: 'chat', title: 'new', pinned: calls.length !== 1 }] })
  })
  const space = await setup()
  space.sync.setEnabled(true)
  space.change('chat', { pinned: true })
  finish()
  await vi.waitFor(() => expect(space.sync.problem).toBeTruthy())
  expect(space.rows[0]).toMatchObject({ title: 'new', pinned: true })
  expect(calls[1].changes).toEqual([{ id: 'chat', pinned: true }])
  await space.sync.refresh()
  expect(calls[2].changes).toEqual(calls[1].changes)
  expect(space.sync.problem).toBeNull()
})

it('sign-out prevents a stale response from bringing back saved names or opt-in', async () => {
  let finish!: () => void
  vi.stubGlobal('fetch', async () => {
    await new Promise<void>(go => { finish = go })
    return Response.json({ labels: [{ id: 'chat', title: 'Previous owner' }] })
  })
  const space = await setup()
  space.sync.setEnabled(true)
  await GatewayStore.wipe('work', { delete: async () => undefined } as unknown as OfflineCache)
  finish()
  await new Promise(go => setTimeout(go, 0))
  expect(space.sync.enabled).toBe(false)
  expect(space.rows[0].title).not.toBe('Previous owner')
  expect(localStorage.getItem('usualbot.workspaceSync.work')).toBeNull()
  expect(localStorage.getItem('usualbot.sessionWorkspace.work')).toBeNull()
})
