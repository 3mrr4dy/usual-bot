/** What the message box does on its own: takes the keyboard, text given back to it, and pasted files. */
import { type RefObject, useEffect, useRef, useState } from 'react'
import { attachmentsFrom, pastedFiles } from '@/features/composer/attachments'
import { usesTouch } from '@/features/composer/keys'
import type { MessageBoxProps } from '@/features/composer/messageBoxProps'
import { isEditable } from '@/features/shell/useShortcuts'
import type { Attachment } from '@/model/chat/attachment'

type Field = RefObject<HTMLTextAreaElement | null>

/**
 * On phones a focused field occupies two rows. When focus moves straight
 * to the work summary, collapsing that row moves the button under a tap.
 * Keep its space until the reader leaves the button, but release the
 * keyboard and its viewport adjustments immediately.
 */
export function useBoxLayout(phone: boolean, conversation: string) {
  const [focused, setFocused] = useState(false)
  const [reading, setReading] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!reading) return
    const release = () => setReading(null)
    if (!phone || document.activeElement !== reading) return release()
    reading.addEventListener('blur', release)
    return () => reading.removeEventListener('blur', release)
  }, [reading, phone, conversation])
  return {
    focused,
    expanded: phone && (focused || reading !== null),
    focusField: () => setFocused(true),
    leaveField: (next: EventTarget | null) => {
      setFocused(false)
      setReading(phone && next instanceof HTMLElement && next.matches('[data-turn-work] > button') ? next : null)
    }
  }
}

/** Focuses the box when a chat opens, a quote is added, or something asks (Edit). `toEnd` puts the cursor after the text. */
export function useBoxFocus(field: Field, { conversation, phone, quoteCount, requests, toEnd }: { conversation: string; phone: boolean; quoteCount: number; requests: number; toEnd: () => void }) {
  // Opening a chat is for typing in it; on a phone that would raise the keyboard. A chat opened
  // from the sidebar's rows leaves focus there, so ↑/↓ goes on moving through the chats; typing
  // still lands here (the shell's useTypingFocus), as on the Mac.
  useEffect(() => {
    if (phone || usesTouch()) return
    if (document.activeElement instanceof Element && document.activeElement.closest('[data-contact-id]')) return
    field.current?.focus({ preventScroll: true })
  }, [field, phone, conversation])

  // Another chat's quotes aren't news: only one added here is for typing on.
  const previous = useRef({ conversation, quoteCount })
  useEffect(() => {
    if (previous.current.conversation === conversation && quoteCount > previous.current.quoteCount) field.current?.focus()
    previous.current = { conversation, quoteCount }
  }, [field, conversation, quoteCount])

  // Nor is a request the chat had before you came back to it.
  const answered = useRef({ conversation, requests })
  useEffect(() => {
    if (answered.current.conversation === conversation && requests > answered.current.requests) {
      toEnd()
      field.current?.focus()
    }
    answered.current = { conversation, requests }
    // `toEnd` only marks where the cursor goes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [field, conversation, requests])
}

/**
 * Text given back: ahead of anything typed since, so neither is lost; an edit starts from it alone.
 * Taking it changes nothing the page watches, so the same words given twice still arrive: each
 * render's `prefill` is taken at most once.
 */
export function usePrefill(field: Field, prefill: MessageBoxProps['prefill'], text: string, replaceText: (text: string) => void) {
  const taken = useRef<MessageBoxProps['prefill']>(null)
  useEffect(() => {
    if (!prefill || prefill.text === null || taken.current === prefill) return
    taken.current = prefill
    const given = prefill.text
    prefill.take()
    replaceText(text.trim() === '' || !prefill.ahead ? given : given + '\n\n' + text)
    field.current?.focus()
  })
}

/** ⌘V of a copied file or picture attaches it, in the box or while nothing else takes typing. */
export function usePastedFiles(field: Field, add: ((files: Attachment[]) => void) | undefined) {
  const latest = useRef(add)
  useEffect(() => {
    latest.current = add
  })
  const takes = !!add
  useEffect(() => {
    if (!takes) return
    const listener = (event: ClipboardEvent) => {
      if (event.defaultPrevented || !event.clipboardData) return
      if (event.target !== field.current && isEditable(event.target)) return
      const files = pastedFiles(event.clipboardData)
      if (!files) return
      event.preventDefault()
      // The chat it was pasted in, even if you've left it by the time a photo is read.
      const put = latest.current
      void attachmentsFrom(files, true).then((picked) => put?.(picked))
      field.current?.focus()
    }
    window.addEventListener('paste', listener)
    return () => window.removeEventListener('paste', listener)
  }, [field, takes])
}

/** The Return that opens Saved Prompts, still held, mustn't choose a prompt there: its repeats stop here until a key goes up or another down. */
export function ignoreHeldReturn() {
  const listener = (event: KeyboardEvent) => {
    if (event.type === 'keydown' && event.repeat && event.key === 'Enter') {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    window.removeEventListener('keydown', listener, true)
    window.removeEventListener('keyup', listener, true)
  }
  window.addEventListener('keydown', listener, true)
  window.addEventListener('keyup', listener, true)
}
