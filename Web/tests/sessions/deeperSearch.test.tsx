// @vitest-environment jsdom
/** Going on past a message search's first answer: each chat read once, in batches, for one gateway only. */
import 'fake-indexeddb/auto'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SearchOlder } from '@/features/search/SearchOlder'
import { typingPause, useHistorySearch } from '@/features/sessions/useHistorySearch'
import type { SessionEntry } from '@/model/chat/sessionCatalog'
import { searchSessionMessages } from '@/model/chat/searchSessionMessages'
import { workspaceOf } from '@/model/chat/workspace'
import { makeContact } from '@/model/contact'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { batchSize, limitsSaid, pageBatch, readLimit, searchHistory } from '@/model/search/searchHistory'
import { FakeLink, fakeHTTP, fakeSharedStore } from '../model/fakes'

const made: GatewayModel[] = []
let databases = 0
afterEach(() => {
  for (const model of made.splice(0)) model.stop()
})

const scout = makeContact({ id: 'scout', name: 'Scout' })
const entries = (count: number): SessionEntry[] => Array.from({ length: count }, (_, at) => ({ id: `s${at}`, endedAt: at, startedAt: null, preview: null, current: false, source: 'gateway' }))
const searchPath = (query: string, profile = 'scout') => 'GET /api/sessions/search?' + new URLSearchParams({ q: query, profile, limit: '100' })
const readPath = (id: string, profile = 'scout') => `GET /api/sessions/${id}/messages?profile=${profile}&order=latest&limit=500&inline_images=false`
/** Every chat says `text`, but those in `said`. */
const chats = (count: number, said: Record<string, string> = {}, profile = 'scout') =>
  Object.fromEntries(entries(count).map(({ id }) => [readPath(id, profile), () => ({ messages: [{ role: 'user', content: said[id] ?? 'لا' }] })]))

