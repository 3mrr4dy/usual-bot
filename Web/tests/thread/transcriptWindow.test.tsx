// @vitest-environment jsdom
/** What a long conversation builds as you jump, scroll, send and come back, in a made-up layout: 50 px a row in a 600 px view. */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Transcript, type TranscriptProps } from '@/features/thread/Transcript'
import { transcriptRows, windowFirst, windowMost } from '@/features/thread/transcriptRows'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

vi.mock('@/features/shell/navigation', () => ({ useReducedMotion: () => false }))
vi.mock('@/features/thread/ChatFindBars', () => ({ FindMarkBar: () => null }))
vi.mock('@/features/shell/underName', () => ({ useOutUnderName: () => () => {} }))

const rowHeight = 50
const viewHeight = 600
const messages = (count: number, offset = 0): TranscriptItem[] => Array.from({ length: count }, (_, index) => ({ id: index, content: { kind: 'assistant', text: `m${index - offset}` }, rowId: null, reactions: [], date: null }))

const observers = new Set<Observer>()
class Observer {
  seen: Element[] = []
  constructor(private readonly tell: (entries: { isIntersecting: boolean }[]) => void) {}
  observe(element: Element) {
    this.seen.push(element)
    observers.add(this)
  }
  disconnect() {
    observers.delete(this)
  }
  /** Tells whether its edge is within 600 px of the view. */
  look() {
    const { top } = this.seen[0].getBoundingClientRect()
    if (top >= -600 && top <= viewHeight + 600) this.tell([{ isIntersecting: true }])
  }
}

const log = () => document.querySelector<HTMLElement>('[role="log"]')!
const rowIds = () => [...document.querySelectorAll('[data-row-id]')].map((row) => Number(row.getAttribute('data-row-id')))
const topOf = (id: number) => document.querySelector(`[data-row-id="${id}"]`)!.getBoundingClientRect().top
const wayBack = () => document.querySelector<HTMLButtonElement>('button[aria-label^="Jump to latest"]')
const isLiveShown = () => !document.querySelector('[data-row-live]')!.classList.contains('invisible')
const tall = (element: Element) => (element.hasAttribute('data-row-id') || (element.hasAttribute('data-row-live') && !element.classList.contains('invisible')) ? rowHeight : 0)
let scrolled = 0
const contentHeight = () => [...(log()?.firstElementChild?.children ?? [])].reduce((sum, child) => sum + tall(child), 0)
const most = () => Math.max(contentHeight() - viewHeight, 0)

