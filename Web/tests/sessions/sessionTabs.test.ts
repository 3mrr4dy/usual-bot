// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { sessionTabsOf, SessionTabs } from '@/features/sessionWorkspace/sessionTabs'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { GatewayStore } from '@/model/gateway/store'
import type { OfflineCache } from '@/model/offline/OfflineCache'

const read = (id: string, isDemo = false) => sessionTabsOf({ id, isDemo } as GatewayModel)

describe('open session tabs', () => {
  it('restores only this gateway, skips demo data and erases saved tabs on sign-out', async () => {
    read('desk').show('first')
    read('desk').add('second')
    read('away').show('other')
    read('desk', true).show('fake')
    expect(read('desk', true).ids).toEqual([])
    expect(read('desk').ids).toEqual(['first', 'second'])
    await GatewayStore.wipe('desk', { delete: async () => undefined } as unknown as OfflineCache)
    expect(read('desk').ids).toEqual([])
    expect(read('away').ids).toEqual(['other'])
  })

  it('reopens a closed tab on Back without replacing the current one', () => {
    const tabs = new SessionTabs(null)
    tabs.show('first')
    tabs.setBlank(true)
    tabs.show('second')
    expect(tabs.before('second', tabs.ids)).toBe('first')
    tabs.close(['second'])
    tabs.show('second', true)
    expect(tabs.ids).toEqual(['first', 'second'])
    tabs.show('third')
    expect(tabs.ids).toEqual(['first', 'third'])
    expect(tabs.before('third', ['third'])).toBeNull()
  })

  it('evicts the least recently viewed tab and respects the visible list when closing', () => {
    const tabs = new SessionTabs(null)
    for (let i = 1; i <= 20; i++) {
      tabs.add(String(i))
      tabs.show(String(i))
    }
    tabs.show('1')
    tabs.add('21')
    expect(tabs.ids).toHaveLength(20)
    expect(tabs.ids).not.toContain('2')
    expect(tabs.ids).toContain('1')
    expect(tabs.before('21', ['20', '21'])).toBe('20')
  })
})
