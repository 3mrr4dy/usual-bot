// @vitest-environment jsdom
/** Words quoted inside the message box: how short they show, how they stay whole, and what undo, paste and a switch of chats do to them. */
import { act, useMemo, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fieldPieces, fieldText, offTokens, plainText, quoteLabel, quoteToken, readField, settledCaret, toldApart } from '@/features/composer/inlineQuotes'
import type { MessageBoxProps } from '@/features/composer/messageBoxProps'
import { quoteOfSelection } from '@/features/composer/quotes'
import { useInlineQuotes } from '@/features/composer/useInlineQuotes'
import { type DraftQuote, Drafts } from '@/model/drafts'

const quote = (words: string, at = 0, author = 'Tutor'): DraftQuote => ({ ...quoteOfSelection(author, words), at })

describe('what shows of a quote', () => {
  it.each([
    ['a few words', 'Your neighbour', 'Your neighbour'],
    ['five words at most', 'a b c d e f g', 'a b c d e…'],
    ['a line’s worth, cut inside a word', 'Postgres full-text search is enough at forty thousand pages', 'Postgres full-text s…'],
    ['one long word cut', 'https://docs.example.com/search/limits', 'https://docs.example…'],
    ['code on one line', 'if full:\n    clean()', 'if full: clean()'],
    ['Arabic', 'ابعتلي رابط الموقع أول ما يخلص', 'ابعتلي رابط الموقع أ…'],
    ['Arabic with a Latin name', 'شغّل deploy.sh بعد خمس دقائق وراجع النتيجة', 'شغّل deploy.sh بعد خم…'],
    ['wide letters as two', '漢'.repeat(20), '漢'.repeat(10) + '…']
  ])('is %s', (_, words, label) => expect(quoteLabel(quote(words))).toBe(label))

  it('holds a token together: nothing in it breaks a line, and it reads its own way', () => {
    expect(quoteToken(quote('Your neighbour asks'))).toBe('\u2066\u2007\u2007“Your\u00a0neighbour\u00a0asks”\u202f\u2069')
    expect(quoteToken(quote('شغّل الأمر'))[0]).toBe('\u2067')
  })
})

describe('the field’s text', () => {
  const a = quote('Your neighbour', 3)
  const b = quote('شغّل deploy.sh بعد خمس دقائق', 10)
  const text = 'Is  right? و'
  const value = fieldText(text, [b, a])

  it('goes there and back as it was', () => {
    expect(value).toBe(`Is ${quoteToken(a)} right?${quoteToken(b)} و`)
    expect(readField(value, [a, b])).toEqual({ text, quotes: [a, b] })
    expect(readField('No \u2066quotes\u2069 here', [])).toEqual({ text: 'No \u2066quotes\u2069 here', quotes: [] })
  })

  it('drops a quote with any piece missing or typed into, and none of the words round it', () => {
    const [start, end] = [3, 3 + quoteToken(a).length]
    const known = [a, b]
    for (const broken of [value.slice(0, end - 1) + value.slice(end), value.slice(0, start) + value.slice(start + 1), value.slice(0, start + 5) + value.slice(start + 9)]) {
      expect(readField(broken, known)).toEqual({ text, quotes: [b] })
    }
    expect(readField(value.slice(0, start + 6) + 'xyz' + value.slice(start + 6), known).text).toBe('Is xyz right? و')
    // A phone's Backspace leaves the cursor where the quote was.
    expect(settledCaret(value.slice(0, end - 1) + value.slice(end), end - 1, known)).toBe(start)
  })

  it('tells two that look alike apart', () => {
    const first = quote('one two three four five six')
    const second = toldApart(quote('one two three four five seven'), [first])
    expect(quoteLabel(second)).toBe(quoteLabel(first))
    const both = quoteToken(first) + quoteToken(second)
    expect(readField(both, [first, second]).quotes.map((each) => each.lines[0].split(' ').at(-1))).toEqual(['six', 'seven'])
    expect(toldApart(quote('one two three four five six'), [first]).twin).toBeUndefined()
  })

  it('is copied to other apps in full', () => {
    const long = quote('one two three four five six seven', 4)
    expect(plainText(fieldText('Why ?', [long]), [long])).toBe('Why one two three four five six seven?')
  })
})

