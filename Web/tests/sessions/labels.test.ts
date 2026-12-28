// @vitest-environment jsdom
/** What this browser calls a Bot's sessions: names, pins and archived marks, per gateway. */
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { local } from '@/lib/storage'
import { sessionLabels, sessionLabelsKey } from '@/model/chat/sessionLabels'
import { attachFeatures } from '@/model/gateway/attachments'
import { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import { OfflineCache } from '@/model/offline/OfflineCache'
import { FakeLink, fakeSharedStore } from '../model/fakes'

const cache = new OfflineCache('session-labels-test')

function gateway(id = 'gw-1', isDemo = false) {
  return new GatewayModel({
    summary: { id, name: 'Work', address: 'https://hermes.example.com', signedIn: true },
    isDemo,
    makeLink: () => new FakeLink(),
    http: null,
    cache,
    sharedStore: fakeSharedStore()
  })
}

const stored = (id = 'gw-1') => local.getJSON<unknown>(sessionLabelsKey(id), null)

beforeEach(() => window.localStorage.clear())

describe('session labels', () => {
  it('merges changes, tidies the name and is there on the next visit', () => {
    const model = gateway()
    const labels = sessionLabels(model)
    expect(sessionLabels(model)).toBe(labels)
    expect(labels.get('scout', 's1')).toEqual({})

    labels.set('scout', 's1', { name: '  Launch \n plan ' })
    labels.set('scout', 's1', { pinned: true })

    const next = sessionLabels(gateway())
    expect(next.get('scout', 's1')).toEqual({ name: 'Launch plan', pinned: true })
    expect(next.get('default', 's1')).toEqual({})
    expect(sessionLabels(gateway('gw-2')).get('scout', 's1')).toEqual({})
  })

  it('clears one part, then leaves nothing behind once all are cleared', () => {
    const labels = sessionLabels(gateway())
    labels.set('scout', 's1', { name: 'Plan', pinned: true, archived: true })
    labels.set('scout', 's1', { name: undefined, archived: false })
    expect(labels.get('scout', 's1')).toEqual({ pinned: true })
    labels.reset('scout', 's1')
    expect(labels.get('scout', 's1')).toEqual({})
    expect(stored()).toBeNull()
  })

  it('tells views about a change, and only a change', () => {
    const labels = sessionLabels(gateway())
    const listener = vi.fn()
    labels.subscribe(listener)
    labels.set('scout', 's1', { name: 'Plan' })
    labels.set('scout', 's1', { name: ' Plan ', pinned: false })
    labels.reset('scout', 'other')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('keeps only labels, whatever is passed or stored', () => {
    local.setJSON(sessionLabelsKey('gw-1'), {
      scout: { s1: { name: 7, pinned: 'yes', archived: true, text: 'hello' }, s2: null, s3: { name: ' ' } },
      default: ['x'],
      other: null
    })
    const labels = sessionLabels(gateway())
    expect(labels.get('scout', 's1')).toEqual({ archived: true })
    expect(labels.get('scout', 's3')).toEqual({})
    labels.set('scout', 's2', { pinned: true, text: 'hello' } as never)
    expect(stored()).toEqual({ scout: { s1: { archived: true }, s2: { pinned: true } } })
  })

  it.each(['{broken', '[]', '"text"', 'null'])('starts empty from %s', (raw) => {
    local.set(sessionLabelsKey('gw-1'), raw)
    expect(sessionLabels(gateway()).get('scout', 's1')).toEqual({})
  })

  it('follows a renamed Bot and forgets one that’s gone', () => {
    const model = gateway()
    const labels = sessionLabels(model)
    labels.set('scout', 's1', { name: 'Plan' })
    model.events.emit('agentMoved', { from: 'scout', to: 'ranger' })
    expect(labels.get('scout', 's1')).toEqual({})
    expect(labels.get('ranger', 's1')).toEqual({ name: 'Plan' })
    model.events.emit('agentForgotten', 'ranger')
    expect(stored()).toBeNull()
  })

  it('follows a Bot renamed before any sessions screen opens', () => {
    local.setJSON(sessionLabelsKey('gw-1'), { scout: { s1: { name: 'Plan' } } })
    const model = gateway()
    attachFeatures(model)
    model.events.emit('agentMoved', { from: 'scout', to: 'ranger' })
    expect(stored()).toEqual({ ranger: { s1: { name: 'Plan' } } })
  })

  it('signing out deletes that gateway’s labels, and an open page doesn’t bring them back', async () => {
    const labels = sessionLabels(gateway())
    const other = sessionLabels(gateway('gw-2'))
    labels.set('scout', 's1', { name: 'Plan' })
    other.set('scout', 's1', { name: 'Home' })

    await GatewayStore.wipe('gw-1', cache)

    expect(labels.get('scout', 's1')).toEqual({})
    expect(stored()).toBeNull()
    expect(other.get('scout', 's1')).toEqual({ name: 'Home' })
    labels.set('scout', 's2', { pinned: true })
    expect(stored()).toEqual({ scout: { s2: { pinned: true } } })
  })

  it('the demo keeps them only while the page is open', () => {
    const labels = sessionLabels(gateway('demo', true))
    labels.set('scout', 's1', { name: 'Plan' })
    expect(labels.get('scout', 's1')).toEqual({ name: 'Plan' })
    expect(stored('demo')).toBeNull()
    expect(sessionLabels(gateway('demo', true)).get('scout', 's1')).toEqual({})
  })
})
