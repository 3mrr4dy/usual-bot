/**
 * Quote, beside the words you pick in a message: they go above the message box as a reply to whoever
 * wrote them. In chats, rooms and sessions alike, as `Transcript` draws it.
 *
 * It never takes the selection or a key you'd copy with. The message's menu (Reply to Selection) and
 * the shortcut do the same without it.
 */
import { MessageSquareQuote } from 'lucide-react'
import { type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { useEscape } from '@/features/composer/escape'
import { shortcuts, withShortcut } from '@/features/shell/keyboard'
import { MessageActionsContext } from '@/features/thread/messageActions'
import { type PickedWords, pickedIn, wordsOf } from '@/features/thread/pickedWords'
import { quotePlace } from '@/features/thread/quotePlace'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

/** The selection has to rest this long: it changes with each letter a drag or a finger's handle passes. */
const restMs = 180

/** `scroller`: the conversation. Give it the conversation's key, so one chat's words never wait in another. */
export function SelectionQuote({ items, scroller }: { items: readonly TranscriptItem[]; scroller: RefObject<HTMLElement | null> }) {
  const canQuote = useContext(MessageActionsContext) !== null
  const [picked, setPicked] = useState<{ words: PickedWords; touch: boolean } | null>(null)
  /** A finger is on the button: a phone lets go of the selection as you tap, before the tap counts. */
  const pressing = useRef(false)

  useEffect(() => {
    if (!canQuote) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let dragging = false
    let touch = false
    const read = () => {
      const words = scroller.current && pickedIn(scroller.current)
      setPicked(words?.row ? { words, touch } : null)
    }
    const changed = () => {
      if (pressing.current) return
      clearTimeout(timer)
      if (dragging || (window.getSelection()?.isCollapsed ?? true)) return setPicked(null)
      timer = setTimeout(read, restMs)
    }
    const down = (event: PointerEvent) => {
      touch = event.pointerType === 'touch'
      const onButton = event.target instanceof Element && event.target.closest('.selection-quote') !== null
      pressing.current = touch && onButton
      dragging = !touch && event.button === 0 && !onButton
    }
    const up = () => {
      if (!dragging) return
      dragging = false
      changed()
    }
    document.addEventListener('selectionchange', changed)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('selectionchange', changed)
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
    }
  }, [canQuote, scroller])

  if (!picked) return null
  return <QuoteButton words={picked.words} touch={picked.touch} items={items} scroller={scroller} pressing={pressing} onClose={() => setPicked(null)} />
}

function QuoteButton({ words, touch, items, scroller, pressing, onClose }: { words: PickedWords; touch: boolean; items: readonly TranscriptItem[]; scroller: RefObject<HTMLElement | null>; pressing: RefObject<boolean>; onClose: () => void }) {
  const actions = useContext(MessageActionsContext)
  const button = useRef<HTMLButtonElement>(null)
  // The words stay picked, to copy.
  useEscape(onClose)

  // Written to the button itself, as it follows each frame of a scroll.
  useLayoutEffect(() => {
    const box = scroller.current
    const element = button.current
    const parent = element?.offsetParent ?? element?.parentElement
    if (!box || !element || !parent) return
    const place = () => {
      const outer = box.getBoundingClientRect()
      const covered = parseFloat(getComputedStyle(box).scrollPaddingTop) || 0
      const lines = words.ranges.flatMap((range) => [...range.getClientRects()])
      const spot = quotePlace(lines, { top: outer.top + covered, bottom: outer.bottom, left: outer.left, right: outer.right }, { width: element.offsetWidth, height: element.offsetHeight }, touch)
      element.style.visibility = spot ? 'visible' : 'hidden'
      if (!spot) return
      const corner = parent.getBoundingClientRect()
      element.style.left = `${Math.round(spot.x - corner.left)}px`
      element.style.top = `${Math.round(spot.y - corner.top)}px`
    }
    place()
    // Caught on the way down, for code and tables that scroll inside a message too.
    box.addEventListener('scroll', place, { capture: true, passive: true })
    const observer = new ResizeObserver(place)
    observer.observe(box)
    if (box.firstElementChild) observer.observe(box.firstElementChild)
    return () => {
      box.removeEventListener('scroll', place, { capture: true })
      observer.disconnect()
    }
  }, [words, touch, scroller])
  useEffect(() => () => void (pressing.current = false), [pressing])

  const author = words.row?.getAttribute('data-quote-author') ?? ''
  const from = author === 'You' ? 'your message' : author
  const quote = () => {
    pressing.current = false
    const id = words.row?.getAttribute('data-item-id')
    const item = items.find((one) => String(one.id) === id)
    const text = words.row?.isConnected ? wordsOf(words) : ''
    onClose()
    if (!item || !actions || text.trim() === '') return
    window.getSelection()?.removeAllRanges()
    actions.quote(item, text)
    announce(`Quoted from ${from}. It’s above the message box.`)
  }
  return (
    <button
      ref={button}
      type="button"
      dir="ltr"
      aria-label={`Quote from ${from}`}
      title={withShortcut(shortcuts.replyToSelection.title, 'replyToSelection')}
      // A press would otherwise drop the selection it's about.
      onMouseDown={(event) => event.preventDefault()}
      onPointerCancel={() => (pressing.current = false)}
      onClick={quote}
      className="selection-quote absolute z-10 flex h-8 cursor-pointer touch-manipulation items-center gap-1.5 rounded-full border border-border bg-floating px-3 text-[13px] font-medium whitespace-nowrap text-ink shadow-float outline-none select-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-11 pointer-coarse:px-4 pointer-coarse:text-[15px]"
    >
      <MessageSquareQuote className="size-3.5 pointer-coarse:size-4" aria-hidden="true" />
      Quote
    </button>
  )
}
