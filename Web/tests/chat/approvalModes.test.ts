/** When Hermes asks: read from the gateway, changed only by name, and shown only as the gateway says it is. */
import { describe, expect, it } from 'vitest'
import type { Contact } from '@/model/contact'
import { allowsMore, botName, chatApproval, notAsking, parseChatApproval, parseProfileApproval, profileApproval } from '@/model/chat/approvalModes'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

const forge = { id: 'forge', kind: 'agent', name: 'Forge' } as unknown as Contact

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A gateway that keeps what it's sent, unless `answer` says otherwise. */
function scripted(start: Record<string, unknown>, answer?: (method: string, params: Record<string, unknown>) => unknown) {
  const kept = { ...start }
  const sent: Array<{ method: string; params: Record<string, unknown> }> = []
  const thread = { sessionId: 'live-1' as string | null }
  const link = {
    async request(method: string, params: Record<string, unknown>) {
      sent.push({ method, params })
      const scriptedAnswer = await answer?.(method, params)
      if (scriptedAnswer instanceof Error) throw scriptedAnswer
      if (scriptedAnswer !== undefined) return scriptedAnswer
      if (method === 'config.set') kept[params.key as string] = params.value
      return { value: kept[params.key as string] }
    }
  }
  let listener: (event: unknown) => void = () => undefined
  const events = { on: (_: string, heard: typeof listener) => (listener = heard) }
  const model = { isDemo: false, onlineLink: link as unknown, existingThread: () => thread, threads: new Map([['forge', thread]]), contact: () => forge, events }
  /** The gateway's `session.info`, and the reads it leads to. */
  const info = async (payload: Record<string, unknown>, session_id = 'live-1') => {
    listener({ type: 'session.info', session_id, payload })
    await settle()
  }
  return { info, model: model as unknown as GatewayModel, raw: model, sent, kept, thread }
}

describe('reading the words', () => {
  it('takes the forms Hermes writes, and never guesses at others', () => {
    expect(['on', '1', true, 1].map(parseChatApproval)).toEqual(['on', 'on', 'on', 'on'])
    expect(['off', '0', false].map(parseChatApproval)).toEqual(['off', 'off', 'off'])
    expect([undefined, null, '', 'maybe'].map(parseChatApproval)).toEqual([null, null, null, null])
    // YAML reads a bare off as false.
    expect(['manual', 'Smart', 'off', false].map(parseProfileApproval)).toEqual(['manual', 'smart', 'off', 'off'])
    expect([undefined, true, 'auto'].map(parseProfileApproval)).toEqual([null, null, null])
  })

  it('knows which changes let more run', () => {
    expect(allowsMore('smart', 'manual')).toBe(true)
    expect(allowsMore('off', 'smart')).toBe(true)
    expect(allowsMore('manual', 'off')).toBe(false)
    expect(allowsMore('smart', 'off')).toBe(false)
    expect(allowsMore('smart', null)).toBe(true)
  })
})

describe('a chat’s setting', () => {
  it('only reads when shown, and names the chat, its profile and the value when changed', async () => {
    const { model, sent } = scripted({ yolo: '0' })
    const setting = chatApproval(model, forge)
    await setting.refresh()
    expect(setting.value).toBe('off')
    expect(sent).toEqual([{ method: 'config.get', params: { profile: 'forge', session_id: 'live-1', key: 'yolo' } }])

    expect(await setting.set('on')).toBe(true)
    // No scope: with one it could reach past this chat.
    expect(sent[1]).toEqual({ method: 'config.set', params: { profile: 'forge', session_id: 'live-1', key: 'yolo', value: 'on' } })
    expect(sent[2].method).toBe('config.get')
    expect(await setting.set('off')).toBe(true)
    expect(setting.value).toBe('off')
  })

  it('sends nothing without a session to name', async () => {
    const { model, sent, thread } = scripted({ yolo: 'off' })
    thread.sessionId = null
    const setting = chatApproval(model, forge)
    await setting.refresh()
    expect(await setting.set('on')).toBe(false)
    expect(sent).toEqual([])
    expect(setting.problem).not.toBeNull()
  })

  it('drops an answer about a session the chat has left, and reads the new one', async () => {
    const script = scripted({ yolo: 'off' }, (method) => {
      if (method === 'config.set') script.thread.sessionId = 'live-2'
      return undefined
    })
    const setting = chatApproval(script.model, forge)
    await setting.refresh()
    script.kept.yolo = 'off'
    expect(await setting.set('on')).toBe(false)
    expect(script.sent.at(-1)?.params.session_id).toBe('live-2')
  })
})

