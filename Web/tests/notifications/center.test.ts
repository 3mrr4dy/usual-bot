/**
 * Port of UsualTests/AgentNotificationsTests.swift's `heard` and `clear` cases, on the demo app:
 * the page's own alerts, in the tab or as the browser's notification, and taking them down.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppInfo } from '@shared/api'
import { createDemoApp } from '@/demo'
import type { AgentAlert } from '@/model/chat/cachedThread'
import { workspaceOf } from '@/model/chat/workspace'
import { makeContact } from '@/model/contact'
import { memoryStore, NotificationChoices } from '@/model/notifications/choices'
import { NotificationCenter } from '@/model/notifications/center'
import { alertsOf } from '@/model/notifications/alertRules'
import type { PushPlatform } from '@/model/notifications/platform'
import type { NotificationShelf, ShownNotification } from '@/model/notifications/shelf'

const info: AppInfo = { build: { version: '1.0', build: 0, commit: 'test' }, demo: true, gateways: [], allowedGateways: [] }

function setUp() {
  const app = createDemoApp(info, new URLSearchParams())
  app.start()
  const posted: Array<{ title: string; body: string; tag: string; silent: boolean; data: ShownNotification['data'] }> = []
  const showing: ShownNotification[] = []
  const shelf: NotificationShelf = {
    show: async (title, options) => {
      posted.push({ title, ...options })
      const notification: ShownNotification = { tag: options.tag, data: options.data, close: () => showing.splice(showing.indexOf(notification), 1) }
      showing.push(notification)
    },
    shown: async () => [...showing],
    remember: async () => undefined
  }
  const platform: PushPlatform = {
    support: () => 'ready',
    permission: () => 'granted',
    requestPermission: async () => 'granted',
    subscribe: async () => ({ endpoint: 'https://push.example.com/x', keys: {} }),
    unsubscribe: async () => undefined,
    deviceName: () => 'Chrome on Mac'
  }
  const choices = new NotificationChoices(memoryStore())
  const center = new NotificationCenter(app, { choices, platform, shelf, presenceSender: () => ({ send: async () => undefined }) })
  center.start()
  const inTab: string[] = []
  center.events.on('inTab', ({ words }) => inTab.push(words.title))
  const model = app.active!
  const say = (contactId: string, alert: AgentAlert) => model.events.emit('alert', { contact: model.contact(contactId)!, alert })
  return { app, center, choices, model, posted, showing, inTab, say }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('NotificationCenter', () => {
  it('says it in the tab while the page shows', async () => {
    const { inTab, posted, say } = setUp()
    say('forge', { id: '1', kind: 'needsYou', preview: 'Can I deploy?' })
    await settle()
    expect(inTab).toEqual(['Forge needs you'])
    expect(posted).toEqual([])
  })

  it('posts the browser’s notification while the page is hidden, naming the gateway with two', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden', querySelector: () => null })
    const { posted, choices, say } = setUp()
    choices.set('sound', false)
    say('scribe', { id: '2', kind: 'message', preview: 'Draft ready.' })
    await settle()
    expect(posted).toEqual([{ title: 'Scribe', body: 'Work · Draft ready.', tag: 'demo-work/scribe', silent: true, data: { gateway: 'demo-work', chat: 'scribe', kind: 'message', alertId: '2' } }])
  })

  it('stays quiet about a muted chat and a kind turned off', async () => {
    const { inTab, choices, model, say } = setUp()
    await alertsOf(model).mute('forge', 'untilTurnedOn')
    choices.set('tasks', false)
    say('forge', { id: '3', kind: 'message', preview: 'Hi' })
    say('scribe', { id: '4', kind: 'taskFinished', preview: 'Done' })
    await settle()
    expect(inTab).toEqual([])
  })

  it('takes a withdrawn request and a read chat’s notifications down', async () => {
    vi.stubGlobal('document', { visibilityState: 'hidden', querySelector: () => null })
    const { app, model, showing, say } = setUp()
    say('forge', { id: '5', kind: 'needsYou', preview: 'Allow?' })
    say('scribe', { id: '6', kind: 'message', preview: 'Hello' })
    await settle()
    expect(showing).toHaveLength(2)
    model.events.emit('alertWithdrawn', '5')
    await settle()
    expect(showing.map((item) => item.tag)).toEqual(['demo-work/scribe'])
    app.events.emit('alertsCleared', { gatewayId: model.id, contactId: 'scribe' })
    await settle()
    expect(showing).toEqual([])
  })

  describe('Sessions', () => {
    /** A Session of Forge's, as opening it makes one, with a title the list gave it. */
    function withSession() {
      const made = setUp()
      const { model } = made
      model.sessionContacts.set('session:s1', makeContact({ id: 'session:s1', name: 'Session', chatId: 's1', details: { profile: 'forge' } }))
      const listed = vi.spyOn(workspaceOf(model), 'rows', 'get').mockReturnValue([{ id: 's1', storedId: 's1', title: 'Fix the login bug', preview: '', updatedAt: 0, pinned: false, archived: false, running: false, profile: 'forge' }])
      const opens: string[] = []
      made.center.events.on('inTab', ({ contact }) => opens.push(contact.id))
      return { ...made, listed, opens }
    }

    it('says which Session replied, and opens that one', async () => {
      const { model, inTab, opens } = withSession()
      model.heard({ id: 's', kind: 'message', preview: 'Fixed.' }, 'session:s1')
      await settle()
      expect(inTab).toEqual(['Fix the login bug'])
      expect(opens).toEqual(['session:s1'])
    })

    it('keeps its title out with previews off, and tags it apart from its Bot', async () => {
      vi.stubGlobal('document', { visibilityState: 'hidden', querySelector: () => null })
      const { model, choices, posted } = withSession()
      choices.set('previews', false)
      model.heard({ id: 's', kind: 'message', preview: 'Fixed.' }, 'session:s1')
      await settle()
      expect(posted).toEqual([expect.objectContaining({ title: 'Session', body: expect.not.stringContaining('Fixed'), tag: 'demo-work/session:s1' })])
    })

    it('is quiet while its Bot is muted', async () => {
      const { model, inTab } = withSession()
      await alertsOf(model).mute('forge', 'untilTurnedOn')
      model.heard({ id: 's', kind: 'message', preview: 'Fixed.' }, 'session:s1')
      await settle()
      expect(inTab).toEqual([])
    })
  })

  it('shows this browser signed up in the demo, without sending anything', () => {
    const { center } = setUp()
    expect(center.device?.status).toBe('connected')
    expect(center.device?.isDemo).toBe(true)
  })
})
