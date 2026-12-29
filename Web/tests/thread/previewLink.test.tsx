// @vitest-environment jsdom
/** Links in a message's words: what's asked of our server and what never is, the icon's fallbacks, and when the card shows. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isPrivateLink } from '@shared/linkPreview'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { MediaContext, type MediaSource } from '@/features/thread/mediaSource'
import { MessageMarkdown, PlainText } from '@/features/thread/MessageText'
import { UnfinishedLink } from '@/features/thread/PreviewLink'

// The page's look is read as its modules load, and jsdom has no media queries.
vi.hoisted(() => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia
})

const icon = 'data:image/png;base64,AAAA'
const source = (isDemo = false): MediaSource => ({ gatewayId: 'g', profile: 'p', sessionId: null, isDemo, openFile: () => {}, isOnline: true })

let root: Root
let host: HTMLElement
let answer: (url: string) => unknown
const asked: string[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  asked.length = 0
  answer = () => ({ title: 'A page', icon, description: 'What it holds.' })
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input, 'http://localhost').searchParams.get('url')!
    asked.push(url)
    const info = answer(url)
    return new Response(JSON.stringify(info), { status: info ? 200 : 502 })
  })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.getSelection()?.removeAllRanges()
  chatPreferences.set('showsLinkPreviews', true)
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const show = async (node: React.ReactNode, media: MediaSource | null = source()) => {
  await act(async () => root.render(<MediaContext.Provider value={media}>{node}</MediaContext.Provider>))
  await pass(0)
}
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const link = () => host.querySelector('a')!
const card = () => document.querySelector('[role="tooltip"][data-state="open"]')
/** React hears `pointerenter` and `pointerleave` as `pointerover` and `pointerout`. */
const pointer = (type: 'pointerover' | 'pointerout' | 'pointerdown', pointerType = 'mouse', buttons = 0) => {
  const event = new MouseEvent(type, { bubbles: true, buttons })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  act(() => void link().dispatchEvent(event))
}

describe('private links', () => {
  it.each([
    'http://localhost:3000/',
    'http://nas/files',
    'http://192.168.1.4/',
    'http://[fd7a::1]/',
    'https://box.tail1234.ts.net/',
    'https://printer.local/',
    'https://me:pw@example.com/',
    'https://example.com/cb?access_token=1',
    'https://example.com/cb?accessToken=1',
    'https://bucket.example.com/a.pdf?X-Amz-Signature=1',
    'https://example.com/reset-password/now',
    'https://example.com/unsubscribe?u=4',
    'https://docs.example.com/d/1aB2cD3eF4gH5iJ6kL7mN8oP9/edit',
    'https://example.com/share/2f1c9a52-7b7e-4c1b-9d0e-1a2b3c4d5e6f',
    'https://example.com/?next=eyJhbGciOiJIUzI1NiJ9abc'
  ])('keeps %s to itself', (url) => expect(isPrivateLink(url)).toBe(true))

  it.each([
    'https://example.com/',
    'https://docs.example.com/search/hybrid-search-explained-in-2026?page=2&utm_source=chat',
    'https://github.com/acme/web/commit/0123456789abcdef0123456789abcdef01234567',
    'https://ar.wikipedia.org/wiki/%D8%A7%D9%84%D8%B0%D9%83%D8%A7%D8%A1',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
  ])('lets %s through', (url) => expect(isPrivateLink(url)).toBe(false))
})

describe('the icon', () => {
  it('asks once a site, for its front page only, and is no part of the words', async () => {
    await show(<MessageMarkdown text={'See [one](https://a1.example.com/x?q=hidden) and [two](https://a1.example.com/y).'} />)
    expect(asked).toEqual(['https://a1.example.com/'])
    expect([...host.querySelectorAll('.link-mark img')].map((image) => image.getAttribute('src'))).toEqual([icon, icon])
    expect(host.textContent?.trim()).toBe('See one and two.')
  })

  it('keeps its room with a globe when the site has none, turns us away or sends a broken one', async () => {
    answer = () => null
    await show(<PlainText text="راجع https://a2.example.com/x" />)
    expect(host.querySelector('.marked-link .link-mark svg')).not.toBeNull()
    // Not asked again straight away.
    await show(<PlainText text="https://a2.example.com/other" />)
    expect(asked).toEqual(['https://a2.example.com/'])

    answer = () => ({ title: null, icon })
    await show(<PlainText text="https://a3.example.com/" />)
    act(() => void host.querySelector('.link-mark img')!.dispatchEvent(new Event('error')))
    expect(host.querySelector('.link-mark svg')).not.toBeNull()
  })

  it('has its room while the reply is being written, and asks nothing then', async () => {
    await show(<UnfinishedLink href="https://a4.example.com/">a page</UnfinishedLink>)
    expect(host.querySelector('.marked-link .link-mark svg')).not.toBeNull()
    expect(asked).toEqual([])
  })

  it('leaves mail addresses and links round a picture plain', async () => {
    await show(<MessageMarkdown text={'[mail](mailto:a@example.com) [![badge](https://a5.example.com/b.png)](https://a5.example.com/)'} />)
    expect(host.querySelector('.link-mark')).toBeNull()
    expect(asked).toEqual([])
  })
})

