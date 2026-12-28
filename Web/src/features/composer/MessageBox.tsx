/**
 * Port of UsualUI/Thread/MessageBox.swift, with ComposerLayout.swift, TypedLineBreak.swift and the
 * web's side of TypingFocus.swift and PastedAttachments.swift.
 *
 * The message box shared by chats and rooms: a pill with +, the text, the mic and the main button on
 * one line. It opens into a rounded box, the text over the buttons, once the text wraps, a file, a
 * quote or an edit joins it, or you type on a phone; the buttons keep their places at its foot. `/`
 * offers skills and commands, and in rooms `@` suggests members to mention. A long paste goes as a
 * text file (`longPaste.ts`).
 * InlinePredictions.swift isn't ported: the browser or the system offers its own.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { VisibleArea } from '@/components/ui/VisibleArea'
import { DictationButton } from '@/features/voice/DictationButton'
import { Snippets } from '@/features/snippets/Snippets'
import { isAppleKeyboard } from '@/features/shell/keyboard'
import { useShortcut } from '@/features/shell/useShortcuts'
import { cn } from '@/lib/utils'
import { AttachButton } from '@/features/composer/AttachButton'
import { AttachmentChips } from '@/features/composer/AttachmentChips'
import { pastesGoAsText, puttingBack, useLongPaste, withPastes } from '@/features/composer/longPaste'
import { addScreenSnapshot, canSnapshotScreen } from '@/features/composer/screenSnapshot'
import { MainButton, mainButtonKind, offersQueue, QueueButton, type SendState } from '@/features/composer/ComposerButtons'
import { approvalKeyChoice } from '@/features/composer/approvalKeys'
import { fitField, tallestField, useCapsule, wrapsWithin } from '@/features/composer/capsule'
import { useFieldDirection } from '@/features/composer/composerBidi'
import { boxKeyDecision, usesTouch } from '@/features/composer/keys'
import { ignoreHeldReturn, useBoxFocus, usePastedFiles, usePrefill } from '@/features/composer/messageBoxHooks'
import type { MessageBoxProps } from '@/features/composer/messageBoxProps'
import { QuoteChips, ReplyChip } from '@/features/composer/QuoteChips'
import { hasReplies, quotedMessage } from '@/features/composer/quotes'
import { useCommandReturn } from '@/features/composer/sendKey'
import { complete, menuFor, menuText, returnPicks, slashWord, type Suggestion, withoutSavedPromptsCommand } from '@/features/composer/slash'
import { SuggestionMenu, suggestionOptionId } from '@/features/composer/SuggestionMenu'
import { useVoiceNoteRecorder, VoiceNoteCancelButton, VoiceNoteLevels, VoiceNoteProblem, VoiceNoteStopButton } from '@/features/composer/VoiceNoteParts'
import { isTooLarge } from '@/model/chat/attachment'
import { pictureNotesMessage } from '@/model/chat/markup'
import { VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { useGateway } from '@/model/react'
import '@/features/composer/composer.css'

/** Up to eight lines, then a scroll bar. */
const maxLines = 8
const noUploads = new Map<string, never>()