let root: Root
let props: TranscriptProps
const onJumped = vi.fn(() => {})
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 80))))
async function show(more: Partial<TranscriptProps>) {
  props = { ...props, ...more }
  if (more.items && !more.datedItems) props.datedItems = more.items
  props.rows = (start) => transcriptRows(props.items, props.items.length, start)
  await act(async () => root.render(<Transcript {...props} />))
  await settle()
}
const jump = async (target: number) => {
  await show({ target })
  await show({ target: null })
}
const scrollTo = (top: number) =>
  act(async () => {
    log().scrollTop = top
    log().dispatchEvent(new Event('scroll'))
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
const look = () => act(async () => [...observers].forEach((observer) => observer.look()))

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal('IntersectionObserver', Observer)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  scrolled = 0
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const content = log()?.firstElementChild
    if (this.parentElement !== content) return new DOMRect(0, 0, 700, viewHeight)
    let top = -Math.min(scrolled, most())
    for (let one = this.previousElementSibling; one; one = one.previousElementSibling) top += tall(one)
    return new DOMRect(0, top, 700, tall(this))
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(() => (scrolled = Math.min(scrolled, most())))
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((top) => void (scrolled = Math.max(0, Math.min(top, most()))))
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(contentHeight)
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(viewHeight)
  Element.prototype.scrollIntoView = function () {
    log().scrollTop += this.getBoundingClientRect().top - (viewHeight - rowHeight) / 2
  }
  document.body.innerHTML = '<div id="root"></div>'
  root = createRoot(document.getElementById('root')!)
  const items = messages(5000)
  props = { items, datedItems: items, load: 1, placeKey: `chat ${Math.random()}`, rows: () => [], renderRow: (row) => <p>{row.id}</p>, newLine: null, target: null, onJumped, arrival: '', sent: 0, label: 'Chat' }
})
afterEach(async () => {
  await act(async () => root.unmount())
  observers.clear()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a chat of 5,000', () => {
  it('builds only what is around a message far back, in the middle, and offers the way back', async () => {
    await show({})
    expect(rowIds()).toHaveLength(windowFirst)
    await jump(100)
    expect(rowIds().length).toBeLessThan(100)
    expect(topOf(100)).toBe((viewHeight - rowHeight) / 2)
    expect(isLiveShown()).toBe(false)
    expect(wayBack()).not.toBeNull()
    // A newer find elsewhere leaves nothing of this one.
    await jump(3000)
    expect(rowIds().length).toBeLessThan(100)
    expect(rowIds()).not.toContain(100)
    expect(topOf(3000)).toBe((viewHeight - rowHeight) / 2)
  })

  it('builds nothing between a message far back and one near the end', async () => {
    const built = new Set<number>()
    await show({ renderRow: (row) => (built.add(row.id), (<p>{row.id}</p>)) })
    await jump(100)
    built.clear()
    await jump(4950)
    expect(rowIds()[0]).toBe(4950)
    expect(rowIds().at(-1)).toBe(4999)
    expect(isLiveShown()).toBe(true)
    expect(built.size).toBeLessThan(150)
  })

  it('goes on to what arrives once Undo has taken the messages after an old page', async () => {
    await show({})
    await jump(100)
    await show({ items: messages(120) })
    expect(isLiveShown()).toBe(true)
    await show({ items: messages(121) })
    expect(rowIds().at(-1)).toBe(120)
  })

  it('shows the last of two jumps made at once', async () => {
    await show({})
    await act(async () => root.render(<Transcript {...props} target={100} />))
    await jump(2500)
    expect(rowIds()).not.toContain(100)
    expect(topOf(2500)).toBe((viewHeight - rowHeight) / 2)
  })

  it('adds pages either way in place, letting go of what is far behind', async () => {
    await show({})
    await jump(1000)
    for (const [step, count] of [[1, 30], [-1, 60]] as const) {
      for (let turn = 0; turn < count; turn++) {
        await scrollTo(scrolled + step * 550)
        const id = rowIds().find((one) => topOf(one) >= 0)!
        const top = topOf(id)
        await look()
        expect(topOf(id)).toBe(top)
        const ids = rowIds()
        expect(ids).toEqual(ids.map((_, index) => ids[0] + index))
        expect(ids.length).toBeLessThanOrEqual(windowMost + 60)
      }
      if (step === 1) expect(rowIds().at(-1)).toBeGreaterThan(1300)
      else expect(rowIds()[0]).toBeLessThan(800)
    }
  })

  it('never follows the end of an old page, and joins what is live once you read down to it', async () => {
    await show({})
    await jump(4860)
    await scrollTo(most())
    expect(isLiveShown()).toBe(false)
    expect(wayBack()).not.toBeNull()
    for (let turn = 0; turn < 8; turn++) {
      await scrollTo(most())
      await look()
    }
    expect(rowIds().at(-1)).toBe(4999)
    expect(isLiveShown()).toBe(true)
    await scrollTo(most())
    await settle()
    expect(wayBack()).toBeNull()
  })

  it('goes back to the newest page alone', async () => {
    await show({})
    await jump(100)
    await act(async () => wayBack()!.click())
    await settle()
    expect(rowIds()).toEqual(messages(5000).slice(-windowFirst).map((item) => item.id))
    expect(isLiveShown()).toBe(true)
    expect(scrolled).toBeGreaterThanOrEqual(most() - 1)
    expect(wayBack()).toBeNull()
  })

  it('shows what you send, dropping a jump whose address is slow to clear', async () => {
    await show({})
    await show({ target: 100 })
    await show({ items: messages(5001), sent: 1 })
    expect(rowIds().at(-1)).toBe(5000)
    expect(rowIds().length).toBeLessThan(20)
    expect(isLiveShown()).toBe(true)
    expect(scrolled).toBeGreaterThanOrEqual(most() - 1)
  })

  it('leaves you there as messages arrive, and says so', async () => {
    await show({})
    await jump(100)
    const built = rowIds()
    await show({ items: messages(5001), arrival: 'more', received: 1 })
    expect(rowIds()).toEqual(built)
    expect(topOf(100)).toBe((viewHeight - rowHeight) / 2)
    expect(wayBack()!.getAttribute('aria-label')).toMatch(/new message/)
  })

  it('keeps your place in another copy with more above, and never builds all of it', async () => {
    const built: number[] = []
    const renderRow: TranscriptProps['renderRow'] = (row) => (built.push(row.id), (<p>{row.id}</p>))
    await show({ items: messages(3), renderRow })
    built.length = 0
    await show({ items: messages(5000, 4997), load: 2 })
    expect(new Set(built).size).toBeLessThan(20)
    await jump(100)
    built.length = 0
    await scrollTo(scrolled + 20)
    const top = topOf(100)
    await show({ items: messages(5200, 5197), load: 3 })
    expect(topOf(300)).toBe(top)
    expect(new Set(built).size).toBeLessThan(100)
  })

  it('opens again where you were reading far back, and at the end when you left it there', async () => {
    await show({})
    await jump(100)
    const top = topOf(100)
    await act(async () => root.unmount())
    root = createRoot(document.getElementById('root')!)
    await show({})
    expect(topOf(100)).toBe(top)
    expect(rowIds().length).toBeLessThan(100)
    await act(async () => wayBack()!.click())
    await settle()
    await act(async () => root.unmount())
    root = createRoot(document.getElementById('root')!)
    await show({})
    expect(rowIds()).toHaveLength(windowFirst)
  })
})

it('builds a short chat down to its end around a jump, as reading up to it would', async () => {
  await show({ items: messages(100) })
  await jump(20)
  expect(rowIds()[0]).toBe(20)
  expect(rowIds().at(-1)).toBe(99)
  expect(isLiveShown()).toBe(true)
})
