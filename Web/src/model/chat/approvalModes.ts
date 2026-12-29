/**
 * Whether Hermes asks before it runs something risky: for one chat (`config.set` of `yolo` with its
 * session, which leaves every other chat alone) and for a whole profile (`approvals.mode`).
 *
 * Nothing here changes either unless you choose it. A change always names its value, since `yolo`
 * without one toggles, and is read back before the page shows it: what the gateway says it does is
 * what's shown, never what was asked for.
 *
 * A chat on screen reads each once a connection. After that the gateway's own `session.info`, which
 * it sends anyway, says when one may have changed, and only then is it read again.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { describeError, errorWords } from '@/gateway/errors'
import { field } from '@/gateway/json'
import type { RPC } from '@/gateway/rpc'
import { profileOf, type Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { Observable } from '@/model/observable'

/** `on` runs without asking. */
export type ChatApproval = 'on' | 'off'
export type ProfileApproval = 'manual' | 'smart' | 'off'

/** Hermes says it in words, 1 or 0, or a boolean. Anything else is `null`: not known, never "it asks". */
export function parseChatApproval(value: unknown): ChatApproval | null {
  const word = String(value).trim().toLowerCase()
  if (['on', '1', 'true'].includes(word)) return 'on'
  if (['off', '0', 'false'].includes(word)) return 'off'
  return null
}

/** A bare `off` in YAML reads as false. */
export function parseProfileApproval(value: unknown): ProfileApproval | null {
  const word = value === false ? 'off' : String(value).trim().toLowerCase()
  return word === 'manual' || word === 'smart' || word === 'off' ? word : null
}

/** How much runs without you, so a change that lets more through can ask first. */
const reach: Record<ProfileApproval, number> = { manual: 0, smart: 1, off: 2 }

export function allowsMore(next: ProfileApproval, now: ProfileApproval | null): boolean {
  return reach[next] > (now === null ? 0 : reach[now])
}

/** Where a setting lives now. `id` tells one session from the next, so an old one's answer is dropped. */
interface Place {
  rpc: RPC
  id: string
  params: Record<string, unknown>
}

/** `unavailable`: this gateway has no such setting, or answers it in a way this page can't read. */
export type SettingPhase = 'loading' | 'ready' | 'failed' | 'unavailable'

const isUnknownSetting = (error: unknown) => field(error, 'code') === -32601 || (error instanceof Error && /unknown (config )?key|unknown method|method not found|unsupported/i.test(error.message))

export class ApprovalSetting<Value extends string> extends Observable {
  /** What the gateway last said, or `null` when that isn't known. */
  value: Value | null = null
  phase: SettingPhase = 'loading'
  failure: string | null = null
  /** The last change that didn't take, in words. */
  problem: string | null = null
  isBusy = false
  /** A change was sent and nothing says whether it took, so the Bot may not be asking. */
  isUnsure = false
  /** The connection and place last read, and what `session.info` last said there. */
  private seen: string | null = null
  private hinted: Value | null = null
  private placeId: string | null = null
  private revision = 0

  constructor(
    private readonly key: string,
    private readonly parse: (value: unknown) => Value | null,
    private readonly place: () => Place | null,
    /** The demo keeps its choice in memory, from this one. */
    private readonly demoValue: Value | null = null
  ) {
    super()
    if (demoValue !== null) {
      this.value = demoValue
      this.phase = 'ready'
    }
  }

  /** Whether what's here is about `id`. */
  isAbout(id: string): boolean {
    return this.demoValue !== null || this.placeId === id
  }

  /** Reads it unless this connection already has. */
  ensure(connection: number) {
    const place = this.demoValue === null ? this.place() : null
    if (!place) return
    const key = `${connection}\n${place.id}`
    if (key === this.seen) return
    this.seen = key
    void this.refresh()
  }

  /** What a `session.info` said: a reason to read again when it's news, never the value itself. */
  hint(said: unknown) {
    const value = this.parse(said)
    if (value === null || value === this.hinted) return
    this.hinted = value
    if (value !== this.value) void this.refresh()
  }

  async refresh(): Promise<void> {
    if (this.demoValue !== null || this.isBusy) return
    const place = this.place()
    if (!place) return
    this.enter(place)
    const revision = ++this.revision
    try {
      const read = await this.read(place)
      if (revision !== this.revision || this.hasMoved(place)) return
      this.take(read)
    } catch (error) {
      if (revision !== this.revision || this.hasMoved(place)) return
      this.fail(error)
    }
    this.changed()
  }

  /** Asks for `value`, then reads what the gateway has. Returns whether that's what was asked for. */
  async set(value: Value): Promise<boolean> {
    if (this.isBusy) return false
    this.problem = null
    if (this.demoValue !== null) {
      this.value = value
      this.changed()
      return true
    }
    const place = this.place()
    if (!place) {
      this.problem = errorWords.notConnected
      this.changed()
      return false
    }
    this.enter(place)
    this.revision++
    this.isBusy = true
    this.changed()
    let refusal: unknown = null
    try {
      await place.rpc.request('config.set', { ...place.params, key: this.key, value })
    } catch (error) {
      // It may have gone through all the same (a slow answer), so the read below decides.
      refusal = error
    }
    try {
      const read = await this.read(place)
      if (this.hasMoved(place)) return false
      this.take(read)
      if (this.value === value) return true
      this.problem = refusal ? `It wasn’t changed: ${describeError(refusal)}` : 'The gateway didn’t keep this change.'
      return false
    } catch (error) {
      if (this.hasMoved(place)) return false
      // Not known either way, so neither is shown as chosen.
      this.value = null
      this.fail(error)
      this.isUnsure = true
      this.problem = 'Couldn’t check whether this changed. Try again to see what the gateway has.'
      return false
    } finally {
      this.isBusy = false
      this.changed()
      // The chat moved to another session meanwhile, whose own read was turned away while this ran.
      if (this.hasMoved(place)) void this.refresh()
    }
  }

