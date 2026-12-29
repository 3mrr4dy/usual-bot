// @vitest-environment jsdom
/** Add to chat, over picked words: whose words they are, where the button goes, and what it does to the selection and the draft. */
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pageSelection } from '@/features/composer/selectionReply'
import { type MessageActions, MessageActionsContext } from '@/features/thread/messageActions'
import { pickedIn, wordsOf } from '@/features/thread/pickedWords'
import { quotePlace } from '@/features/thread/quotePlace'
import { SelectionQuote } from '@/features/thread/SelectionQuote'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

const item = (id: number): TranscriptItem => ({ id, content: { kind: 'assistant', text: '' }, rowId: null, reactions: [], date: null })
const at = (id: string) => document.getElementById(id)!.firstChild!
const pick = (from: Node, start: number, to: Node, end: number) => window.getSelection()!.setBaseAndExtent(from, start, to, end)

const rows = (
  <>
    <article data-item-id="1" data-quote-author="Atlas">
      <div className="message-content">
        <div data-message-words>
          <p id="first">شغّل deploy.sh بعد 5 دقائق</p>
        </div>
        <div data-message-words>
          <p id="second">After the picture</p>
        </div>
      </div>
      <span id="time">12:30</span>
    </article>
    <article data-item-id="2" data-quote-author="You">
      <div className="message-content">
        <div data-message-words>
          <p id="mine">Thanks, Atlas</p>
        </div>
      </div>
    </article>
    <article data-item-id="3" data-quote-author="Atlas">
      <div className="message-content">
        <pre id="output">disk 91%</pre>
      </div>
    </article>
    <div data-message-words>
      <p id="writing">Still being written</p>
    </div>
    <p id="receipt">Used a tool</p>
  </>
)

let root: Root
let host: HTMLElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  // jsdom lays nothing out.
  Range.prototype.getClientRects = () => [{ top: 100, bottom: 120, left: 50, right: 90 }] as unknown as DOMRectList
  host = document.body.appendChild(document.createElement('main'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.getSelection()?.removeAllRanges()
  Reflect.deleteProperty(Range.prototype, 'getClientRects')
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the words picked', () => {
  beforeEach(() => act(() => root.render(rows)))
  const words = () => {
    const picked = pickedIn(host)
    return picked && [picked.row?.dataset.itemId ?? null, wordsOf(picked)]
  }

  it('are exactly those of the one message', () => {
    pick(at('first'), 5, at('first'), 14)
    expect(words()).toEqual(['1', 'deploy.sh'])
    // Dragged the other way.
    pick(at('first'), 14, at('first'), 5)
    expect(words()).toEqual(['1', 'deploy.sh'])
  })

  it('leave out what three clicks or a drag take in past the message, and leave the selection as it was', () => {
    pick(at('second'), 0, document.getElementById('mine')!, 0)
    expect(words()).toEqual(['1', 'After the picture'])
    const selection = window.getSelection()!
    expect([selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset]).toEqual([at('second'), 0, document.getElementById('mine'), 0])
    pick(at('second'), 6, at('time'), 5)
    expect(words()).toEqual(['1', 'the picture'])
  })

  it('come from every bubble of a message, and from one drawn without a bubble', () => {
    pick(at('first'), 15, at('second'), 5)
    expect(words()).toEqual(['1', 'بعد 5 دقائق\n\nAfter'])
    pick(at('output'), 0, at('output'), 4)
    expect(words()).toEqual(['3', 'disk'])
  })

  it('are nobody’s across two messages, for the shortcut too', () => {
    pick(at('second'), 0, at('mine'), 6)
    expect(words()).toBeNull()
    expect(pageSelection()).toBeNull()
    pick(at('output'), 0, at('writing'), 5)
    expect(words()).toBeNull()
  })

  it('say when no one is named, and ignore a tool line', () => {
    pick(at('writing'), 0, at('writing'), 5)
    expect(words()).toEqual([null, 'Still'])
    pick(at('receipt'), 0, at('receipt'), 4)
    expect(words()).toBeNull()
  })
})

