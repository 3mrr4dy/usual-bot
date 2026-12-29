/**
 * Port of UsualUI/Thread/NewChat.swift: New Chat's confirmation and what it says when it couldn't
 * start, the quiet line at the top of a chat that started over, and an earlier chat, read-only.
 * Bot Chats only (`freshChat.ts`).
 */
import { LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { describeError } from '@/gateway/errors'
import { botAccent } from '@/features/composer/accent'
import { SheetForm } from '@/features/profile/SheetForm'
import type { ShellUI } from '@/features/shell/ShellContext'
import { dateText } from '@/features/thread/dateLabels'
import { EarlierChatReader } from '@/features/thread/EarlierChatReader'
import { earlierProblem, earlierSpan } from '@/features/thread/earlierTranscript'
import type { ChatThread } from '@/model/chat/ChatThread'
import { chatKeeps } from '@/model/chat/chatKeeps'
import { type EarlierChat, type EarlierTranscript, earlierChatTitle } from '@/model/chat/earlierChat'
import { readEarlierChat, readOlderMessages, startNewChat } from '@/model/chat/freshChat'
import { sessionLabels } from '@/model/chat/sessionLabels'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { useModel } from '@/model/observable'

/** Asks first, then starts a new chat with the Bot, and says why if it couldn't. */
export function askNewChat(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread) {
  shell.showDialog((close) => <NewChatDialog gateway={gateway} contact={contact} thread={thread} close={close} />)
}

function NewChatDialog({ gateway, contact, thread, close }: { gateway: GatewayModel; contact: Contact; thread: ChatThread; close: () => void }) {
  const [starting, setStarting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const name = contact.name
  const start = () => {
    setStarting(true)
    // Open until it's done, so nothing is sent to the chat being retired meanwhile.
    startNewChat(gateway, contact, thread).then(
      () => {
        announce(`New chat with ${name}`)
        close()
      },
      (error: unknown) => {
        setStarting(false)
        setProblem(describeError(error))
      }
    )
  }
  if (problem !== null) {
    return (
      <AlertDialog open onOpenChange={(open) => !open && close()}>
        <AlertDialogContent className="bg-floating shadow-float">
          <AlertDialogHeader>
            <AlertDialogTitle>Couldn’t start a new chat</AlertDialogTitle>
            <AlertDialogDescription>{problem}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>OK</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    )
  }
  return (
    <AlertDialog open onOpenChange={(open) => !open && !starting && close()}>
      <AlertDialogContent className="bg-floating shadow-float" onEscapeKeyDown={(event) => starting && event.preventDefault()}>
        <AlertDialogHeader>
          <AlertDialogTitle>Start a new chat with {name}?</AlertDialogTitle>
          <AlertDialogDescription>{name} starts with a clean slate. The earlier chat stays readable.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="items-center">
          {starting && (
            <span role="status" className="mr-auto flex items-center gap-1.5 text-[12.5px] text-secondary-ink">
              <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
              Starting…
            </span>
          )}
          <AlertDialogCancel disabled={starting}>Cancel</AlertDialogCancel>
          <Button type="button" onClick={start} disabled={starting}>
            New Chat
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The quiet line at the top of a chat that started over: when, and a way to read the one before. */
export function NewChatLine({ shell, gateway, contact }: { shell: ShellUI; gateway: GatewayModel; contact: Contact }) {
  const keeps = useModel(chatKeeps(gateway))
  const earlier = keeps.earlier(contact.id)[0]
  if (!earlier) return null
  const when = dateText(new Date(earlier.endedAt))
  return (
    <button
      type="button"
      title="Read the earlier chat"
      aria-label={`New chat, ${when}`}
      aria-description="Opens the earlier chat"
      onClick={() => showEarlierChat(shell, gateway, contact, earlier)}
      className="flex w-full cursor-pointer items-center gap-3 rounded-md py-1.5 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <span aria-hidden="true" className="h-px flex-1 bg-secondary-ink/25" />
      <span className="shrink-0 text-[12px] text-secondary-ink">New chat · {when}</span>
      <span aria-hidden="true" className="h-px flex-1 bg-secondary-ink/25" />
    </button>
  )
}

export interface EarlierChatOptions {
  find?: string
  /** Offers Add to Message: takes the words picked, for the composer. Nothing is sent. */
  onUseContext?: (text: string) => void
}

export function showEarlierChat(shell: ShellUI, gateway: GatewayModel, contact: Contact, earlier: EarlierChat, options: EarlierChatOptions = {}) {
  const { onUseContext, find } = options
  shell.showDialog((close) => (
    <EarlierChatSheet
      gateway={gateway}
      contact={contact}
      earlier={earlier}
      close={close}
      find={find}
      onUseContext={
        onUseContext &&
        ((text) => {
          onUseContext(text)
          close()
        })
      }
    />
  ))
}

interface EarlierChatProps extends EarlierChatOptions {
  gateway: GatewayModel
  contact: Contact
  earlier: EarlierChat
  /** What the list it came from calls it. */
  name?: string
  close: () => void
  /** Opened from Sessions, which `close` goes back to. */
  back?: boolean
  /** Offers Continue in Current Chat… in place of Done. */
  onContinue?: () => void
}

/** An earlier chat, read-only: Hermes keeps it archived, and the Bot no longer sees it. */
export function EarlierChatSheet({ gateway, contact, earlier, name: listed, close, back = false, find, onUseContext, onContinue }: EarlierChatProps) {
  const [transcript, setTranscript] = useState<EarlierTranscript | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  // The chat it is, not the entry for it: a list read again makes new entries for the same chats.
  const chat = useRef(earlier)
  const { id } = earlier
  // The Bot it is, too: its entry is made again as the list updates, which mustn't drop the pages loaded.
  const bot = useRef(contact)
  bot.current = contact
  const profile = profileOf(contact)
  /** Goes up with each chat shown, so an answer for the one before is dropped. */
  const showing = useRef(0)
  const [older, setOlder] = useState<{ loading: boolean; problem: string | null } | null>(null)
  const load = useCallback(() => {
    const turn = ++showing.current
    setProblem(null)
    setTranscript(null)
    setOlder(null)
    readEarlierChat(gateway, bot.current, { ...chat.current, id }).then(
      (read) => turn === showing.current && setTranscript(read),
      (error: unknown) => turn === showing.current && setProblem(earlierProblem(error, gateway.isDemo || !!gateway.onlineLink))
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- another profile has other chats under the same id
  }, [gateway, contact.id, profile, id])
  useEffect(() => {
    load()
    const turn = showing
    return () => {
      turn.current++
    }
  }, [load])
  const loadOlder = () => {
    if (!transcript?.nextCursor || older?.loading) return
    const turn = showing.current
    setOlder({ loading: true, problem: null })
    readOlderMessages(gateway, bot.current, { ...chat.current, id }, transcript).then(
      (read) => {
        if (turn !== showing.current) return
        setTranscript(read)
        setOlder({ loading: false, problem: null })
        announce(read.nextCursor ? 'Older messages loaded' : 'Older messages loaded. This is the start of the chat.')
      },
      (error: unknown) => {
        if (turn !== showing.current) return
        const online = gateway.isDemo || !!gateway.onlineLink
        setOlder({ loading: false, problem: online ? `Couldn’t load older messages: ${describeError(error)}` : earlierProblem(error, false) })
      }
    )
  }
  const hasOlder = !!transcript?.nextCursor
  const label = useModel(sessionLabels(gateway)).get(contact.id, id).name ?? null
  const isEmpty = transcript?.items.length === 0 && !hasOlder
  return (
    <SheetForm
      title={label ?? listed ?? earlierChatTitle(earlier)}
      back={back ? { label: 'Back to Sessions', perform: close } : null}
      action={onContinue ? { title: 'Continue in Current Chat…', enabled: transcript !== null && !isEmpty, isDefault: false, perform: onContinue } : { title: 'Done', perform: close }}
      wide
    >
      <div className="flex flex-col gap-0.5 text-[12.5px] text-secondary-ink">
        <p>{earlierSpan(earlier, transcript)}</p>
        <p>Read only. {contact.name} no longer sees this chat.</p>
        {hasOlder ? (
          <p>Find, Copy and Export cover only the messages loaded so far.</p>
        ) : (
          transcript?.isCut && <p>Only its newest messages show here. Find, Copy and Export cover only these.</p>
        )}
      </div>
      {transcript ? (
        <EarlierChatReader
          earlier={earlier}
          transcript={transcript}
          botName={contact.name}
          accent={botAccent(contact.id, contact.tint)}
          title={label}
          onUseContext={onUseContext}
          initialQuery={find}
          older={hasOlder || older ? { hasMore: hasOlder, loading: older?.loading ?? false, problem: older?.problem ?? null, load: loadOlder } : null}
        />
      ) : problem ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-[13px]">
          <p className="text-secondary-ink">{problem}</p>
          <Button type="button" variant="outline" size="sm" onClick={load}>
            Try Again
          </Button>
        </div>
      ) : (
        <div role="status" aria-label="Loading the earlier chat" className="ui-busy flex justify-center py-5">
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </div>
      )}
    </SheetForm>
  )
}
