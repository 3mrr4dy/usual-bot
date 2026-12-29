/**
 * What Send does with what's in the message box (`MessageBox.tsx`): says why it can't go yet, or sends
 * long pastes as text, files with the message, or the message alone, and empties the box.
 */
import type { RefObject } from 'react'
import { announce } from '@/components/announce'
import { usesTouch } from '@/features/composer/keys'
import { withPastes } from '@/features/composer/longPaste'
import type { MessageBoxProps } from '@/features/composer/messageBoxProps'
import { quotedMessage, withoutSent } from '@/features/composer/quotes'
import { pictureNotesMessage } from '@/model/chat/markup'
import type { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'

export function sendDraft(
  props: MessageBoxProps,
  options: {
    field: RefObject<HTMLTextAreaElement | null>
    /** What's current for this conversation when an upload ends, rather than when it began. */
    latest: RefObject<MessageBoxProps>
    recorder: VoiceNoteRecorder
    canSubmit: boolean
    /** Why not, when there's a reason to give. */
    cantSend: string | null
    hasNothingToSay: boolean
    hasAttachments: boolean
    /** The files are all long pastes that go as text. */
    pastesAsText: boolean
    /** Send when the reply ends, where there's a queue. */
    queueing: boolean
    forgetPasteUndo: () => void
  }
) {
  const { text, onText, attaching, quotes, editing } = props
  const { field, latest, recorder, canSubmit, cantSend, hasNothingToSay, hasAttachments, pastesAsText, queueing, forgetPasteUndo } = options
  if (!canSubmit) {
    if ((!hasNothingToSay || hasAttachments) && cantSend) announce(cantSend)
    return
  }
  /** By touch, sending puts the keyboard away, so the chat has the screen for your message and the reply. */
  const putKeyboardAway = () => {
    if (usesTouch()) field.current?.blur()
  }

  if (attaching && pastesAsText) {
    // Long pastes that can't go as files now go as text: to wait offline, or to steer.
    const pastes = attaching.attachments
    const message = quotedMessage(quotes, text)
    forgetPasteUndo()
    attaching.sent(pastes)
    onText('')
    if (quotes.length > 0) props.onQuotes([])
    putKeyboardAway()
    void withPastes(message, pastes).then((full) => (queueing && props.queue ? props.queue(full) : props.send(full)))
    return
  }
  if (attaching && hasAttachments && !editing) {
    // Text and files leave together once every file is up; a failure keeps both here.
    const draft = text
    const files = attaching.attachments
    const quoted = quotes
    putKeyboardAway()
    // Notes on marked-up pictures go as text: the Bot reads them with the numbered pins. A voice
    // note's words go after them, once the Bot's speech-to-text has them.
    void recorder
      .message(pictureNotesMessage(quotedMessage(quoted, draft), files), files)
      .then((message) => attaching.send(message, files))
      .then((ok) => {
        if (!ok) return
        if (latest.current.text === draft) latest.current.onText('')
        // Quotes added while the files went up wait for the next message.
        latest.current.onQuotes(withoutSent(latest.current.quotes, quoted))
        attaching.sent(files)
      })
    return
  }
  // Emptied before it goes: sending an edit ends it, and the box is then your draft's again.
  const message = quotedMessage(quotes, text)
  onText('')
  if (queueing && props.queue) props.queue(message)
  else props.send(message)
  if (quotes.length > 0) props.onQuotes([])
  putKeyboardAway()
}
