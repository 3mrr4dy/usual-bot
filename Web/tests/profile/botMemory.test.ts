import { describe, expect, it, vi } from 'vitest'
import { GatewayHTTPFailure, type GatewayHTTP } from '@/gateway/http'
import { changedElsewhere, matchesMemory, MemoryList, memoryProblem, parseMemories } from '@/model/memory/MemoryList'

const graph = (...cards: Array<[string, string, string]>) => ({
  nodes: [{ id: 'a-skill', kind: 'skill' }, ...cards.map(([id]) => ({ id, kind: 'memory' }))],
  memory: cards.map(([, source, body]) => ({ source, body }))
})

type Init = { method?: string; body?: unknown }
/** A gateway with one entry, which says `now` when it's read. */
function gateway(now: string, listed = now) {
  const writes: Array<{ path: string } & Init> = []
  const http = vi.fn(async (path: string, init: Init = {}): Promise<unknown> => {
    if (init.method) return writes.push({ path, ...init }) && { ok: true }
    if (path.startsWith('/api/learning/graph')) return graph(['memory:memory:0:abc', 'memory', listed])
    if (path.startsWith('/api/learning/node')) return { ok: true, kind: 'memory', content: now }
    throw new GatewayHTTPFailure(404, 'Not Found', null)
  })
  return { writes, http, list: new MemoryList('ops', () => http as unknown as GatewayHTTP) }
}

describe('a Bot’s memories', () => {
  it('pairs each entry with its ID and says where it’s kept', () => {
    expect(parseMemories(graph(['m0', 'memory', 'Note'], ['m1', 'profile', 'You']))).toEqual([
      { id: 'm0', source: 'notes', text: 'Note', isCut: false },
      { id: 'm1', source: 'you', text: 'You', isCut: false }
    ])
    // An ID on the wrong entry would change the wrong one.
    expect(() => parseMemories({ ...graph(['m0', 'memory', 'Note']), nodes: [] })).toThrow()
  })

  it('names the profile in every call', async () => {
    const { list, http, writes } = gateway('Note')
    await list.refresh()
    await list.write(list.entries[0]!, 'Note', 'Better note')
    expect(http.mock.calls.every(([path]) => path.includes('profile=ops'))).toBe(true)
    expect(writes).toEqual([{ path: '/api/learning/node?profile=ops', method: 'PUT', body: { id: 'memory:memory:0:abc', profile: 'ops', content: 'Better note' } }])
  })

  it('neither rewrites nor deletes an entry that says something else now', async () => {
    const { list, writes } = gateway('Note, reworded by the Bot', 'Note')
    await list.refresh()
    const entry = list.entries[0]!
    await expect(list.write(entry, 'Note', 'Mine')).rejects.toThrow(changedElsewhere)
    await expect(list.write(entry, 'Note', null)).rejects.toThrow(changedElsewhere)
    expect(writes).toEqual([])
  })

  it('refuses text Hermes would split, and finds Arabic however it’s spelled', () => {
    expect(memoryProblem('one\n§\ntwo')).not.toBeNull()
    expect(memoryProblem('§ 14 of the contract')).toBeNull()
    expect(matchesMemory({ id: '', source: 'you', text: 'يفضّل الأمور المالية', isCut: false }, 'الامور يفضل')).toBe(true)
  })

  it('never takes “can’t say” for nothing waiting', async () => {
    const { list, http } = gateway('Note')
    await list.refresh()
    expect(list).toMatchObject({ phase: 'ready', pendingState: 'elsewhere' })

    let waiting: unknown = { items: [{ id: '0a1b2c3d', target: 'user', operations: [{ before: null, after: 'New' }] }] }
    const answer = http.getMockImplementation()!
    http.mockImplementation(async (path, init) => {
      if (!path.startsWith('/api/memory/pending')) return answer(path, init)
      if (waiting instanceof Error) throw waiting
      return waiting
    })
    await list.refresh()
    expect(list).toMatchObject({ pendingState: 'known', pending: [{ id: '0a1b2c3d', source: 'you' }] })
    waiting = new GatewayHTTPFailure(500, 'Failed', null)
    await list.refresh()
    expect(list).toMatchObject({ pendingState: 'failed', pending: [{ id: '0a1b2c3d' }] })
    waiting = { items: [] }
    await list.refresh()
    expect(list).toMatchObject({ pendingState: 'known', pending: [] })
  })

  it('says an older Hermes can’t, and keeps the list when a later read fails', async () => {
    const old = new MemoryList('ops', () => (async () => { throw new GatewayHTTPFailure(404, 'Not Found', { detail: 'Not Found' }) }) as unknown as GatewayHTTP)
    await old.refresh()
    expect(old.phase).toBe('unsupported')
    const { list, http } = gateway('Note')
    await list.refresh()
    http.mockRejectedValue(new GatewayHTTPFailure(500, 'Failed', null))
    await list.refresh()
    expect(list).toMatchObject({ phase: 'ready', entries: [{ text: 'Note' }] })
    expect(list.failure).not.toBeNull()
  })
})