describe('nothing is asked', () => {
  it('in the demo, with previews off, or outside a conversation', async () => {
    const text = <PlainText text="https://b1.example.com/page" />
    await show(text, source(true))
    pointer('pointerover')
    await pass(1000)
    expect(card()?.textContent).toContain('b1.example.com')
    act(() => chatPreferences.set('showsLinkPreviews', false))
    await show(text)
    pointer('pointerover')
    await pass(1000)
    expect(host.querySelector('.link-mark')).toBeNull()
    expect(link().getAttribute('href')).toBe('https://b1.example.com/page')
    await show(text, null)
    await act(async () => chatPreferences.set('showsLinkPreviews', true))
    await pass(0)
    expect(host.querySelector('.link-mark')).toBeNull()
    expect(asked).toEqual([])
  })

  it('of a private link, whose card shows no secret', async () => {
    await show(<PlainText text="https://b2.example.com/cb?token=hunter2#more" />)
    pointer('pointerover')
    await pass(1000)
    expect(card()?.textContent).toContain('https://b2.example.com/cb')
    expect(card()?.textContent).toContain('Looks private')
    expect(card()?.textContent).not.toContain('hunter2')
    expect(asked).toEqual([])
  })
})

describe('the card', () => {
  it('waits for the pointer to rest, reads the page without its # part, and goes as you leave', async () => {
    await show(<PlainText text="https://c1.example.com/page#part" />)
    asked.length = 0
    pointer('pointerover')
    await pass(100)
    pointer('pointerout')
    await pass(1000)
    expect(card()).toBeNull()
    expect(asked).toEqual([])

    pointer('pointerover')
    await pass(500)
    expect(asked).toEqual(['https://c1.example.com/page'])
    expect(card()?.textContent).toBe('c1.example.comA pageWhat it holds.')
    expect(link().getAttribute('aria-describedby')).toBe(card()?.id)
    pointer('pointerout')
    await pass(200)
    expect(card()).toBeNull()
  })

  it('shows for the keyboard without taking the focus, and Escape puts it away', async () => {
    await show(<PlainText text="https://c2.example.com/page" />)
    const matches = vi.spyOn(link(), 'matches').mockReturnValue(true)
    act(() => link().focus())
    await pass(500)
    expect(matches).toHaveBeenCalledWith(':focus-visible')
    expect(card()).not.toBeNull()
    expect(document.activeElement).toBe(link())
    act(() => void link().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(card()).toBeNull()
    expect(document.activeElement).toBe(link())
  })

  it('stays away from a finger, a drag, a press, and words being picked', async () => {
    await show(<PlainText text="https://c3.example.com/page" />)
    pointer('pointerover', 'touch')
    await pass(1000)
    expect(card()).toBeNull()
    pointer('pointerover', 'mouse', 1)
    await pass(1000)
    expect(card()).toBeNull()
    pointer('pointerover')
    pointer('pointerdown')
    await pass(1000)
    expect(card()).toBeNull()
    window.getSelection()!.selectAllChildren(link())
    pointer('pointerover')
    await pass(1000)
    expect(card()).toBeNull()
  })

  it('doesn’t repeat the page’s own card in view, only adds what that leaves out', async () => {
    const page = 'https://c4.example.com/page'
    const row = (
      <div className="message-row">
        <PlainText text={page} />
        <a className="media-card" href={page} ref={(element) => void (element && (element.getBoundingClientRect = () => new DOMRect(0, 10, 300, 50)))}>
          Card
        </a>
      </div>
    )
    vi.stubGlobal('DOMRect', class { top: number; bottom: number; constructor(_: number, y: number, __: number, height: number) { this.top = y; this.bottom = y + height } })
    answer = () => ({ title: 'A page', icon })
    await show(row)
    pointer('pointerover')
    await pass(1000)
    expect(card()).toBeNull()
  })
})
