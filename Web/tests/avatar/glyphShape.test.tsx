import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { AgentAvatar, RoomAvatar } from '@/components/avatar/AgentAvatar'
import { botGlyph } from '@/components/avatar/glyphShape'
import { makeContact } from '@/model/contact'

vi.mock('@/model/react', () => ({ useApp: () => ({ active: null }) }))
vi.mock('@/model/observable', () => ({ useModel: () => null }))

const main = makeContact({ id: 'default', name: 'Hermes' })
const renewals = makeContact({ id: 'renewals', name: 'Renewals' })

describe('Bot glyphs', () => {
  it('tells the main Bot and renewals apart by form and colour', () => {
    const [first, second] = [botGlyph('default', undefined, true), botGlyph('renewals', undefined, false)]
    expect(first.path).not.toBe(second.path)
    expect(first.body).not.toBe(second.body)
  })

  it('wears the colour set for the Bot, with eyes that show on it', () => {
    const dark = botGlyph('ops', '#101020', false)
    expect(dark.body).toBe('rgb(16 16 32)')
    expect(dark.eyes).not.toBe(botGlyph('ops', '#ffcc00', false).eyes)
  })

  it('draws a glyph without a picture, and only the picture with one', () => {
    expect(renderToStaticMarkup(<AgentAvatar contact={main} size={23} />)).toContain('data-form="main"')
    const pictured = renderToStaticMarkup(<AgentAvatar contact={main} picture="data:image/png;base64,AA" />)
    expect(pictured).toContain('src="data:image/png;base64,AA"')
    expect(pictured).not.toContain('<svg')
  })

  it('marks a glyph working only while its Bot works', () => {
    expect(renderToStaticMarkup(<AgentAvatar contact={{ ...main, activity: 'working' }} showsStatus={false} />)).toContain('data-working')
    expect(renderToStaticMarkup(<AgentAvatar contact={main} />)).not.toContain('data-working')
  })

  it('draws both of a room\'s Bots', () => {
    expect(renderToStaticMarkup(<RoomAvatar members={[main, renewals]} />).match(/<svg/g)).toHaveLength(2)
  })
})
