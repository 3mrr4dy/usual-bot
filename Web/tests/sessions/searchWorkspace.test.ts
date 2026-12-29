import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { searchSessionMessages } from '@/model/chat/searchSessionMessages'
import { workspaceOf } from '@/model/chat/workspace'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { FakeLink, fakeHTTP, fakeSharedStore } from '../model/fakes'

function setup(routes: Parameters<typeof fakeHTTP>[0]) {
  const link = new FakeLink()
  link.set('online', null)
  const http = fakeHTTP(routes)
  const model = new GatewayModel({
    summary: { id: 'g', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link, http, sharedStore: fakeSharedStore()
  })
  model.contacts = [makeContact({ id: 'default', name: 'Main', chatId: 'bot' }), makeContact({ id: 'work', name: 'Work' })]
  link.answers['session.list'] = () => ({ sessions: [{ id: 'same', source: 'tui', title: 'Work' }] })
  return { model, http, link, space: workspaceOf(model) }
}

const path = (profile: string, query = 'plan') => 'GET /api/sessions/search?' + new URLSearchParams({ q: query, profile, limit: '100' })
const hit = (session_id: string, role: string, who: string) => ({ session_id, role, snippet: who + ' >>>plan<<<' })

it('isolates profiles with identical IDs, filters Bot chats, tool results, unknown rows and unavailable sessions', async () => {
  const { model, link, space } = setup({
    [path('default')]: () => ({ results: [hit('same', 'assistant', 'owner'), hit('bot', 'user', 'secret'), hit('unknown', 'assistant', 'unlisted')] }),
    [path('work')]: () => ({ results: [hit('same', 'tool', 'private output')] }),
    'GET /api/sessions/same/messages?profile=work&order=latest&limit=500&inline_images=false': () => ({ messages: [{role: 'user', content: 'work plan'}] })
  })
  await space.refresh()
  const found = await searchSessionMessages(model, space.rows, 'plan')
  expect(found.hits.get('same')).toEqual({ author: 'agent', snippet: 'owner plan' })
  expect(found.hits.get('@work:same')).toEqual({ author: 'you', snippet: 'work plan' })
  expect(found.hits.size).toBe(2)
  expect(link.sent.every(call => call.method === 'session.list')).toBe(true)
  expect((await searchSessionMessages(model, space.rows.map(row => ({ ...row, unavailable: true })), 'plan')).hits.size).toBe(0)
})

it('keeps the working profile’s hits when another fails, never exposes errors, and ignores cancelled reads', async () => {
  const { model, space, http } = setup({
    [path('default')]: () => ({ results: [hit('same', 'assistant', 'owner')] }),
    [path('work')]: () => { throw new Error('private') }
  })
  await space.refresh()
  const found = await searchSessionMessages(model, space.rows, 'plan')
  expect(found.hits.size).toBe(1)
  expect(found.limits.join(' ')).toContain('Work')
  expect(found.limits.join(' ')).not.toContain('private')
  const count = http.calls.length
  expect((await searchSessionMessages(model, space.rows, 'plan', () => true)).hits.size).toBe(0)
  expect(http.calls).toHaveLength(count)
})

it('finds Arabic spelling variants in actual words, even when the remote index has no matches', async () => {
  const query = 'اداره'
  const { model, space } = setup({
    [path('default', query)]: () => ({ results: [] }),
    'GET /api/sessions/same/messages?profile=default&order=latest&limit=500&inline_images=false': () => ({ messages: [{ role: 'assistant', content: 'إدارة الخادم' }] })
  })
  await space.refresh()
  const found = await searchSessionMessages(model, space.rows.filter(r => r.profile === 'default'), query)
  expect(found.hits.get('same')?.snippet).toBe('إدارة الخادم')
})
