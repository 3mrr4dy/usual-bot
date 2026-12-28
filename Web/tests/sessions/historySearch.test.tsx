// @vitest-environment jsdom
/** Searching a Bot's earlier chats: whose finds show, when chats are read instead, and late answers. */
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HistorySearch, limitsSaid, readLimit, searchHistory } from '@/features/sessions/HistorySearch'
import { makeDemoGateway } from '@/demo'
import { GatewayHTTPFailure } from '@/gateway/http'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import { demoEarlierChats } from '@/model/chat/freshChat'
import { ThreadState } from '@/model/chat/threadState'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeHTTP, fakeSharedStore } from '../model/fakes'

const made: GatewayModel[] = []
let databases = 0
afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

const scout = makeContact({ id: 'scout', name: 'Scout' })
const entry = (id: string, endedAt = 1, fields: Partial<SessionEntry> = {}): SessionEntry => ({ id, endedAt, startedAt: null, preview: null, current: false, source: 'gateway', ...fields })
const searchPath = (query: string) => `GET /api/sessions/search?q=${query}&profile=scout&limit=100`
const readPath = (id: string) => `GET /api/sessions/${id}/messages?profile=scout&order=latest&limit=500&inline_images=false`
const found = (session_id: string, role: string | null, snippet: string, lineage_root = session_id) => ({ session_id, role, snippet, lineage_root })

function setUp(routes: Parameters<typeof fakeHTTP>[0], online = true) {
  const link = new FakeLink()
  if (online) link.set('online', null)
  const http = fakeHTTP(routes)
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`history-search-test-${databases++}`),
    sharedStore: fakeSharedStore()
  })
  made.push(model)
  return { model, http }
}

