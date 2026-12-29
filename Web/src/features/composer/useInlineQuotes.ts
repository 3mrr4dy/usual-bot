/**
 * Keeps quotes whole in the message box's text field (`inlineQuotes.ts`): puts one in at the cursor,
 * steps over it, deletes it with one Backspace, and carries it through cut, copy and paste. Changes
 * go in as typing does, so ⌘Z takes them back; WebKit's needs help with that (`fieldHistory.ts`).
 */
import { type ClipboardEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type RefObject, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { FieldHistory, historyKey, isWebKit } from '@/features/composer/fieldHistory'
import { fieldPieces, fieldText, type FieldPiece, isInline, offTokens, plainText, quoteToken, readField, settledCaret, toldApart } from '@/features/composer/inlineQuotes'
import type { MessageBoxProps } from '@/features/composer/messageBoxProps'
import type { DraftQuote } from '@/model/drafts'

type QuotePiece = Extract<FieldPiece, { quote: DraftQuote }>

/** Quotes on the clipboard, for this app's own boxes: another app gets the words. */
const clipboardType = 'application/x-usualbot-quotes'

function clipboardQuotes(json: string): { value: string; quotes: DraftQuote[] } | null {
  try {
    const { value, quotes } = JSON.parse(json) as { value: unknown; quotes: unknown }
    if (typeof value !== 'string' || !Array.isArray(quotes)) return null
    const whole = (quotes as Partial<DraftQuote>[]).every(
      (quote) => typeof quote?.author === 'string' && typeof quote.excerpt === 'string' && typeof quote.note === 'string' && typeof quote.at === 'number' && Array.isArray(quote.lines) && quote.lines.every((line) => typeof line === 'string')
    )
    return whole ? { value, quotes: quotes as DraftQuote[] } : null
  } catch {
    return null
  }
}

/**
 * Whether the page's selection has left the field while it kept the focus, as a finger holding a
 * message's words does. Chromium and Safari then say its cursor is at the start.
 */
function isDisplaced(element: HTMLTextAreaElement): boolean {
  return element.value !== '' && element.selectionStart === 0 && element.selectionEnd === 0 && !window.getSelection()?.anchorNode?.contains(element)
}

export function useInlineQuotes(
  field: RefObject<HTMLTextAreaElement | null>,
  options: {
    /** The chat, and whether it's an edit: another one's quotes are never brought back here. */
    box: string
    props: MessageBoxProps
    /** What's current for this conversation. */
    latest: RefObject<MessageBoxProps>
    /** Where the cursor last was in the box, kept once it's left. */
    leftAt: RefObject<{ text: string; at: number } | null>
    /** Where the next change of the field's value puts the cursor. */
    cursorAt: RefObject<number | null>
  }
) {
  const { box, props, latest, leftAt, cursorAt } = options
  const mirror = useRef<HTMLDivElement>(null)
  /** Every quote this box has held, by its token: undo brings them back. */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const held = useMemo(() => new Map<string, DraftQuote>(), [box])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const history = useMemo(() => new FieldHistory(), [box])
  const pieces = useMemo(() => fieldPieces(props.text, props.quotes), [props.text, props.quotes])
  const value = pieces.map((piece) => piece.text).join('')
  const tokens = pieces.filter((piece): piece is QuotePiece => piece.quote !== null)
  const current = useRef({ value, tokens })
  /** The quote being looked at, by its place among them. */
  const [inspected, setInspected] = useState<{ box: string; index: number } | null>(null)

  useEffect(() => {
    current.current = { value, tokens }
    for (const { quote } of tokens) held.set(quoteToken(quote), quote)
  })
  const known = () => {
    for (const quote of latest.current.quotes.filter(isInline)) held.set(quoteToken(quote), quote)
    return [...held.values()]
  }

  /** The field's new value, typed or put together here. `caret`: where the cursor goes, when the field doesn't have it there already. */
  const put = (next: string, caret: number | null) => {
    const now = latest.current
    const all = known()
    const read = readField(next, all)
    if (caret !== null) cursorAt.current = settledCaret(next, caret, all)
    else if (fieldText(read.text, read.quotes) !== next) cursorAt.current = settledCaret(next, field.current?.selectionEnd ?? next.length, all)
    // Its words first: they move the quotes with them, and then each is put exactly.
    now.onText(read.text)
    if (read.quotes.length > 0 || now.quotes.some(isInline)) now.onQuotes([...now.quotes.filter((quote) => !isInline(quote)), ...read.quotes])
  }

  /** The same, as a step to undo. `event`: the browser's, when it made the change. */
  const change = (next: string, caret: number | null = null, event?: Event) => {
    if (!isWebKit()) return put(next, caret)
    const before = fieldText(latest.current.text, latest.current.quotes)
    const read = readField(next, known())
    const after = fieldText(read.text, read.quotes)
    const { inputType, isComposing } = (event ?? {}) as Partial<InputEvent>
    if (inputType?.startsWith('history')) history.reset(after)
    else history.add(before, after, isComposing)
    put(next, caret)
  }

  /** Whether undo or redo is this box's own here, and done. */
  const takeHistory = (by: -1 | 1 | null): boolean => {
    const element = field.current
    if (by === null || !element || !isWebKit()) return false
    const marks = known().map(quoteToken)
    const hasQuote = (text: string) => marks.some((token) => text.includes(token))
    if (!hasQuote(element.value) && !history.some(hasQuote)) return false
    const step = history.step(element.value, by)
    if (step) put(step.value, step.caret)
    // With no step left it's still taken: the browser's own would empty the box.
    return true
  }

  // Edit-menu and touch undo can arrive without a key. When the browser
  // offers a cancellable edit, give it the same boundaries as ⌘Z.
  const beforeHistory = useEffectEvent((event: InputEvent) => {
    if (!event.cancelable || event.isComposing) return
    const by = event.inputType === 'historyUndo' ? -1 : event.inputType === 'historyRedo' ? 1 : null
    if (by && takeHistory(by)) event.preventDefault()
  })
  useEffect(() => {
    const element = field.current
    if (!element || !isWebKit()) return
    element.addEventListener('beforeinput', beforeHistory)
    return () => element.removeEventListener('beforeinput', beforeHistory)
  }, [field, box])

  /** Puts `words` in place of what's selected, as typing would; `''` deletes it. */
  const type = (words: string) => {
    const element = field.current
    if (!element) return
    const { value: before, selectionStart: start, selectionEnd: end } = element
    // The only way to change a field that its undo knows of.
    if (document.activeElement === element && typeof document.execCommand === 'function') {
      if (document.execCommand(words === '' ? 'delete' : 'insertText', false, words) && element.value !== before) return
    }
    change(before.slice(0, start) + words + before.slice(end), start + words.length)
  }

  const insert = (picked: DraftQuote) => {
    const element = field.current
    if (!element) return
    const quote = toldApart({ ...picked, at: 0 }, known())
    held.set(quoteToken(quote), quote)
    const before = element.value.slice(0, element.selectionStart)
    const after = element.value.slice(element.selectionEnd)
    type((before === '' || /\s$/.test(before) ? '' : ' ') + quoteToken(quote) + (/^\s/.test(after) ? '' : ' '))
  }
  const latestInsert = useRef(insert)
  useEffect(() => {
    latestInsert.current = insert
  })
  const { insertion } = props
  useEffect(() => {
    const quote = insertion?.quote
    const element = field.current
    if (!quote || !element) return
    insertion.take()
    if (document.activeElement !== element || isDisplaced(element)) {
      const left = leftAt.current?.text === element.value ? leftAt.current.at : element.value.length
      element.focus()
      element.setSelectionRange(left, left)
    } else {
      // Picking words elsewhere can leave the box focused with the page's selection outside it, where typing wouldn't land.
      element.setSelectionRange(element.selectionStart, element.selectionEnd)
    }
    // Once React is done with this render: it would put the field's old value back.
    queueMicrotask(() => latestInsert.current(quote))
  }, [insertion, field, leftAt])

  const noteCursor = useCallback(() => {
    const element = field.current
    if (element && !isDisplaced(element)) leftAt.current = { text: element.value, at: element.selectionEnd }
  }, [field, leftAt])

  // The cursor never rests inside a quote.
  const settleNow = useRef(() => {})
  useEffect(() => {
    let last = { start: 0, end: 0 }
    let pressing = false
    const settle = () => {
      const element = field.current
      if (!element || document.activeElement !== element || isDisplaced(element)) return
      noteCursor()
      if (pressing || element.value !== current.current.value) return
      const now = { start: element.selectionStart, end: element.selectionEnd }
      const next = offTokens(now, last, current.current.tokens)
      last = next
      if (next.start !== now.start || next.end !== now.end) element.setSelectionRange(next.start, next.end, element.selectionDirection)
    }
    settleNow.current = settle
    const down = (event: Event) => {
      pressing = event.target === field.current
    }
    const up = () => {
      if (!pressing) return
      pressing = false
      settle()
    }
    document.addEventListener('selectionchange', settle)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
    return () => {
      document.removeEventListener('selectionchange', settle)
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
    }
  }, [field, noteCursor])

  /** Whether it took the key. */
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const element = event.currentTarget
    // The browser tells of the last key's move later than a quick next key comes, which would then type inside a quote.
    if (!event.nativeEvent.isComposing) settleNow.current()
    if (!event.nativeEvent.isComposing && takeHistory(historyKey(event.nativeEvent))) return true
    if (tokens.length === 0 || event.nativeEvent.isComposing || element.selectionStart !== element.selectionEnd) return false
    const at = element.selectionStart
    if ((event.key === 'Backspace' || event.key === 'Delete') && !event.metaKey) {
      const beside = tokens.find((token) => at === (event.key === 'Backspace' ? token.end : token.start))
      // The key then deletes what's selected, and undo brings it back whole.
      if (beside) element.setSelectionRange(beside.start, beside.end)
      return false
    }
    if (event.key === 'ArrowDown' && event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      // The one before the cursor, over the space that follows it too.
      const index = tokens.findLastIndex((token) => token.start <= at && (at <= token.end || (at === token.end + 1 && element.value[token.end] === ' ')))
      if (index < 0) return false
      setInspected({ box, index })
      return true
    }
    return false
  }

  const copy = (event: ClipboardEvent<HTMLTextAreaElement>): boolean => {
    const { value: all, selectionStart, selectionEnd } = event.currentTarget
    const picked = all.slice(selectionStart, selectionEnd)
    const { quotes } = readField(picked, known())
    if (quotes.length === 0) return false
    event.preventDefault()
    event.clipboardData.setData('text/plain', plainText(picked, known()))
    event.clipboardData.setData(clipboardType, JSON.stringify({ value: picked, quotes }))
    return true
  }

  /** Whether the clipboard had quotes, which are now in the box. An edit sends text alone, so it takes the words. */
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>): boolean => {
    if (props.editing) return false
    const pasted = clipboardQuotes(event.clipboardData.getData(clipboardType))
    if (!pasted) return false
    event.preventDefault()
    const read = readField(pasted.value, pasted.quotes)
    const quotes = read.quotes.map((quote) => {
      const own = toldApart(quote, known())
      held.set(quoteToken(own), own)
      return own
    })
    type(fieldText(read.text, quotes))
    return true
  }

  /** The quote drawn under a point. */
  const at = (x: number, y: number): number => {
    const drawn = [...(mirror.current?.querySelectorAll('.inline-quote') ?? [])]
    return drawn.findIndex((words) => [...words.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom))
  }
  const onClick = (event: MouseEvent<HTMLTextAreaElement>) => {
    if (tokens.length === 0 || event.currentTarget.selectionStart !== event.currentTarget.selectionEnd) return
    const index = at(event.clientX, event.clientY)
    if (index >= 0) setInspected({ box, index })
  }
  /** The field is over the quotes and takes the pointer, so they're told of it. */
  const point = (event: PointerEvent<HTMLTextAreaElement>, how: 'move' | 'down' | 'up' | 'leave') => {
    const under = tokens.length === 0 || how === 'leave' ? -1 : at(event.clientX, event.clientY)
    event.currentTarget.style.cursor = under >= 0 && event.pointerType !== 'touch' ? 'pointer' : ''
    mirror.current?.querySelectorAll('.inline-quote').forEach((words, index) => {
      words.toggleAttribute('data-over', index === under && event.pointerType !== 'touch')
      // Dragged off, it's a selection, not a press.
      if (how !== 'move' || index !== under) words.toggleAttribute('data-pressed', how === 'down' && index === under)
    })
  }
  const pointer = {
    onPointerMove: (event: PointerEvent<HTMLTextAreaElement>) => point(event, 'move'),
    onPointerDown: (event: PointerEvent<HTMLTextAreaElement>) => point(event, 'down'),
    onPointerUp: (event: PointerEvent<HTMLTextAreaElement>) => point(event, 'up'),
    onPointerLeave: (event: PointerEvent<HTMLTextAreaElement>) => point(event, 'leave'),
    onPointerCancel: (event: PointerEvent<HTMLTextAreaElement>) => point(event, 'leave')
  }

  const remove = (index: number) => {
    const element = field.current
    const token = tokens[index]
    setInspected(null)
    if (!element || !token) return
    element.focus()
    // With the space it came with.
    const spaced = element.value[token.end] === ' ' && (token.start === 0 || /\s/.test(element.value[token.start - 1]))
    element.setSelectionRange(token.start, token.end + (spaced ? 1 : 0))
    type('')
  }

  /** Lays what's drawn of quotes under the field's own lines, wherever it's scrolled. */
  const align = () => {
    const element = field.current
    const drawn = mirror.current
    if (!element || !drawn) return
    const lines = drawn.firstElementChild as HTMLElement
    // Without the scroll bar, which takes from the lines.
    lines.style.width = `${element.clientWidth}px`
    drawn.scrollTop = element.scrollTop
  }

  return {
    /** The field's value: your words with the quotes' tokens among them. */
    value,
    pieces,
    tokens,
    mirror,
    change,
    align,
    remove,
    inspected: inspected?.box === box && inspected.index < tokens.length ? inspected.index : null,
    closeInspector: () => setInspected(null),
    onBlur: noteCursor,
    onKeyDown,
    onPaste,
    onCopy: (event: ClipboardEvent<HTMLTextAreaElement>) => void copy(event),
    onCut: (event: ClipboardEvent<HTMLTextAreaElement>) => {
      if (copy(event)) type('')
    },
    onClick,
    pointer
  }
}