describe('a profile’s setting', () => {
  it('shows what the gateway kept, not what was asked for', async () => {
    const refused = scripted({ 'approvals.mode': 'manual' }, (method) => (method === 'config.set' ? new Error('Managed config') : undefined))
    const setting = profileApproval(refused.model, forge)
    await setting.refresh()
    expect(await setting.set('off')).toBe(false)
    expect(setting.value).toBe('manual')
    expect(setting.problem).toContain('Managed config')

    const ignored = scripted({ 'approvals.mode': 'manual' }, (method) => (method === 'config.set' ? {} : undefined))
    const other = profileApproval(ignored.model, forge)
    expect(await other.set('smart')).toBe(false)
    expect(other.value).toBe('manual')
  })

  it('takes a change whose answer was lost, once the gateway says it has it', async () => {
    const script = scripted({ 'approvals.mode': 'off' }, (method, params) => {
      if (method !== 'config.set') return undefined
      script.kept['approvals.mode'] = params.value
      return new Error('request timed out')
    })
    const setting = profileApproval(script.model, forge)
    expect(await setting.set('manual')).toBe(true)
    expect(setting.problem).toBeNull()
  })

  it('shows neither when a change can’t be checked', async () => {
    let broken = false
    const { model } = scripted({ 'approvals.mode': 'manual' }, () => (broken ? new Error('closed') : undefined))
    const setting = profileApproval(model, forge)
    await setting.refresh()
    broken = true
    expect(await setting.set('smart')).toBe(false)
    expect(setting.value).toBeNull()
    expect(setting.phase).toBe('failed')
  })

  it('says a gateway without the setting has none, and keeps what it knew through a failed read', async () => {
    const old = profileApproval(scripted({}, () => new Error('unknown config key: approvals.mode')).model, forge)
    await old.refresh()
    expect(old.phase).toBe('unavailable')

    let broken = false
    const { model } = scripted({ 'approvals.mode': 'smart' }, () => (broken ? new Error('closed') : undefined))
    const setting = profileApproval(model, forge)
    await setting.refresh()
    broken = true
    await setting.refresh()
    expect([setting.value, setting.phase]).toEqual(['smart', 'ready'])
  })

  it('isn’t a chat’s, and asks nothing offline', async () => {
    const { model, raw, sent } = scripted({ 'approvals.mode': 'manual' })
    await profileApproval(model, forge).refresh()
    expect(sent[0].params).toEqual({ profile: 'forge', key: 'approvals.mode' })
    raw.onlineLink = null
    expect(await profileApproval(model, forge).set('off')).toBe(false)
    expect(sent).toHaveLength(1)
  })
})

describe('saying a chat isn’t asking', () => {
  it('names a session’s Bot, not the session', () => {
    const contact = (id: string, name: string, profile: string) => ({ id, name, kind: 'agent', details: { profile } }) as unknown as Contact
    const model = { contacts: [contact('bot-1', 'Forge', 'forge')] } as unknown as GatewayModel
    expect(botName(model, contact('session:1', 'Session', 'forge'))).toBe('Forge')
    expect(botName(model, contact('session:2', 'Session', 'gone'))).toBe('The Bot')
  })

  it('reads each once a connection, and again only when session.info has news', async () => {
    const { model, sent, kept, info } = scripted({ yolo: '0', 'approvals.mode': 'manual' })
    const [chat, profile] = [chatApproval(model, forge), profileApproval(model, forge)]
    for (let look = 0; look < 5; look++) for (const setting of [chat, profile]) setting.ensure(1)
    await settle()
    expect(sent).toHaveLength(2)
    for (let turn = 0; turn < 5; turn++) await info({ yolo: false, approval_mode: 'manual', model: 'm' })
    await info({ yolo: true, approval_mode: 'off' }, 'another-session')
    await info({ model: 'm' })
    expect(sent).toHaveLength(2)

    // Turned on from another app: one read, however often it's said.
    kept.yolo = '1'
    for (let turn = 0; turn < 3; turn++) await info({ yolo: true, approval_mode: 'manual' })
    expect(sent).toHaveLength(3)
    expect(notAsking(chat, profile, 'live-1')).toBe('chat')

    chat.ensure(2)
    await settle()
    expect(sent).toHaveLength(4)
  })

  it('names the profile first, and never carries one session’s setting to the next', async () => {
    const { model } = scripted({ yolo: '1', 'approvals.mode': 'smart' })
    const [chat, profile] = [chatApproval(model, forge), profileApproval(model, forge)]
    expect(notAsking(chat, profile, 'live-1')).toBeNull()
    await Promise.all([chat.refresh(), profile.refresh()])
    expect(notAsking(chat, profile, 'live-1')).toBe('chat')
    expect(notAsking(chat, profile, 'live-2')).toBeNull()
    // Offline there's no session, and what was last known stays.
    expect(notAsking(chat, profile, null)).toBe('chat')
    await profile.set('off')
    expect(notAsking(chat, profile, 'live-2')).toBe('profile')
  })

  it('says it may not be asking when the link goes mid-change, until it can look again', async () => {
    let drops = false
    const script = scripted({ yolo: '0', 'approvals.mode': 'manual' }, (method) => {
      if (drops && method === 'config.get') {
        script.raw.onlineLink = null
        return new Error('closed')
      }
      return undefined
    })
    const link = script.raw.onlineLink
    const [chat, profile] = [chatApproval(script.model, forge), profileApproval(script.model, forge)]
    await chat.refresh()
    drops = true
    expect(await chat.set('on')).toBe(false)
    expect(chat.value).toBeNull()
    expect(notAsking(chat, profile, null)).toBe('unsure')

    drops = false
    script.raw.onlineLink = link
    chat.ensure(2)
    await settle()
    expect([chat.value, chat.problem, notAsking(chat, profile, 'live-1')]).toEqual(['on', null, 'chat'])
  })
})
