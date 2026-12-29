import { describe, expect, it, vi } from 'vitest'
import { addSkillRequest } from '@/features/skills/HubSkills'
import { findSettings } from '@/features/settings/settingsIndex'
import type { GatewayHTTP } from '@/gateway/http'
import type { RPC } from '@/gateway/rpc'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { hubSkills, SkillHub, skillHub } from '@/model/skills/SkillHub'
import { SkillList } from '@/model/skills/SkillList'

type Answer = (params: Record<string, unknown>) => unknown
const hubWith = (answer: Answer) => new SkillHub('ops', () => ({ request: async (_: string, params: Record<string, unknown>) => answer(params) }) as unknown as RPC)

describe('the skills hub', () => {
  it('uses the HTTP hub search with the chosen profile and preserves the source and identifier', async () => {
    const request = vi.fn(() => Promise.reject(new Error('unsupported skill formatter')))
    const http = vi.fn(async () => ({ results: [{ name: 'markdown', identifier: 'docs/markdown', source: 'official', trust_level: 'builtin' }] }))
    const hub = new SkillHub('ledger', () => ({ request }) as unknown as RPC, false, http as GatewayHTTP)
    await hub.look('markdown & نص')
    expect(http).toHaveBeenCalledWith('/api/skills/hub/search?profile=ledger&q=markdown%20%26%20%D9%86%D8%B5&limit=20')
    expect(hub.items[0]).toMatchObject({ identifier: 'docs/markdown', source: 'official', trust: 'builtin' })
    expect(request).not.toHaveBeenCalled()
  })

  it('keeps named rows once each, told apart by what Hermes installs them by', () => {
    expect(hubSkills([{ name: 'a', identifier: 'x/a' }, { name: 'a', identifier: 'y/a' }, { name: 'a', identifier: 'x/a' }, {}, null])).toHaveLength(2)
  })

  it('browses by page for the profile, and keeps the list when the next page fails', async () => {
    const asked: Array<Record<string, unknown>> = []
    const hub = hubWith((params) => {
      asked.push(params)
      if (params.page === 3) throw new Error('No answer')
      return { items: [{ name: `skill-${String(params.page)}` }], total_pages: 3 }
    })
    await hub.look()
    await hub.more()
    await hub.more()
    expect(asked[0]).toEqual({ action: 'browse', page: 1, profile: 'ops' })
    expect(hub.items.map((item) => item.name)).toEqual(['skill-1', 'skill-2'])
    expect(hub).toMatchObject({ phase: 'ready', hasMore: true, loadingMore: false, problem: 'No answer' })
  })

  it('shows the latest search, whichever answers last', async () => {
    let answerFirst = (_: unknown) => {}
    const hub = hubWith(({ query }) => (query === 'old' ? new Promise((resolve) => (answerFirst = resolve)) : { results: [{ name: 'new' }] }))
    const first = hub.look('old')
    await hub.look('new')
    answerFirst({ results: [{ name: 'old' }] })
    await first
    expect(hub.items.map((item) => item.name)).toEqual(['new'])
  })

  describe('when its search is slow or fails', () => {
    const rows = [
      { name: 'meeting-notes', description: 'Decisions from a call', source: 'official', identifier: 'hub/meeting-notes' },
      { name: 'arabic-editor', description: 'مراجعة النصوص العربية', source: 'community', identifier: 'hub/arabic-editor' }
    ]
    const names = (hub: SkillHub) => hub.items.map((item) => item.name)

    it('shows what was browsed that matches at once, and the rest when it comes, each once', async () => {
      let answerSearch = (_: unknown) => {}
      const hub = hubWith(({ action }) => (action === 'browse' ? { items: rows } : new Promise((resolve) => (answerSearch = resolve))))
      await hub.look()
      const search = hub.look('notes')
      expect(names(hub)).toEqual(['meeting-notes'])
      expect(hub.phase).toBe('loading')
      answerSearch({ results: [{ name: 'meeting-notes', source: 'official' }, { name: 'meeting-notes', source: 'other' }, { name: 'field-notes' }] })
      await search
      expect(names(hub)).toEqual(['meeting-notes', 'meeting-notes', 'field-notes'])
      expect(hub.items[0]!.identifier).toBe('hub/meeting-notes')
      expect(hub.phase).toBe('ready')
    })

    it('keeps the matches it has on a failure, says so, and finishes on a retry', async () => {
      let fails = true
      const hub = hubWith(({ action }) => {
        if (action === 'browse') return { items: rows }
        if (fails) throw new Error('Search failed')
        return { results: [{ name: 'field-notes' }] }
      })
      await hub.look()
      await hub.look('النصوص')
      expect(names(hub)).toEqual(['arabic-editor'])
      expect(hub).toMatchObject({ phase: 'failed', failure: 'Search failed' })
      // Nothing here matches, but nobody knows about the rest: not `ready`, which reads as no matches.
      await hub.look('field')
      expect(hub).toMatchObject({ phase: 'failed', items: [] })
      fails = false
      await hub.look('field')
      expect(names(hub)).toEqual(['field-notes'])
      await hub.look('')
      expect(hub).toMatchObject({ phase: 'ready', failure: null })
      expect(names(hub)).toEqual(['meeting-notes', 'arabic-editor'])
    })

    it('keeps a first page that comes after the search began', async () => {
      let answerBrowse = (_: unknown) => {}
      const hub = hubWith(({ action }) => {
        if (action === 'browse') return new Promise((resolve) => (answerBrowse = resolve))
        throw new Error('Search failed')
      })
      const browse = hub.look()
      await hub.look('notes')
      answerBrowse({ items: rows })
      await browse
      expect(hub.phase).toBe('failed')
      expect(names(hub)).toEqual(['meeting-notes'])
    })

    it('keeps one profile’s skills out of another’s', async () => {
      const gateway = {
        isDemo: false,
        onlineLink: {
          request: async (_: string, { action, profile }: Record<string, unknown>) => {
            if (action === 'search') throw new Error('Search failed')
            return { items: [{ name: `${String(profile)}-notes` }] }
          }
        }
      } as unknown as GatewayModel
      const [ops, forge] = ['ops', 'forge'].map((id) => skillHub(gateway, { id, kind: 'agent', name: id } as Contact)) as [SkillHub, SkillHub]
      await Promise.all([ops.look(), forge.look()])
      await Promise.all([ops.look('notes'), forge.look('notes')])
      expect(names(ops)).toEqual(['ops-notes'])
      expect(names(forge)).toEqual(['forge-notes'])
    })
  })

  it('names the profile and asks for a read before adding', () => {
    expect(addSkillRequest({ name: 'notes', identifier: 'hub/notes' }, 'Ops', 'ops')).toMatch(/“notes” \(hub\/notes\).*profile “ops”.*Read it first/)
  })
})

it('keeps a switch when a list read before it arrives after', async () => {
  let answerList = (_: unknown) => {}
  let reads = 0
  const row = { name: 'notes', enabled: true }
  const http = vi.fn((_: string, options?: { method?: string }) => {
    if (options?.method === 'PUT') return Promise.resolve({})
    return ++reads === 1 ? Promise.resolve([row]) : new Promise((resolve) => (answerList = resolve))
  }) as unknown as GatewayHTTP
  const list = new SkillList('ops', () => http)
  await list.refresh()
  const stale = list.refresh()
  list.setEnabled(false, list.skills[0]!)
  await vi.waitFor(() => expect(list.saving.size).toBe(0))
  answerList([row])
  await stale
  expect(list.skills[0]!.enabled).toBe(false)
})

it('finds Skills in Settings in Arabic', () => {
  expect(findSettings('مهارات', false).map((entry) => entry.page)).toContain('skills')
})