describe('searching earlier chats', () => {
  it('keeps messages in the listed chats only, newest chat first, from one request', async () => {
    const { model, http } = setUp({
      [searchPath('plan')]: () => ({
        results: [
          found('old', 'user', 'the >>>plan<<<'),
          found('now', 'assistant', 'current >>>plan<<<', 'old'),
          found('elsewhere', 'user', 'secret >>>plan<<<'),
          found('new-tip', 'assistant', 'new >>>plan<<<', 'new')
        ]
      })
    })
    const { hits } = await searchHistory(model, scout, [entry('old', 1), entry('new', 2), entry('now', 3, { current: true })], ' plan ')
    expect(hits).toEqual([
      { sessionId: 'new', author: 'agent', snippet: 'new plan', matches: [{ start: 4, end: 8 }], count: null },
      { sessionId: 'old', author: 'you', snippet: 'the plan', matches: [{ start: 4, end: 8 }], count: null }
    ])
    expect(http.calls).toEqual([searchPath('plan')])
  })

  it('reads a chat whose best match was a tool’s output, for messages alone', async () => {
    const { model } = setUp({
      [searchPath('plan')]: () => ({ results: [found('a', 'tool', '>>>plan<<<.md'), found('b', null, 'plan')] }),
      [readPath('a')]: () => ({ messages: [{ role: 'user', content: 'A plan' }, { role: 'tool', content: 'plan.md' }, { role: 'assistant', content: 'The plan is set' }] }),
      [readPath('b')]: () => ({ messages: [{ role: 'user', content: 'Hello' }] })
    })
    const { hits } = await searchHistory(model, scout, [entry('a'), entry('b')], 'plan')
    expect(hits).toMatchObject([{ sessionId: 'a', author: 'agent', snippet: 'The plan is set', count: 2 }])
  })

  it('reads only so many chats on a Hermes without the search, and says so', async () => {
    const entries = Array.from({ length: readLimit + 5 }, (_, at) => entry(`s${at}`, at))
    const { model, http } = setUp({ [readPath('s16')]: () => ({ messages: [{ role: 'user', content: 'plan' }] }) })
    const results = await searchHistory(model, scout, entries, 'plan')
    expect(results.hits.map((hit) => hit.sessionId)).toEqual(['s16'])
    expect(http.calls).toHaveLength(1 + readLimit)
    expect(limitsSaid(results)).toEqual(['5 chats not searched, to keep this quick.', '11 chats couldn’t be read. Search again to retry.'])
  })

  it('finds other Arabic spellings in the demo, and marks the words as written', async () => {
    const model = makeDemoGateway({ id: 'demo-work', name: 'Work', address: 'https://hermes.example.com', signedIn: true })
    made.push(model)
    demoEarlierChats.set('demo-arabic', ThreadState.fromHistory([{ role: 'assistant', text: 'موعد المكتبـة إلى الساعة ٥', reactions: [] }], false).items)
    const { hits } = await searchHistory(model, scout, [entry('demo-arabic')], 'المكتبه الي 5')
    demoEarlierChats.delete('demo-arabic')
    expect(hits).toHaveLength(1)
    expect(hits[0].matches.map(({ start, end }) => hits[0].snippet.slice(start, end))).toEqual(['المكتبـة', 'إلى', '٥'])
  })

  it('reads chats the gateway found nothing in for an Arabic query, within the limit', async () => {
    const entries = Array.from({ length: readLimit + 2 }, (_, at) => entry(`s${at}`, at))
    const query = 'مكتبه'
    const { model, http } = setUp({
      [searchPath(encodeURIComponent(query))]: () => ({ results: [] }),
      ...Object.fromEntries(entries.map(({ id }) => [readPath(id), () => ({ messages: [{ role: 'user', content: id === 's13' ? 'مكتبة' : 'لا' }] })]))
    })
    const results = await searchHistory(model, scout, entries, query)
    expect(results.hits.map((hit) => hit.sessionId)).toEqual(['s13'])
    expect(http.calls).toHaveLength(1 + readLimit)
    expect(limitsSaid(results)).toEqual(['2 chats searched for this exact spelling only.'])
  })

  it('fails, rather than finding nothing, offline or when the profile is gone', async () => {
    const offline = setUp({}, false)
    await expect(searchHistory(offline.model, scout, [entry('a')], 'plan')).rejects.toThrow()
    expect(offline.http.calls).toEqual([])
    const gone = setUp({
      [searchPath('plan')]: () => {
        throw new GatewayHTTPFailure(404, 'Gone', { detail: 'Profile \'scout\' does not exist.' })
      }
    })
    await expect(searchHistory(gone.model, scout, [entry('a')], 'plan')).rejects.toThrow('Gone')
    expect(gone.http.calls).toHaveLength(1)
  })
})

describe('the Search messages button', () => {
  let root: Root
  let host: HTMLElement
  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('asks only when pressed, drops an answer to an older query, and opens a find', async () => {
    let answer!: (page: unknown) => void
    const { model, http } = setUp({
      [searchPath('plan')]: () => new Promise((resolve) => (answer = resolve)),
      [searchPath('launch')]: () => ({ results: [found('a', 'user', 'موعد الإطلاق >>>launch<<< غدا')] })
    })
    const chat = entry('a')
    const onOpen = vi.fn()
    const show = (query: string) => act(async () => root.render(<HistorySearch gateway={model} contact={scout} entries={[chat]} query={query} onOpen={onOpen} />))
    const press = (at: number) => act(async () => host.querySelectorAll('button')[at].click())

    await show('plan')
    expect(http.calls).toEqual([])
    await press(0)
    await show('launch')
    await act(async () => answer({ results: [found('a', 'user', 'stale >>>plan<<<')] }))
    expect(host.textContent).not.toContain('stale')
    expect(http.calls).toHaveLength(1)

    await press(0)
    expect(host.querySelector('[role=status]')!.textContent).toBe('Messages match in 1 chat')
    expect(host.querySelector('b')!.textContent).toBe('launch')
    expect(host.querySelector('b')!.closest('[dir]')!.getAttribute('dir')).toBe('rtl')
    await press(1)
    expect(onOpen).toHaveBeenCalledWith(chat)
  })
})
