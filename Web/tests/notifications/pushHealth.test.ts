/** What Settings › Notifications can say for certain: how far a test got, choices still to send, and what blocks a browser. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { unblockWords } from '@/features/notifications/pushWords'
import type { GatewayHTTP } from '@/gateway/http'
import { memoryStore, NotificationChoices } from '@/model/notifications/choices'
import type { PushPlatform, PushSupport } from '@/model/notifications/platform'
import { PushDevice } from '@/model/notifications/PushDevice'
import { PluginStatus } from '@/model/plugin'

async function setUp({ support = 'ready' as PushSupport, installed = true } = {}) {
  const sent: Array<{ method: string; path: string; body: unknown }> = []
  const devices: Array<Record<string, unknown>> = []
  const net = { online: true, fails: false, onTest: () => {} }
  const http: GatewayHTTP = async <T,>(path: string, init: { method?: string; body?: unknown } = {}) => {
    const method = init.method ?? 'GET'
    sent.push({ method, path, body: init.body })
    if (net.fails) throw new Error('down')
    if (path.endsWith('/settings')) return { devices, version: '0.23.1' } as T
    if (path.endsWith('/web-push')) return { key: 'BKey' } as T
    if (path.endsWith('/test')) net.onTest()
    return {} as T
  }
  const plugin = new PluginStatus()
  if (installed) await plugin.refresh(http)
  const platform: PushPlatform = {
    support: () => support,
    permission: () => 'granted',
    requestPermission: vi.fn(async () => 'granted' as const),
    subscribe: async () => ({ endpoint: 'https://push.example.com/x', keys: {} }),
    unsubscribe: async () => undefined,
    deviceName: () => 'Chrome on Mac'
  }
  const choices = new NotificationChoices(memoryStore())
  const device = new PushDevice({ gatewayId: 'gw', plugin, http: () => (net.online ? http : null), choices, platform })
  await device.refresh()
  sent.length = 0
  return { device, choices, plugin, platform, net, sent, devices, http }
}

afterEach(() => vi.useRealTimers())

describe('a test push', () => {
  it('counts as arrived only once this browser got it', async () => {
    const { device } = await setUp()
    await device.sendTest()
    expect(device.test).toBe('sent')
    device.testArrived()
    expect(device.test).toBe('arrived')
  })

  it('may arrive before the gateway answers', async () => {
    const { device, net } = await setUp()
    net.onTest = () => device.testArrived()
    await device.sendTest()
    expect(device.test).toBe('arrived')
  })

  it('says when it hasn’t come, and still takes one that comes late', async () => {
    const { device } = await setUp()
    vi.useFakeTimers()
    await device.sendTest()
    vi.advanceTimersByTime(20_000)
    expect(device.test).toBe('late')
    device.testArrived()
    expect(device.test).toBe('arrived')
  })

  it('claims nothing when the gateway couldn’t send it, or another tab asked', async () => {
    const { device, net } = await setUp()
    net.fails = true
    await expect(device.sendTest()).rejects.toThrow('down')
    device.testArrived()
    expect(device.test).toBeNull()
  })
})

describe('choices', () => {
  it('says the gateway still shows previews when turning them off couldn’t reach it, and sends it once it can', async () => {
    const { device, choices, plugin, net, sent, devices, http } = await setUp()
    net.online = false
    choices.set('previews', false)
    await device.saveChoices()
    expect(device.choicesWait).toBe(true)
    // Back within the minute in which signing up again is skipped.
    net.online = true
    devices.push({ id: device.deviceId, platform: 'web' })
    await plugin.refresh(http)
    await device.refresh()
    expect(sent.filter((call) => call.method === 'PUT').map((call) => call.body)).toEqual([expect.objectContaining({ previews: false })])
    expect(device.choicesWait).toBe(false)
  })
})

describe('a browser that can’t be reached', () => {
  it('says so before asking for a plugin, and never asks for permission by itself', async () => {
    const { device, platform } = await setUp({ support: 'insecure', installed: false })
    expect(device.status).toBe('unavailable')
    expect(platform.requestPermission).not.toHaveBeenCalled()
  })

  it('says where each browser keeps the block', () => {
    const safari = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
    expect(unblockWords(safari, 0, false)).toContain('Safari’s settings')
    expect(unblockWords(safari, 5, true)).toContain('Settings app')
    expect(unblockWords('Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/133.0', 0, false)).toContain('clear the block')
    expect(unblockWords(safari.replace('Version/18.0', 'Chrome/131.0.0.0'), 0, false)).toContain('site’s settings')
  })
})