describe('the cursor', () => {
  const tokens = [{ start: 5, end: 15 }]
  const at = (spot: number) => ({ start: spot, end: spot })
  it('steps over a quote either way, and off the middle of one', () => {
    expect(offTokens(at(6), at(5), tokens)).toEqual(at(15))
    expect(offTokens(at(14), at(15), tokens)).toEqual(at(5))
    expect(offTokens(at(15), at(16), tokens)).toEqual(at(15))
  })
  it('selects a whole one and lets go of a whole one', () => {
    expect(offTokens({ start: 3, end: 6 }, { start: 3, end: 5 }, tokens)).toEqual({ start: 3, end: 15 })
    expect(offTokens({ start: 3, end: 14 }, { start: 3, end: 15 }, tokens)).toEqual({ start: 3, end: 5 })
    expect(offTokens({ start: 14, end: 20 }, { start: 15, end: 20 }, tokens)).toEqual({ start: 5, end: 20 })
  })
})

describe('in the box', () => {
  let root: Root
  let host: HTMLElement
  let drafts: Drafts
  let inserting: DraftQuote | null

  /** The field as MessageBox has it, over a real draft. */
  function Box({ chat }: { chat: string }) {
    const draft = drafts.entry(chat)
    const field = useRef<HTMLTextAreaElement>(null)
    const props = {
      text: draft.text,
      quotes: draft.quotes,
      onText: (text: string) => draft.setText(text),
      onQuotes: (quotes: DraftQuote[]) => draft.setQuotes(quotes),
      insertion: { quote: inserting, take: () => (inserting = null) }
    } as unknown as MessageBoxProps
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const latest = useMemo(() => ({ current: props }), [chat])
    latest.current = props
    const inline = useInlineQuotes(field, { box: chat, props, latest, leftAt, cursorAt })
    return <textarea ref={field} value={inline.value} onChange={(event) => inline.change(event.target.value, null, event.nativeEvent)} onKeyDown={(event) => inline.onKeyDown(event) && event.preventDefault()} onCopy={inline.onCopy} onCut={inline.onCut} onPaste={inline.onPaste} onBlur={inline.onBlur} />
  }
  const cursorAt = { current: null as number | null }
  const leftAt = { current: null as { text: string; at: number } | null }
  const field = () => host.querySelector('textarea')!
  const show = async (chat = 'a') => {
    await act(async () => root.render(<Box chat={chat} />))
    if (cursorAt.current !== null) field().setSelectionRange(cursorAt.current, cursorAt.current)
    cursorAt.current = null
  }
  const put = async (picked: DraftQuote, chat = 'a') => {
    inserting = picked
    await act(async () => root.render(<Box chat={chat} />))
    await show(chat)
  }
  /** The browser changing the field, as typing, undo or a phone's keyboard does. */
  const enter = async (value: string, caret = value.length) => {
    await act(async () => {
      field().focus()
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value)
      field().setSelectionRange(caret, caret)
      field().dispatchEvent(new Event('input', { bubbles: true }))
    })
    await show()
  }
  const clipboard = (type: 'copy' | 'cut' | 'paste', data: Map<string, string>) => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, { clipboardData: { getData: (kind: string) => data.get(kind) ?? '', setData: (kind: string, value: string) => data.set(kind, value) } })
    act(() => void field().dispatchEvent(event))
    return event
  }

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    drafts = new Drafts(null)
    inserting = null
    leftAt.current = null
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    await show()
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })

  it('goes in at the cursor, ready to type on, and the draft keeps clean words', async () => {
    await enter('Is right?', 2)
    // Selecting words in the chat takes the focus.
    field().setSelectionRange(2, 2)
    field().blur()
    await put(quote('Your neighbour'))
    const token = quoteToken(quote('Your neighbour'))
    expect(field().value).toBe(`Is ${token} right?`)
    expect(document.activeElement).toBe(field())
    expect(field().selectionStart).toBe(3 + token.length)
    expect(drafts.text('a')).toBe('Is  right?')
    expect(drafts.quotes('a')).toEqual([quote('Your neighbour', 3)])
  })

  it('goes in where the cursor was when words are picked with the box still focused', async () => {
    await enter('Is right?')
    field().setSelectionRange(3, 3)
    window.getSelection()!.collapse(host)
    act(() => void document.dispatchEvent(new Event('selectionchange')))
    // What Chromium then says of the box, the page's selection being elsewhere.
    const elsewhere = document.body.appendChild(document.createElement('p'))
    window.getSelection()!.collapse(elsewhere)
    field().setSelectionRange(0, 0)
    act(() => void document.dispatchEvent(new Event('selectionchange')))
    await put(quote('Your neighbour'))
    elsewhere.remove()
    expect(field().value).toBe(`Is ${quoteToken(quote('Your neighbour'))} right?`)
  })

  it('takes several, with your words between', async () => {
    await put(quote('one'))
    await enter(field().value + 'and')
    await put(quote('two'))
    expect(field().value).toBe(`${quoteToken(quote('one'))} and ${quoteToken(quote('two'))} `)
    expect(drafts.quotes('a').map((each) => [each.excerpt, each.at])).toEqual([['one', 0], ['two', 5]])
  })

  it('goes with one Backspace or Delete, and undo brings it back in full', async () => {
    const long = quote('one two three four five six seven')
    await put(long)
    const token = quoteToken(long)
    const press = (key: string) => act(() => void field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })))
    field().setSelectionRange(token.length, token.length)
    press('Backspace')
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, token.length])
    field().setSelectionRange(0, 0)
    press('Delete')
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, token.length])

    await enter(' ')
    expect(drafts.quotes('a')).toEqual([])
    await enter(token + ' ')
    expect(drafts.quotes('a')).toEqual([long])
  })

  it('is never typed inside of, by a key that comes before the browser tells of the last one’s move', async () => {
    await put(quote('Your neighbour'))
    const end = quoteToken(quote('Your neighbour')).length
    act(() => void document.dispatchEvent(new Event('selectionchange')))
    field().setSelectionRange(end - 1, end - 1)
    act(() => void field().dispatchEvent(new KeyboardEvent('keydown', { key: 'o', bubbles: true, cancelable: true })))
    expect(field().selectionStart).toBe(0)
  })

  it('has undo steps of its own in WebKit, which runs them all into one, and leaves a box without quotes to the browser', async () => {
    // jsdom names Apple as its vendor too.
    expect(navigator.vendor).toMatch(/^Apple/)
    const press = async (shiftKey = false) => {
      const event = new KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey, bubbles: true, cancelable: true })
      await act(async () => void field().dispatchEvent(event))
      await show()
      return event.defaultPrevented
    }
    await enter('Is ')
    expect(await press()).toBe(false)
    await put(quote('Your neighbour'))
    const token = quoteToken(quote('Your neighbour'))
    await enter(`Is ${token}`)
    await enter('Is ')
    expect(await press()).toBe(true)
    expect(field().value).toBe(`Is ${token}`)
    expect(field().selectionStart).toBe(3 + token.length)
    expect(drafts.quotes('a')).toEqual([quote('Your neighbour', 3)])
    await press()
    expect(field().value).toBe(`Is ${token} `)
    await press(true)
    expect(field().value).toBe(`Is ${token}`)
    for (let step = 0; step < 6; step += 1) expect(await press()).toBe(true)
    expect(field().value).toBe('')
    expect(drafts.quotes('a')).toEqual([])
  })

  it('keeps the draft on a cancellable menu undo and redo without keyboard events', async () => {
    const edit = async (inputType: string) => {
      const event = new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true })
      await act(async () => void field().dispatchEvent(event))
      await show()
      expect(event.defaultPrevented).toBe(true)
    }
    await enter('سؤال ')
    await put(quote('النص المحدد'))
    const withQuote = field().value
    await edit('historyUndo')
    expect(field().value).toBe('سؤال ')
    await edit('historyRedo')
    expect(field().value).toBe(withQuote)
    expect(drafts.quotes('a')).toEqual([quote('النص المحدد', 5)])
  })

  it('goes whole when a phone takes one letter of it', async () => {
    await put(quote('Your neighbour'))
    await enter(field().value.replace('\u2069', ''), field().value.length - 2)
    expect(field().value).toBe(' ')
    expect(drafts.quotes('a')).toEqual([])
  })

  it('is cut and pasted whole, here or in another chat, and as words elsewhere', async () => {
    const long = quote('one two three four five six seven')
    await put(long)
    const data = new Map<string, string>()
    field().setSelectionRange(0, field().value.length)
    expect(clipboard('cut', data).defaultPrevented).toBe(true)
    await show()
    expect(data.get('text/plain')).toBe('one two three four five six seven ')
    expect(field().value).toBe('')
    await show('b')
    act(() => field().focus())
    clipboard('paste', data)
    await show('b')
    expect(drafts.quotes('b')).toEqual([long])
    expect(drafts.quotes('a')).toEqual([])
    // Ordinary words are the browser's to copy.
    drafts.setText('c', 'plain')
    await show('c')
    field().select()
    expect(clipboard('copy', new Map()).defaultPrevented).toBe(false)
  })

  it('stays with its own chat, and its marks mean nothing in another', async () => {
    await put(quote('Your neighbour'))
    const token = field().value
    await show('b')
    expect(field().value).toBe('')
    expect(fieldPieces(drafts.text('b'), drafts.quotes('b'))).toEqual([])
    await show('a')
    expect(field().value).toBe(token)
  })
})
