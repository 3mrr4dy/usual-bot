// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { caretLineTop, edgeTravel, fitField, maxTravel, useCapsule } from '@/features/composer/capsule'
import { mainEntrance, SendButtons, type SendButtonKind } from '@/features/composer/ComposerButtons'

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

  const buttons = (kind: SendButtonKind) =>
    act(async () =>
      root.render(
        <TooltipProvider>
          <SendButtons kind={kind} accent={null} phone={false} size={28} canSubmit cantSend={null} stopLabel="Stop" stopTip="Stop" queueTip="Queue" onStop={vi.fn()} onCall={vi.fn()} onSend={vi.fn()} onQueue={vi.fn()} />
        </TooltipProvider>
      )
    )
  const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!

  it('changes the button without replaying Send when only Queue joins it', async () => {
    await buttons('call')
    expect(button('Start a voice call').className).not.toContain('composer-enter')
    await buttons('send')
    expect(button('Send').className).toContain('composer-enter-glyph')
    const sending = button('Send').className
    await buttons('queueAndSend')
    expect(button('Send').className).toBe(sending)
    expect(button('Queue').className).toContain('composer-enter-pop')
    await buttons('stop')
    expect(button('Stop').className).toContain('composer-enter-unfill')
    expect(host.querySelectorAll('button')).toHaveLength(1)
  })
})

it('keeps the disc between filled buttons: Stop has one only on a phone', () => {
  expect(mainEntrance('stop', 'send', true)).toBe('glyph')
  expect(mainEntrance('stop', 'send', false)).toBe('fill')
  expect(mainEntrance('none', 'send', false)).toBe('pop')
  expect(mainEntrance('send', 'none', false)).toBeUndefined()
})
