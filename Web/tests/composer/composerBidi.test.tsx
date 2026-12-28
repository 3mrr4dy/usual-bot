// @vitest-environment jsdom
import { act, type FormEvent } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fieldDirection, shownDirection, useFieldDirection } from '@/features/composer/composerBidi'

describe('the direction of the message field', () => {
  it.each([
    ['nothing typed', '', 'auto'],
    ['digits alone', '123', 'auto'],
    ['Arabic with closing punctuation', 'كيف حالك؟', 'rtl'],
    ['English', 'How are you?', 'ltr'],
    ['Arabic lines and a new empty one', 'السطر الأول\nالسطر الثاني\n', 'rtl'],
    ['Arabic beside an English line', 'شغل هذا الأمر\nnpm run build', 'auto'],
    ['a command with an Arabic argument', '/retry اكتب الرد مرة أخرى', 'rtl'],
    ['a path before Arabic', '~/notes/today.md راجع هذا الملف', 'rtl'],
    ['a mention before Arabic', '@coder راجع هذا الملف', 'rtl']
  ])('%s', (_, text, direction) => {
    expect(fieldDirection(text)).toBe(direction)
  })

  it('reads a shown message as one run', () => {
    expect(shownDirection('السطر الأول\nالسطر الثاني')).toBe('rtl')
  })
})

describe('typing', () => {
  let root: Root
  let host: HTMLElement
  let typed: string[]

  function Field({ text }: { text: string }) {
    const direction = useFieldDirection(text)
    return <textarea {...direction} value={text} onChange={(event: FormEvent<HTMLTextAreaElement>) => typed.push(event.currentTarget.value)} />
  }
  const show = (text: string) => act(() => root.render(<Field text={text} />))
  const field = () => host.querySelector('textarea')!
  const compose = (type: 'compositionstart' | 'compositionend') => act(() => void field().dispatchEvent(new CompositionEvent(type, { bubbles: true })))

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    typed = []
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    host.remove()
  })

  it('follows the draft when you switch chats, and leaves its text alone', () => {
    show('مرحبا')
    expect(field().dir).toBe('rtl')
    show('Hello')
    expect(field().dir).toBe('ltr')
    show('')
    expect(field().dir).toBe('auto')
    show('مرحبا (abc)!')
    expect(field().value).toBe('مرحبا (abc)!')
    expect(typed).toEqual([])
  })

  it('holds still while an input method composes', () => {
    show('Hello')
    compose('compositionstart')
    show('مرحبا')
    expect(field().dir).toBe('ltr')
    compose('compositionend')
    expect(field().dir).toBe('rtl')
  })
})