describe('the button', () => {
  const quote = vi.fn()
  function Chat({ chat, actions = true }: { chat: string; actions?: boolean }) {
    const scroller = useRef<HTMLDivElement>(null)
    return (
      <MessageActionsContext.Provider value={actions ? ({ quote } as unknown as MessageActions) : null}>
        <div ref={scroller}>{rows}</div>
        <SelectionQuote key={chat} items={[item(1), item(2), item(3)]} scroller={scroller} />
      </MessageActionsContext.Provider>
    )
  }
  const button = () => host.querySelector<HTMLButtonElement>('button.selection-quote')
  /** The browser tells of a change later; the test says when. */
  const settle = (ms = 200) =>
    act(() => {
      document.dispatchEvent(new Event('selectionchange'))
      vi.advanceTimersByTime(ms)
    })
  const pointer = (type: string, target: EventTarget, pointerType: string) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 })
    Object.defineProperty(event, 'pointerType', { value: pointerType })
    act(() => void target.dispatchEvent(event))
  }
  beforeEach(() => {
    vi.useFakeTimers()
    quote.mockReset()
    act(() => root.render(<Chat chat="a" />))
  })

  it('waits for the selection to rest and the mouse to let go, then quotes the exact words once', () => {
    pointer('pointerdown', at('first').parentElement!, 'mouse')
    pick(at('first'), 5, at('first'), 14)
    settle()
    expect(button()).toBeNull()
    pointer('pointerup', document, 'mouse')
    act(() => void vi.advanceTimersByTime(200))
    expect(button()?.getAttribute('aria-label')).toBe('Add to chat, from Atlas')
    expect(window.getSelection()!.toString()).toBe('deploy.sh')
    act(() => button()!.click())
    expect(quote.mock.calls).toEqual([[item(1), 'deploy.sh']])
    expect(button()).toBeNull()
    expect(window.getSelection()!.isCollapsed).toBe(true)
  })

  it('keeps the selection and copy to itself', () => {
    pick(at('mine'), 0, at('mine'), 6)
    settle()
    expect(button()?.getAttribute('aria-label')).toBe('Add to chat, from your message')
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    button()!.dispatchEvent(press)
    expect(press.defaultPrevented).toBe(true)
    for (const event of [new KeyboardEvent('keydown', { key: 'c', metaKey: true, bubbles: true, cancelable: true }), new Event('copy', { bubbles: true, cancelable: true })]) {
      document.body.dispatchEvent(event)
      expect(event.defaultPrevented).toBe(false)
    }
    expect(button()).not.toBeNull()
  })

  it('goes on Escape with the words still picked, and when nothing is', () => {
    pick(at('first'), 5, at('first'), 14)
    settle()
    act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
    expect(button()).toBeNull()
    expect(window.getSelection()!.toString()).toBe('deploy.sh')
    settle()
    expect(button()).not.toBeNull()
    window.getSelection()!.removeAllRanges()
    settle(0)
    expect(button()).toBeNull()
    expect(quote).not.toHaveBeenCalled()
  })

  it('still quotes when a phone drops the selection as you tap', () => {
    pick(at('first'), 5, at('first'), 14)
    settle()
    pointer('pointerdown', button()!, 'touch')
    window.getSelection()!.removeAllRanges()
    settle()
    act(() => button()!.click())
    expect(quote.mock.calls).toEqual([[item(1), 'deploy.sh']])
  })

  it('isn’t offered across messages, on a reply being written, or where nothing can be quoted', () => {
    pick(at('second'), 0, at('mine'), 6)
    settle()
    expect(button()).toBeNull()
    pick(at('writing'), 0, at('writing'), 5)
    settle()
    expect(button()).toBeNull()
    act(() => root.render(<Chat chat="a" actions={false} />))
    pick(at('first'), 5, at('first'), 14)
    settle()
    expect(button()).toBeNull()
  })

  it('doesn’t follow you to another chat', () => {
    pick(at('first'), 5, at('first'), 14)
    settle()
    expect(button()).not.toBeNull()
    act(() => root.render(<Chat chat="b" />))
    expect(button()).toBeNull()
  })
})

describe('its place', () => {
  const view = { top: 100, bottom: 700, left: 0, right: 390 }
  const size = { width: 80, height: 32 }
  const line = (top: number, left: number, right: number) => ({ top, bottom: top + 20, left, right })

  it('is centred over the first line, and under the last by touch', () => {
    const lines = [line(300, 100, 300), line(320, 20, 200)]
    expect(quotePlace(lines, view, size, false)).toEqual({ x: 160, y: 263 })
    expect(quotePlace(lines, view, size, true)).toEqual({ x: 70, y: 370 })
  })

  it('takes a line of Arabic and Latin runs as one', () => {
    expect(quotePlace([line(300, 200, 300), line(301, 100, 200)], view, size, false)?.x).toBe(160)
  })

  it('stays inside the conversation', () => {
    expect(quotePlace([line(110, 0, 20)], view, size, false)).toEqual({ x: 8, y: 135 })
    expect(quotePlace([line(670, 370, 390)], view, size, true)).toEqual({ x: 302, y: 633 })
    // Taller than the screen.
    expect(quotePlace([line(50, 0, 390), line(110, 0, 390), line(690, 0, 390)], view, size, false)?.y).toBe(108)
  })

  it('is nowhere once the words are scrolled away', () => {
    expect(quotePlace([line(40, 0, 100)], view, size, false)).toBeNull()
    expect(quotePlace([], view, size, false)).toBeNull()
  })
})
