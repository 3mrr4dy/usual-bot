import { Pin } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import { type MenuEntry, separator, showsIcons } from '@/components/menu'

const item = (label: string, icon?: typeof Pin): MenuEntry => ({ kind: 'item', label, icon, onSelect: () => undefined })

describe('a menu’s icons', () => {
  it('show only when every row has one, so no row is left with a gap', () => {
    expect(showsIcons([item('Pin', Pin), separator, { kind: 'sub', label: 'Snooze', icon: Pin, entries: [] }])).toBe(true)
    expect(showsIcons([item('Product'), separator, item('New Section', Pin)])).toBe(false)
    expect(showsIcons([{ kind: 'note', label: 'Nothing here' }])).toBe(false)
  })
})
