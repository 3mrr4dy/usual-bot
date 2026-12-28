import { describe, expect, it } from 'vitest'
import { nameParts } from '@/features/files/FileName'
import { defaults, libraryGroups, librarySelection } from '@/features/library/libraryGroups'
import type { LibraryItem } from '@/model/library/library'

const now = new Date(2026, 10, 12, 9).getTime()
const item = (id: string, date: number | null) => ({ id, date }) as LibraryItem

describe('libraryGroups', () => {
  it('filters by local calendar days, including today in the seven-day window', () => {
    const items = [item('now', now), item('six', new Date(2026, 10, 6, 0, 0).getTime()), item('seven', new Date(2026, 10, 5, 23, 59).getTime()), item('unknown', null)]
    const filtered = (period: typeof defaults.period) => librarySelection(items, { ...defaults, period }, now).map((entry) => entry.id)
    expect(filtered('Today')).toEqual(['now'])
    expect(filtered('Last 7 days')).toEqual(['now', 'six'])
    expect(filtered('Older')).toEqual(['seven', 'unknown'])
    expect(filtered('All dates')).toEqual(['now', 'six', 'seven', 'unknown'])
  })

  it('sorts names naturally across days without changing the source or the order of ties', () => {
    const entries = ['ملف 10', 'ملف 2', 'ملف 2'].map((title, index) => ({ ...item(String(index), now - index), title }))
    const sorted = librarySelection(entries, { ...defaults, sort: 'Name', order: 'Ascending' })
    expect(sorted.map((entry) => entry.id)).toEqual(['1', '2', '0'])
    expect(entries.map((entry) => entry.id)).toEqual(['0', '1', '2'])
  })

  it('goes by the calendar day, and puts a thing with no date last', () => {
    const items = [item('morning', now - 3_600_000), item('last night', new Date(2026, 10, 11, 23, 59).getTime()), item('monday', new Date(2026, 10, 9).getTime()), item('long ago', new Date(2026, 9, 1).getTime()), item('undated', null)]
    expect(libraryGroups(items, now).map((group) => [group.title, group.items.map((each) => each.id)])).toEqual([
      ['Today', ['morning']],
      ['Yesterday', ['last night']],
      ['Last 7 Days', ['monday']],
      ['Older', ['long ago', 'undated']]
    ])
  })
})

describe('nameParts', () => {
  it('loses nothing of a name and keeps its extension in the end that always shows', () => {
    for (const name of ['quarterly-launch-numbers-by-region-final.csv', 'ملخص إطلاق البحث للفريق.docx', 'a.md']) {
      const parts = Object.values(nameParts(name)).filter((part) => typeof part === 'string')
      expect(parts.join('')).toBe(name)
    }
  })
})