  private async read(place: Place): Promise<unknown> {
    return field(await place.rpc.request('config.get', { ...place.params, key: this.key }), 'value')
  }

  /** Another session is there now. No place at all is only a lost link: what was sent may still have been taken. */
  private hasMoved(place: Place): boolean {
    const now = this.place()
    return now !== null && now.id !== place.id
  }

  /** Another session in the same chat starts from nothing known. */
  private enter(place: Place) {
    if (this.placeId === place.id) return
    this.placeId = place.id
    this.value = null
    this.phase = 'loading'
    this.failure = null
    this.problem = null
    this.isUnsure = false
    this.hinted = null
    this.changed()
  }

  private take(read: unknown) {
    // “Couldn't check” is over.
    if (this.isUnsure) this.problem = null
    this.isUnsure = false
    this.value = this.parse(read)
    this.phase = this.value === null ? 'unavailable' : 'ready'
    this.failure = null
  }

  private fail(error: unknown) {
    // The next word from the gateway, or the next look, tries again.
    this.seen = null
    this.hinted = null
    if (isUnknownSetting(error)) {
      this.value = null
      this.phase = 'unavailable'
      return
    }
    this.failure = describeError(error)
    // What was known stays through a read that failed.
    if (this.value === null) this.phase = 'failed'
  }
}

interface GatewaySettings {
  chats: Map<string, ApprovalSetting<ChatApproval>>
  profiles: Map<string, ApprovalSetting<ProfileApproval>>
}

const settings = new WeakMap<GatewayModel, GatewaySettings>()

function settingsOf(model: GatewayModel): GatewaySettings {
  let found = settings.get(model)
  if (!found) {
    const made: GatewaySettings = { chats: new Map(), profiles: new Map() }
    settings.set(model, (found = made))
    if (!model.isDemo) model.events.on('event', (event) => heard(model, made, event))
  }
  return found
}

/** `session.info` says both for its session. Only settings something has shown are read again. */
function heard(model: GatewayModel, { chats, profiles }: GatewaySettings, event: GatewayEvent) {
  if (event.type !== 'session.info' || !event.session_id) return
  for (const [id, thread] of model.threads) {
    if (thread.sessionId !== event.session_id) continue
    const contact = model.contact(id)
    if (!contact) return
    const profile = profileOf(contact)
    chats.get(chatKey(profile, id))?.hint(field(event.payload, 'yolo'))
    profiles.get(profile)?.hint(field(event.payload, 'approval_mode'))
    return
  }
}

const chatKey = (profile: string, id: string) => `${profile}\n${id}`

/** Why a chat isn't asking: its own setting, or its profile's. `unsure` when a change couldn't be checked. */
export type NotAsking = 'chat' | 'profile' | 'unsure'

/** `null` while it asks, and while nothing says it doesn't. A lost link keeps what was last known. */
export function notAsking(chat: ApprovalSetting<ChatApproval>, profile: ApprovalSetting<ProfileApproval>, session: string | null): NotAsking | null {
  const isAboutChat = session === null || chat.isAbout(session)
  if (profile.value === 'off') return 'profile'
  if (isAboutChat && chat.value === 'on') return 'chat'
  return profile.isUnsure || (isAboutChat && chat.isUnsure) ? 'unsure' : null
}

/** The Bot whose profile `contact` runs on. A session's own contact is only called “Session”, and its profile's setting covers the whole Bot. */
export function botName(model: GatewayModel, contact: Contact): string {
  if (model.contacts.includes(contact)) return contact.name
  const profile = profileOf(contact)
  return model.contacts.find((item) => item.kind === 'agent' && profileOf(item) === profile)?.name ?? 'The Bot'
}

/** Whether `contact`'s chat on `model` runs things without asking. */
export function chatApproval(model: GatewayModel, contact: Contact): ApprovalSetting<ChatApproval> {
  const { chats } = settingsOf(model)
  const profile = profileOf(contact)
  const key = chatKey(profile, contact.id)
  let setting = chats.get(key)
  if (!setting) {
    const place = () => {
      const rpc = model.onlineLink
      const session = model.existingThread(contact.id)?.sessionId
      return rpc && session ? { rpc, id: session, params: { profile, session_id: session } } : null
    }
    setting = new ApprovalSetting('yolo', parseChatApproval, place, model.isDemo ? 'off' : null)
    chats.set(key, setting)
  }
  return setting
}

/** When `contact`'s profile on `model` asks, in every chat that doesn't say otherwise. */
export function profileApproval(model: GatewayModel, contact: Contact): ApprovalSetting<ProfileApproval> {
  const { profiles } = settingsOf(model)
  const profile = profileOf(contact)
  let setting = profiles.get(profile)
  if (!setting) {
    const place = () => (model.onlineLink ? { rpc: model.onlineLink, id: profile, params: { profile } } : null)
    setting = new ApprovalSetting('approvals.mode', parseProfileApproval, place, model.isDemo ? 'manual' : null)
    profiles.set(profile, setting)
  }
  return setting
}
