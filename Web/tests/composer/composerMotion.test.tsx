// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { caretLineTop, edgeTravel, fitField, maxTravel, tallestField, useCapsule, wrapsWithin } from '@/features/composer/capsule'
import { MainButton, type MainButtonKind, QueueButton } from '@/features/composer/ComposerButtons'

const rect = (top: number, height: number) => ({ top, height }) as DOMRect

describe('the capsule’s edge', () => {
  it('eases a line at a time, and never starts below the caret’s line', () => {
    expect(edgeTravel(82, 104, 60)).toBe(22)
    // Wrapping on a wide page adds a line and the buttons' row: the caret is on the second line.
    expect(edgeTravel(46, 100, 31)).toBe(31)
    expect(edgeTravel(46, 100, -5)).toBe(0)
  })

  it('goes only so far for a big change', () => {
    expect(edgeTravel(46, 232, 200)).toBe(maxTravel)
    expect(edgeTravel(232, 46, 0)).toBe(-maxTravel)
    expect(edgeTravel(104, 82, 0)).toBe(-22)
  })

  it('finds the caret’s line at the end, and doesn’t guess too low in the middle', () => {
    const box = document.createElement('div')
    const field = document.createElement('textarea')
    box.getBoundingClientRect = () => rect(100, 0)
    field.getBoundingClientRect = () => rect(109, 0)
    Object.defineProperty(field, 'clientHeight', { value: 72 })
    field.value = 'one\ntwo\nthree'
    field.setSelectionRange(13, 13)
    expect(caretLineTop(field, box, 22, 3)).toBe(9 + 47)
    field.setSelectionRange(5, 5)
    expect(caretLineTop(field, box, 22, 3)).toBe(9 + 25)
    field.setSelectionRange(0, 0)
    expect(caretLineTop(field, box, 22, 3)).toBe(9 + 3)
  })
})

describe('fitting the field', () => {
  it.each([
    [72, '72px', 'hidden'],
    [400, '182px', 'auto']
  ])('takes a text %i px tall, with the box held at its height meanwhile', (full, height, overflow) => {
    const box = document.createElement('div')
    const field = document.createElement('textarea')
    box.getBoundingClientRect = () => rect(0, 82.5)
    let held = ''
    Object.defineProperty(field, 'scrollHeight', { get: () => ((held = box.style.height), full) })
    expect(fitField(field, box, 182)).toBe(full)
    expect(held).toBe('82.5px')
    expect(box.style.height).toBe('')
    expect(field.style.height).toBe(height)
    expect(field.style.overflowY).toBe(overflow)
  })
})

describe('on the page', () => {
  let root: Root
  let host: HTMLElement
  let resized: () => void
  let reduced: boolean
  let size: { offsetHeight: number; offsetWidth: number }
  const animate = vi.fn()
  const refit = vi.fn()

  function Capsule({ conversation }: { conversation: string }) {
    const box = useRef<HTMLDivElement>(null)
    const surface = useRef<HTMLDivElement>(null)
    const field = useRef<HTMLTextAreaElement>(null)
    useCapsule({ box, surface, field }, { conversation, lineHeight: 22, padding: 3, refit })
    return (
      <div>
        <div ref={surface} />
        <div ref={(element) => void ((box.current = element), element && Object.defineProperties(element, { offsetHeight: { configurable: true, get: () => size.offsetHeight }, offsetWidth: { configurable: true, get: () => size.offsetWidth } }))} />
      </div>
    )
  }
  const show = (conversation: string) => act(async () => root.render(<Capsule conversation={conversation} />))

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) {
        resized = callback
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => (run(), 1))
    reduced = false
    window.matchMedia = (() => ({ matches: reduced })) as unknown as typeof window.matchMedia
    animate.mockReset().mockImplementation(() => ({ cancel: vi.fn() }))
    refit.mockReset()
    Element.prototype.animate = animate
    size = { offsetHeight: 104, offsetWidth: 600 }
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    Reflect.deleteProperty(Element.prototype, 'animate')
    Reflect.deleteProperty(window, 'matchMedia')
    vi.unstubAllGlobals()
  })

  it('eases a box that shrinks, from where its edge was', async () => {
    await show('a')
    size = { ...size, offsetHeight: 82 }
    resized()
    expect(animate).toHaveBeenCalledOnce()
    expect(animate.mock.calls[0][0]).toEqual([{ top: '-22px' }, { top: '0px' }])
  })

  it('takes the new height at once with reduced motion, and in another conversation', async () => {
    await show('a')
    reduced = true
    size = { ...size, offsetHeight: 82 }
    resized()
    reduced = false
    await show('b')
    size = { ...size, offsetHeight: 46 }
    resized()
    expect(animate).not.toHaveBeenCalled()
  })

  it('refits the text when the box’s width changes', async () => {
    await show('a')
    size = { offsetHeight: 126, offsetWidth: 400 }
    resized()
    expect(refit).toHaveBeenCalledOnce()
    expect(animate).not.toHaveBeenCalled()
  })

  it('refits the text when a font arrives late, as Arabic’s does', async () => {
    const fonts = new EventTarget()
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
    await show('a')
    fonts.dispatchEvent(new Event('loadingdone'))
    Reflect.deleteProperty(document, 'fonts')
    expect(refit).toHaveBeenCalledOnce()
  })

  const stop = vi.fn()
  const buttons = (kind: MainButtonKind, queue = false) =>
    act(async () =>
      root.render(
        <TooltipProvider>
          <QueueButton shown={queue} size={28} tip="Queue" disabled={false} onClick={vi.fn()} />
          <MainButton kind={kind} accent={null} phone={false} size={28} label={kind} onClick={stop} />
        </TooltipProvider>
      )
    )
  const main = () => host.querySelector<HTMLButtonElement>('.composer-main')!

  it('is one button that changes its icon, and Queue comes beside it', async () => {
    await buttons('call')
    const button = main()
    for (const kind of ['send', 'stop', 'queue', 'uploading'] as const) {
      await buttons(kind, kind === 'send')
      expect(main()).toBe(button)
      expect(button.getAttribute('aria-label')).toBe(kind)
      expect(button.querySelectorAll('[data-shown]')).toHaveLength(1)
      expect(host.querySelector('button[aria-label="Queue"]')?.className.includes('composer-pop')).toBe(kind === 'send' ? true : undefined)
    }
  })

  it('doesn’t stop the reply with the second click of a double click on Send', async () => {
    stop.mockReset()
    await buttons('stop')
    const click = (detail: number) => act(async () => void main().dispatchEvent(new MouseEvent('click', { bubbles: true, detail })))
    await click(2)
    expect(stop).not.toHaveBeenCalled()
    await click(1)
    expect(stop).toHaveBeenCalledOnce()
  })
})

it('opens the box for text that wraps beside the buttons, whatever width the field has now', () => {
  const box = document.createElement('div')
  const field = document.createElement('textarea')
  Object.defineProperty(field, 'scrollHeight', { get: () => (field.style.width === '300px' ? 50 : 28) })
  field.style.width = '500px'
  field.value = 'words'
  expect(wrapsWithin(field, box, 300, 28)).toBe(true)
  expect(wrapsWithin(field, box, 400, 28)).toBe(false)
  expect(field.style.width).toBe('500px')
  field.value = ''
  expect(wrapsWithin(field, box, 300, 28)).toBe(false)
})

it('leaves the conversation most of a short page', () => {
  expect(tallestField(8, 22, 3, 900)).toBe(8 * 22 + 6)
  expect(tallestField(8, 24, 5, 400)).toBe(6 * 24 + 10)
})