function setUp(routes: Parameters<typeof fakeHTTP>[0]) {
  const link = new FakeLink()
  link.set('online', null)
  const http = fakeHTTP(routes)
  const model = new GatewayModel({
    summary: { id: 'gw', name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    makeLink: () => link,
    http,
    cache: new OfflineCache(`deeper-search-test-${databases++}`),
    sharedStore: fakeSharedStore()
  })
  made.push(model)
  const reads = () => http.calls.filter((call) => call.includes('/messages?'))
  return { model, link, http, reads }
}

const query = 'مكتبه'

describe('a deeper search', () => {
  it('reads every chat once, in batches, asking the gateway’s own search only at first', async () => {
    const count = readLimit + batchSize + 3
    const { model, http, reads } = setUp({ [searchPath(query)]: () => ({ results: [] }), ...chats(count, { s0: 'مكتبة', [`s${count - 1}`]: 'المكتبة' }) })
    const search = await searchHistory(model, scout, entries(count), query)
    expect(search.hits.map((hit) => hit.sessionId)).toEqual([`s${count - 1}`])
    expect(search.more).toBe(batchSize + 3)
    await search.deeper()
    expect(reads()).toHaveLength(readLimit + batchSize)
    expect(limitsSaid(search)).toEqual(['3 chats searched for this exact spelling only.'])
    await search.deeper()
    expect(search.hits.map((hit) => hit.sessionId)).toEqual([`s${count - 1}`, 's0'])
    expect(search.more).toBe(0)
    expect(limitsSaid(search)).toEqual([])
    expect(new Set(reads()).size).toBe(count)
    expect(reads()).toHaveLength(count)
    expect(http.calls.filter((call) => call.includes('/search?'))).toHaveLength(1)
  })

  it('never reads a chat twice or more than a few at once, however often it’s asked', async () => {
    let open = 0
    let most = 0
    const routes = Object.fromEntries(
      entries(30).map(({ id }) => [
        readPath(id),
        async () => {
          most = Math.max(most, ++open)
          await new Promise((resolve) => setTimeout(resolve, 0))
          open--
          return { messages: [] }
        }
      ])
    )
    const { model, reads } = setUp({ [searchPath(query)]: () => ({ results: [] }), ...routes })
    const search = await searchHistory(model, scout, entries(30), query)
    await Promise.all([search.deeper(), search.deeper(), search.deeper()])
    expect(reads()).toHaveLength(30)
    expect(most).toBe(3)
  })

  it('leaves what it didn’t read for later when stopped or cut off', async () => {
    const { model, link, reads } = setUp({ [searchPath(query)]: () => ({ results: [] }), ...chats(30) })
    const search = await searchHistory(model, scout, entries(30), query)
    let asked = 0
    await search.deeper(() => ++asked > 4)
    expect(search.more).toBeGreaterThan(0)
    expect(search.more).toBeLessThan(30 - readLimit)
    const left = search.more
    link.set('offline', null)
    await expect(search.deeper()).rejects.toThrow()
    expect([search.more, search.failed]).toEqual([left, 0])
    link.set('online', null)
    await search.deeper()
    expect(search.more).toBe(0)
    expect(reads()).toHaveLength(30)
  })

  it('offers the chats a full page may have left out, without reading them first', async () => {
    const results = Array.from({ length: 100 }, (_, at) => ({ session_id: `other${at}`, role: 'user', snippet: '>>>plan<<<' }))
    const { model, reads } = setUp({ [searchPath('plan')]: () => ({ results }), ...chats(2, { s0: 'the plan' }) })
    const search = await searchHistory(model, scout, entries(2), 'plan')
    expect(reads()).toEqual([])
    expect(limitsSaid(search)[0]).toMatch(/may be more/)
    await search.deeper()
    expect(search.hits.map((hit) => hit.sessionId)).toEqual(['s0'])
    expect(limitsSaid(search)).toEqual([])
  })
})

/** A long chat's page at `cursor` (its newest without one), and the cursor to the one before. */
const page = (id: string, cursor: string | null, said: string, next: string | null, profile = 'scout') => ({
  [readPath(id, profile) + (cursor ? `&before_cursor=${cursor}` : '')]: () => ({ messages: [{ role: 'user', content: said }], pagination: { has_more: true, next_cursor: next } })
})
const start = (id: string, cursor: string, said: string) => ({
  [`${readPath(id)}&before_cursor=${cursor}`]: () => ({ messages: [{ role: 'user', content: said }], pagination: { has_more: false, next_cursor: null } })
})
const nothing = { [searchPath(query)]: () => ({ results: [] }) }

describe('older messages of long chats', () => {
  it('come after the last chat, and stop at the newest match', async () => {
    const { model, link, reads } = setUp({
      ...nothing,
      ...chats(readLimit + 1),
      ...page('s12', null, 'لا', 'c1'),
      ...page('s12', 'c1', 'لا', 'c2'),
      ...page('s12', 'c2', 'المكتبة', 'c3'),
      ...page('s12', 'c3', 'مكتبة', null)
    })
    const search = await searchHistory(model, scout, entries(readLimit + 1), query)
    expect([search.more, search.older]).toEqual([1, 1])
    await search.deeper()
    expect(reads().some((call) => call.includes('before_cursor'))).toBe(false)
    expect(limitsSaid(search)).toEqual(['Only the newest messages of 1 chat were searched.'])
    await search.deeper()
    expect(search.hits.map((hit) => hit.snippet)).toEqual(['المكتبة'])
    expect([search.cut, search.older]).toEqual([0, 0])
    expect(reads().filter((call) => call.includes('before_cursor')).map((call) => call.split('=').at(-1))).toEqual(['c1', 'c2'])
    // Reading alone: no chat is opened or resumed.
    expect(link.sent).toEqual([])
  })

  it('are read a bounded number of pages at a time, and complete the search at a chat’s start', async () => {
    const pages = pageBatch + 2
    const routes = Object.assign({}, page('s0', null, 'لا', 'c1'), ...Array.from({ length: pages - 1 }, (_, at) => page('s0', `c${at + 1}`, 'لا', `c${at + 2}`)), start('s0', `c${pages}`, 'لا'))
    const { model, reads } = setUp({ ...nothing, ...routes })
    const search = await searchHistory(model, scout, entries(1), query)
    await search.deeper()
    expect(reads()).toHaveLength(1 + pageBatch)
    expect(search.older).toBe(1)
    await search.deeper()
    expect(reads()).toHaveLength(1 + pages)
    expect([search.older, search.hits.length]).toEqual([0, 0])
    expect(limitsSaid(search)).toEqual([])
  })

  it('end at a cursor already used, or without one, and still say what wasn’t searched', async () => {
    const { model, reads } = setUp({
      ...nothing,
      ...page('s0', null, 'لا', 'a1'),
      ...page('s0', 'a1', 'لا', 'a2'),
      ...page('s0', 'a2', 'لا', 'a1'),
      ...page('s1', null, 'لا', null)
    })
    const search = await searchHistory(model, scout, entries(2), query)
    expect([search.cut, search.older]).toEqual([2, 1])
    await search.deeper()
    expect(search.older).toBe(0)
    expect(limitsSaid(search)).toEqual(['Only the newest messages of 2 chats were searched.'])
    const count = reads().length
    await search.deeper()
    expect(reads()).toHaveLength(count)
  })

  it('keep their place when stopped or cut off', async () => {
    const { model, link, reads } = setUp({ ...nothing, ...page('s0', null, 'لا', 'c1'), ...page('s0', 'c1', 'لا', 'c2'), ...start('s0', 'c2', 'مكتبة') })
    const search = await searchHistory(model, scout, entries(1), query)
    await search.deeper(() => reads().length > 1)
    expect([reads().length, search.older]).toEqual([2, 1])
    link.set('offline', null)
    await expect(search.deeper()).rejects.toThrow()
    expect(search.older).toBe(1)
    link.set('online', null)
    await search.deeper()
    expect(search.hits).toHaveLength(1)
    expect(reads()).toHaveLength(3)
  })
})

it('reads older messages of each profile’s own session, even under the same ID', async () => {
  const { model, link } = setUp({
    [searchPath(query, 'default')]: () => ({ results: [] }),
    [searchPath(query, 'work')]: () => ({ results: [] }),
    ...page('s0', null, 'لا', 'd1', 'default'),
    ...page('s0', 'd1', 'لا', null, 'default'),
    ...page('s0', null, 'لا', 'w1', 'work'),
    ...page('s0', 'w1', 'مكتبة', null, 'work')
  })
  model.contacts = [makeContact({ id: 'default', name: 'Main' }), makeContact({ id: 'work', name: 'Work' })]
  link.answers['session.list'] = () => ({ sessions: [{ id: 's0', source: 'tui', title: 'Long' }] })
  const space = workspaceOf(model)
  await space.refresh()
  const scan = await searchSessionMessages(model, space.rows, query)
  expect([scan.more, scan.older]).toEqual([0, 2])
  await scan.deeper()
  expect([...scan.latest().hits.keys()]).toEqual(['@work:s0'])
  expect(scan.latest()).toMatchObject({ older: 0, limits: ['Main · Only the newest messages of 1 chat were searched.'] })
  expect(link.sent.every((call) => call.method === 'session.list')).toBe(true)
})

it('goes on through every profile’s sessions, and stops for good once the connection changes', async () => {
  const { model, link, reads } = setUp({
    [searchPath(query, 'default')]: () => ({ results: [] }),
    [searchPath(query, 'work')]: () => ({ results: [] }),
    ...chats(20, { s0: 'مكتبة' }, 'default'),
    ...chats(20, { s0: 'المكتبة' }, 'work')
  })
  model.contacts = [makeContact({ id: 'default', name: 'Main' }), makeContact({ id: 'work', name: 'Work' })]
  link.answers['session.list'] = () => ({ sessions: entries(20).map(({ id, endedAt }) => ({ id, source: 'tui', title: id, last_active: endedAt + 1 })) })
  const space = workspaceOf(model)
  await space.refresh()
  const scan = await searchSessionMessages(model, space.rows, query)
  expect([scan.hits.size, scan.more]).toEqual([0, 40 - readLimit])
  await scan.deeper()
  expect(scan.latest().more).toBe(40 - readLimit - batchSize)
  await scan.deeper()
  expect([...scan.latest().hits.keys()].sort()).toEqual(['@work:s0', 's0'])
  expect(scan.latest()).toMatchObject({ more: 0, limits: [] })
  expect(new Set(reads()).size).toBe(40)
  expect(reads()).toHaveLength(40)

  const next = await searchSessionMessages(model, space.rows, query)
  const before = reads().length
  model.connection++
  await expect(next.deeper()).rejects.toThrow('Connection changed')
  expect(reads()).toHaveLength(before)
})

describe('the button', () => {
  let root: Root
  let box: HTMLElement
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    box = document.body.appendChild(document.createElement('div'))
    root = createRoot(box)
  })
  afterEach(() => {
    act(() => root.unmount())
    box.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  const list = entries(readLimit + 2)
  function Search({ model, words = query }: { model: GatewayModel; words?: string }) {
    const { hits, older } = useHistorySearch(model, scout, list, words)
    return (
      <>
        <output>{[...hits.keys()].join(' ')}</output>
        <SearchOlder older={older} noun="chat" />
      </>
    )
  }
  const show = async (model: GatewayModel, words?: string) => {
    await act(async () => root.render(<Search model={model} words={words} />))
    await act(async () => void (await vi.advanceTimersByTimeAsync(typingPause)))
  }
  const found = () => box.querySelector('output')?.textContent
  const button = () => box.querySelector('button')

  it('adds to what was found, and keeps the keyboard’s place when it goes', async () => {
    const { model } = setUp({ [searchPath(query)]: () => ({ results: [] }), ...chats(list.length, { s0: 'مكتبة', s9: 'مكتبة' }) })
    await show(model)
    expect(found()).toBe('s9')
    expect(button()?.textContent).toBe('Search 2 more chats')
    button()!.focus()
    await act(async () => button()!.click())
    expect(found()).toBe('s9 s0')
    expect(button()).toBeNull()
    expect(box.contains(document.activeElement)).toBe(true)
    expect(box.querySelector('[role=status]')?.textContent).toBe('Searched more chats.')
  })

  it('offers older messages once no chats are left', async () => {
    const { model } = setUp({ ...nothing, ...chats(list.length), ...page('s13', null, 'لا', 'c1'), ...start('s13', 'c1', 'مكتبة') })
    await show(model)
    expect(button()?.textContent).toBe('Search 2 more chats')
    await act(async () => button()!.click())
    expect(button()?.textContent).toBe('Search older messages')
    await act(async () => button()!.click())
    expect([found(), button()]).toEqual(['s13', null])
    expect(box.querySelector('[role=status]')?.textContent).toBe('Searched older messages.')
  })

  it('stops at once with the finds kept, and starts clean on another gateway', async () => {
    const slow = { ...chats(list.length, { s9: 'مكتبة' }), [readPath('s0')]: () => new Promise(() => undefined), [readPath('s1')]: () => new Promise(() => undefined) }
    const one = setUp({ [searchPath(query)]: () => ({ results: [] }), ...slow })
    await show(one.model)
    await act(async () => button()!.click())
    expect(button()?.textContent).toBe('Stop')
    await act(async () => button()!.click())
    expect([found(), button()?.textContent]).toEqual(['s9', 'Search 2 more chats'])

    // The same IDs in another account: nothing found or read before is used.
    const other = setUp({ [searchPath(query)]: () => ({ results: [] }), ...chats(list.length) })
    await act(async () => root.render(<Search model={other.model} />))
    expect(found()).toBe('')
    await show(other.model)
    expect(found()).toBe('')
    expect(other.reads()).toHaveLength(readLimit)
  })
})
