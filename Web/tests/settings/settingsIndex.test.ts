import { expect, it } from 'vitest'
import { findSettings, matchesSearch, settingsEntries } from '@/features/settings/settingsIndex'

const real = { isDemo: false }
const demo = { isDemo: true }
const titles = (query: string, gateway: { isDemo: boolean } | null = real, isPhone = false) => findSettings(query, isPhone, gateway).map((entry) => entry.title)

it.each([
  ['مهارات', 'Skills'],
  ['مزامنة المسودات', 'Sync unsent session drafts'],
  ['اختبار الاشعارات', 'Send a test notification'],
  ['مهام الخلفية', 'Background task completions'],
  ['النشاط', 'Activity'],
  ['الذاكرة', 'What a Bot remembers'],
  ['النموذج الاحتياطي', 'A Bot’s model and backups'],
  ['استهلاك', 'Usage'],
  ['الموافقات', 'Approvals']
])('finds “%s” in Arabic', (query, title) => {
  expect(titles(query)).toContain(title)
})

it('offers sync only where its switches are: with a real gateway', () => {
  const both = ['Sync session names, pins and archive', 'Sync unsent session drafts']
  expect(titles('sync')).toEqual(both)
  expect(titles('sync', real, true)).toEqual(both)
  expect(titles('sync', demo)).toEqual([])
  expect(titles('sync', null)).toEqual([])
})

it('offers Activity in the demo, but not without a gateway to show', () => {
  expect(titles('activity', demo)).toEqual(['Activity'])
  expect(titles('activity', null)).toEqual([])
})

it('takes “ال” off a longer word only, and still needs every word', () => {
  expect(matchesSearch('المسودات', 'مسودات')).toBe(true)
  expect(matchesSearch('الم', 'مسودات')).toBe(false)
  expect(matchesSearch('المسودات صوت', 'مسودات')).toBe(false)
})

it('names each setting once, as results are told apart by name', () => {
  expect(new Set(settingsEntries.map((entry) => entry.title)).size).toBe(settingsEntries.length)
})