export function MessageBox(props: MessageBoxProps) {
  const { text, onText, attaching, quotes, editing, phone } = props
  const field = useRef<HTMLTextAreaElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const direction = useFieldDirection(text)
  const listId = useId()
  const commandReturn = useCommandReturn()
  const [highlighted, setHighlighted] = useState(0)
  /** Escape closes the menu until you type again. */
  const [dismissedText, setDismissedText] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const [dictating, setDictating] = useState(false)
  /** The text is more than fits on one line beside the buttons. */
  const [wrapped, setWrapped] = useState(false)
  /** The next text change puts the cursor at its end, so you type on where a pick or prefill ended. */
  const cursorToEnd = useRef(false)
  /** Where the cursor was when the box last lost focus, and in what text: a saved prompt goes there. */
  const leftAt = useRef<{ text: string; at: number } | null>(null)
  /** Where the next text change puts the cursor, after a saved prompt. */
  const cursorAt = useRef<number | null>(null)
  /** Saved Prompts just closed: a Return still held from the dialog mustn't send it. */
  const heldReturn = useRef(false)
  const gateway = useGateway(props.gatewayId)
  /** The text Saved Prompts opened for: leaving that chat, gateway or edit closes it. */
  const promptsKey = JSON.stringify([props.gatewayId, props.conversation, !!editing])
  const [promptsFor, setPromptsFor] = useState<string | null>(null)
  /** What's current for this conversation when an upload ends, rather than when it began; and what it last was once you're in another. */
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const latest = useMemo(() => ({ current: props }), [promptsKey])
  useLayoutEffect(() => {
    latest.current = props
  })

  const queueTip = `Send when this reply ends (${isAppleKeyboard() ? '⌥↵' : 'Alt+Enter'})`
  const wideSession = !phone && props.conversation.startsWith('session:')
  const fontSize = phone ? 17 : wideSession ? 16.5 : 15
  const lineHeight = phone ? 24 : wideSession ? 26 : 22
  const buttonSize = phone ? 34 : 28
  const buttonGap = phone ? 10 : 8
  // Wide: 8 around the buttons with the box's 1 px edge, so one line is 44 px, roomier than the header's (PR #178).
  const inset = phone ? 6 : wideSession ? 12 : 7
  const cornerRadius = wideSession ? 26 : buttonSize / 2 + (phone ? inset : inset + 1)
  const fieldPadding = phone ? 5 : 3
  const voiceNotes = useVoiceNoteRecorder(props.conversation, props.gatewayId, props.transcriptionContactId)
  const recordingNote = voiceNotes.recorder.isRecording

  const canOpenPrompts = !!gateway && !dictating && !recordingNote
  const menu = menuFor(text, { commands: props.commands?.list ?? null, mentions: props.mentions ?? [], dismissedText, savedPrompts: canOpenPrompts })
  const shownHighlight = Math.min(highlighted, Math.max(menu.length - 1, 0))
  const isEmpty = text.trim() === ''
  const recording = dictating || recordingNote
  const hasNothingToSay = isEmpty && !hasReplies(quotes)
  const hasAttachments = (attaching?.attachments.length ?? 0) > 0
  const pastesAsText = !!attaching && !editing && pastesGoAsText(attaching.attachments, props.isRunning, attaching.canSend)
  const tooLarge = editing ? undefined : attaching?.attachments.find(isTooLarge)
  const canSubmit = !dictating && !voiceNotes.recorder.isSending && !tooLarge && (pastesAsText ? props.canSend : hasAttachments && !editing ? !!attaching?.canSend : props.canSend && !hasNothingToSay)
  const cantSend = dictating ? 'Wait for your words to arrive.' : tooLarge ? `${tooLarge.name} is too large to send. Remove it first.` : props.cantSend
  /** An empty box that hears you is all levels: the field, still focused, steps aside until there are words. */
  const fieldAside = recording && text === ''
  /** The text over the buttons, rather than between them. */
  const opened = !fieldAside && (wideSession || recording || wrapped || (phone && focused) || quotes.length > 0 || !!editing || hasAttachments)
  const hasLead = (!!attaching || !!gateway) && !dictating
  const sendState: SendState = {
    isUploading: !!attaching?.isUploading || voiceNotes.recorder.isSending,
    isRunning: props.isRunning,
    // Pastes going as text are words to send: they steer a reply rather than wait for it.
    hasNothingToSay: hasNothingToSay && !pastesAsText,
    hasAttachments: hasAttachments && !pastesAsText,
    dictating,
    inCall: !!props.inCall,
    canCall: !!props.startCall,
    canQueue: !!props.queue
  }
  const apple = isAppleKeyboard()

  const focus = () => field.current?.focus()
  const replaceText = (next: string) => {
    cursorToEnd.current = true
    onText(next)
  }
  useEffect(
    () => () => {
      leftAt.current = null
      setPromptsFor(null)
    },
    [promptsKey]
  )
  const openPrompts = () => {
    ignoreHeldReturn()
    setPromptsFor(promptsKey)
  }
  // An input method's keys are its own; Safari marks some only with 229.
  useShortcut('savedPrompts', (event) => (event.keyCode === 229 ? false : openPrompts()), canOpenPrompts)
  /** A saved prompt joins what's typed, at the cursor or after it all; it never replaces or sends anything. */
  const insertPrompt = (prompt: string) => {
    const now = latest.current
    if (prompt === '' || JSON.stringify([now.gatewayId, now.conversation, !!now.editing]) !== promptsKey) return
    const box = field.current
    const cursor = box && box === document.activeElement ? box.selectionEnd : leftAt.current?.text === now.text ? leftAt.current.at : null
    const before = now.text.slice(0, cursor ?? now.text.length)
    const after = now.text.slice(before.length)
    const start = before + (before === '' || /\s$/.test(before) ? '' : cursor === null ? '\n\n' : ' ') + prompt
    longPaste.forgetUndo()
    cursorAt.current = start.length
    now.onText(start + (after === '' || /^\s/.test(after) || /\s$/.test(prompt) ? '' : ' ') + after)
    focus()
  }
  const longPaste = useLongPaste({
    text,
    replaceText,
    attachments: attaching?.attachments ?? null,
    add: (files) => attaching?.add(files),
    remove: (file) => attaching?.remove(file),
    takesPastes: !editing && !dictating,
    apple
  })

  // Grows with the text. Text that wraps beside the buttons gets the whole width, over them; the same
  // measure takes it back, so the box never goes to and fro over a word.
  const fit = () => {
    if (!field.current || !box.current) return
    const beside = [hasLead, offersQueue(sendState), !props.inCall, true].filter(Boolean).length * (buttonSize + buttonGap)
    setWrapped(wrapsWithin(field.current, box.current, box.current.clientWidth - inset * 2 - beside, lineHeight + fieldPadding * 2))
    fitField(field.current, box.current, tallestField(maxLines, lineHeight, fieldPadding))
  }
  useCapsule({ box, surface, field }, { conversation: promptsKey, lineHeight, padding: fieldPadding, refit: fit })
  useLayoutEffect(() => {
    const element = field.current
    if (!element) return
    fit()
    if (cursorToEnd.current) {
      cursorToEnd.current = false
      element.setSelectionRange(text.length, text.length)
      // Setting the cursor doesn't bring it into view past eight lines.
      element.scrollTop = element.scrollHeight
    }
    if (cursorAt.current !== null) {
      element.setSelectionRange(cursorAt.current, cursorAt.current)
      cursorAt.current = null
    }
    // `fit` reads only what's listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, lineHeight, fieldPadding, opened, fieldAside])

  const shownMenuText = menuText(text)
  useEffect(() => {
    setHighlighted(0)
    setDismissedText((dismissed) => (dismissed === shownMenuText ? dismissed : null))
  }, [shownMenuText])

  // The menu reads the gateway's list each time it opens, so a skill switched on a moment ago shows.
  const slashOpen = !!props.commands && slashWord(shownMenuText) !== null
  const load = props.commands?.load
  useEffect(() => {
    if (slashOpen) load?.()
    // Only on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slashOpen])

  useBoxFocus(field, { conversation: props.conversation, phone, quoteCount: quotes.length, requests: props.focusRequests, toEnd: () => (cursorToEnd.current = true) })
  usePrefill(field, props.prefill, text, replaceText)
  usePastedFiles(field, attaching?.add)

  const pick = (item: Suggestion) => {
    if (item.kind === 'command' && item.local) longPaste.forgetUndo()
    replaceText(complete(text, item))
    focus()
    if (item.kind === 'command' && item.local) openPrompts()
  }

  const submit = (queueing = false) => {
    // Return while a voice note records stops it; it then waits in the box with the rest.
    if (recordingNote) return void voiceNotes.recorder.finish()
    const withoutCommand = canOpenPrompts ? withoutSavedPromptsCommand(text, props.commands?.list ?? null) : null
    if (withoutCommand !== null) {
      longPaste.forgetUndo()
      replaceText(withoutCommand)
      openPrompts()
      return
    }
    if (!canSubmit) {
      if ((!hasNothingToSay || hasAttachments) && cantSend) announce(cantSend)
      return
    }
    if (attaching && pastesAsText) {
      // Long pastes that can't go as files now go as text: to wait offline, or to steer.
      const pastes = attaching.attachments
      const message = quotedMessage(quotes, text)
      longPaste.forgetUndo()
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
      void voiceNotes.recorder
        .message(pictureNotesMessage(quotedMessage(quoted, draft), files), files)
        .then((message) => attaching.send(message, files))
        .then((ok) => {
          if (!ok) return
          if (latest.current.text === draft) latest.current.onText('')
          // Quotes added while the files went up wait for the next message.
          latest.current.onQuotes(latest.current.quotes.filter((quote) => !quoted.some((sent) => JSON.stringify(sent) === JSON.stringify(quote))))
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

  /** By touch, sending puts the keyboard away, so the chat has the screen for your message and the reply. */
  const putKeyboardAway = () => {
    if (usesTouch()) field.current?.blur()
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!event.repeat) heldReturn.current = false
    if (heldReturn.current && event.key === 'Enter') {
      event.preventDefault()
      return
    }
    if (longPaste.takeUndo(event.nativeEvent)) {
      event.preventDefault()
      return
    }
    const boxEmpty = text === '' && quotes.length === 0 && !hasAttachments && !editing && menu.length === 0 && !dictating
    const approval = props.approvalKeys && !usesTouch() ? approvalKeyChoice(event.nativeEvent, boxEmpty, props.approvalKeys.choices) : null
    if (approval) {
      event.preventDefault()
      props.approvalKeys?.answer(approval)
      return
    }
    const decision = boxKeyDecision(
      event.nativeEvent,
      {
        menuCount: menu.length,
        returnPicks: menu.length > 0 && returnPicks(text, menu[shownHighlight]),
        commandReturn,
        touch: usesTouch(),
        editing: !!editing,
        quotes: quotes.length
      },
      isAppleKeyboard()
    )
    switch (decision.kind) {
      case 'ignore':
      case 'lineBreak':
        return
      case 'pick':
        pick(menu[shownHighlight])
        break
      case 'move':
        setHighlighted((shownHighlight + decision.by + menu.length) % menu.length)
        break
      case 'closeMenu':
        setDismissedText(shownMenuText)
        break
      case 'send':
        submit(decision.queueing)
        break
      case 'stopEditing':
        editing?.stop()
        cursorToEnd.current = true
        break
      case 'dropQuote':
        props.onQuotes(quotes.slice(0, -1))
        break
    }
    event.preventDefault()
  }

  const kind = mainButtonKind(sendState)
  const main = {
    uploading: { label: 'Sending', run: () => undefined },
    stop: { label: props.stopLabel, tip: `${props.stopLabel} (${apple ? '⌘.' : 'Ctrl+.'})`, run: props.stop },
    call: { label: 'Start a voice call', run: () => props.startCall?.() },
    queue: { label: 'Queue', tip: queueTip, run: () => submit(true) },
    send: { label: 'Send', run: () => submit() }
  }[kind]
  const mainGreyed = (kind === 'send' || kind === 'queue') && !canSubmit
  const placeholder = quotes.length > 0 ? 'Reply…' : props.placeholder

  return (
    <div className="relative">
      {phone && focused && <VisibleArea />}
      {menu.length > 0 && <SuggestionMenu id={listId} items={menu} highlighted={shownHighlight} highlight={setHighlighted} pick={pick} />}
      <div className={cn('composer-box relative', !phone && 'composer-wide')}>
        <div ref={surface} aria-hidden="true" className="composer-capsule" style={{ borderRadius: cornerRadius }} />
        <div
          ref={box}
          // The clear border keeps what's inside clear of the capsule's.
          className="relative flex flex-col gap-1 border border-transparent"
          style={{ padding: inset }}
          // Anywhere in the box that isn't a button puts the cursor in the text.
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              event.preventDefault()
              focus()
            }
          }}
        >
          {quotes.length > 0 && <QuoteChips quotes={quotes} onChange={props.onQuotes} focusBox={focus} />}
          {editing && <ReplyChip text={editing.label} cancelLabel="Stop editing" onCancel={() => (editing.stop(), focus())} />}
          {attaching && hasAttachments && !editing && (
            <>
              <AttachmentChips
                key={promptsKey}
                attachments={attaching.attachments}
                onRemove={(file) => {
                  attaching.remove(file)
                  if (!usesTouch()) focus()
                }}
                voiceNotes={voiceNotes.recorder}
                uploads={attaching.uploads ?? noUploads}
                onReplace={attaching.update}
                pastes={{
                  save: (file, words) => {
                    longPaste.forgetUndo()
                    if (words === '') attaching.remove(file)
                    else attaching.update({ ...file, data: new Blob([words], { type: 'text/plain' }) })
                  },
                  putBack: (file, words) => {
                    longPaste.forgetUndo()
                    attaching.remove(file)
                    replaceText(puttingBack(latest.current.text, words))
                    focus()
                  }
                }}
              />
              {props.isRunning && !pastesAsText && (
                // Files can't join a running reply: they wait in the queue with the message, or, with no queue, for the reply to end.
                <p className="px-2 text-[12px] text-secondary-ink">
                  {props.queue ? 'These wait in the queue with your message, and go when the reply ends.' : 'Files go once the reply ends. Stop it to send them now.'}
                </p>
              )}
            </>
          )}
          <div
            className={cn('grid items-end gap-x-2', wideSession ? 'gap-y-3.5' : 'gap-y-1')}
            style={{
              gridTemplateColumns: 'auto minmax(0, 1fr) auto',
              gridTemplateAreas: [opened && '"text text text"', dictating ? '"trail trail trail"' : recordingNote ? '"lead note trail"' : opened ? '"lead . trail"' : hasLead ? '"lead text trail"' : '"text text trail"'].filter(Boolean).join(' ')
            }}
          >
            {hasLead && (
              <div className="flex" style={{ gridArea: 'lead' }}>
                {recordingNote ? (
                  <VoiceNoteCancelButton recorder={voiceNotes.recorder} size={buttonSize} done={focus} />
                ) : (
                  <AttachButton
                    phone={phone}
                    size={buttonSize}
                    onAdd={attaching?.add ?? null}
                    onVoiceNote={
                      attaching?.takesVoiceNotes && !props.inCall && !editing && !VoiceNoteRecorder.hasNote(attaching.attachments)
                        ? () => {
                            voiceNotes.start((files) => latest.current.attaching?.add(files))
                            // Return then stops it. A phone's keyboard stays down.
                            if (!usesTouch()) setTimeout(focus)
                          }
                        : null
                    }
                    onScreen={attaching && !phone && !editing && canSnapshotScreen() ? () => addScreenSnapshot(attaching.attachments, (files) => latest.current.attaching?.add(files), focus) : null}
                    onSavedPrompts={gateway ? openPrompts : null}
                  />
                )}
              </div>
            )}
            {recordingNote && (
              // How long and how loud, between the ✕ and Stop.
              <div className="flex min-w-0 self-center" style={{ gridArea: 'note' }}>
                <VoiceNoteLevels recorder={voiceNotes.recorder} />
              </div>
            )}
            <textarea
              ref={field}
              {...direction}
              rows={1}
              value={text}
              data-typing-target=""
              placeholder={placeholder}
              aria-label={placeholder}
              aria-keyshortcuts={commandReturn ? (apple ? 'Meta+Enter' : 'Control+Enter') : 'Enter'}
              role={menu.length > 0 ? 'combobox' : undefined}
              aria-expanded={menu.length > 0 ? true : undefined}
              aria-controls={menu.length > 0 ? listId : undefined}
              aria-autocomplete={menu.length > 0 ? 'list' : undefined}
              aria-activedescendant={menu.length > 0 ? suggestionOptionId(listId, shownHighlight) : undefined}
              onChange={(event) => {
                longPaste.forgetUndo()
                onText(event.target.value)
              }}
              onPaste={longPaste.onPaste}
              onKeyDown={onKeyDown}
              onFocus={() => setFocused(true)}
              onBlur={(event) => {
                setFocused(false)
                leftAt.current = { text: event.target.value, at: event.target.selectionEnd }
              }}
              className={cn('thin-scroll min-w-0 resize-none bg-transparent text-ink outline-none placeholder:text-secondary-ink/85', opened ? 'px-2' : !hasLead && 'pl-3', fieldAside && 'pointer-events-none absolute opacity-0')}
              style={{ gridArea: fieldAside ? undefined : 'text', fontSize, lineHeight: `${lineHeight}px`, paddingTop: fieldPadding, paddingBottom: fieldPadding }}
            />
            <div className="flex min-w-0 items-center" style={{ gridArea: 'trail', gap: buttonGap }}>
              {recordingNote ? (
                <VoiceNoteStopButton recorder={voiceNotes.recorder} size={buttonSize} done={focus} />
              ) : (
                <>
                  {/* Another chat's buttons come as they are, without the change. */}
                  <QueueButton key={`queue ${promptsKey}`} shown={offersQueue(sendState)} size={buttonSize} tip={queueTip} disabled={!canSubmit} onClick={() => submit(true)} />
                  {!props.inCall && (
                    <DictationButton gatewayId={props.gatewayId} size={buttonSize} contactId={props.transcriptionContactId} text={text} onChange={onText} onText={onText} onActiveChange={setDictating} />
                  )}
                  <MainButton
                    key={promptsKey}
                    kind={kind}
                    accent={props.accent}
                    phone={phone}
                    size={buttonSize}
                    label={main.label}
                    tip={mainGreyed ? (cantSend ?? undefined) : 'tip' in main ? main.tip : undefined}
                    disabled={mainGreyed || kind === 'uploading'}
                    onClick={main.run}
                  />
                </>
              )}
            </div>
          </div>
          <VoiceNoteProblem recorder={voiceNotes.recorder} />
        </div>
      </div>
      {gateway && (
        <Snippets
          key={promptsKey}
          open={promptsFor === promptsKey}
          onOpenChange={(open) => {
            setPromptsFor(open ? promptsKey : null)
            if (!open) heldReturn.current = true
            // Back to typing, without raising a phone's keyboard.
            if (!open && !usesTouch()) setTimeout(focus)
          }}
          gateway={gateway}
          insert={insertPrompt}
          draft={text}
        />
      )}
    </div>
  )
}
