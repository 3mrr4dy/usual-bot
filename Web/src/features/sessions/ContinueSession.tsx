/**
 * Continue in Current Chat: shows what an earlier chat would bring along, for you to edit, then puts
 * it in the message box after your draft. You send it (`sessionContext.ts` says why it's a copy).
 */
import { LoaderCircle } from 'lucide-react'
import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { SheetForm } from '@/features/profile/SheetForm'
import { addContextToDraft, type SessionContext, sessionContext } from '@/features/sessions/sessionContext'
import type { ShellUI } from '@/features/shell/ShellContext'
import { describeError } from '@/gateway/errors'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { EarlierChat } from '@/model/chat/earlierChat'
import { readEarlierChat } from '@/model/chat/freshChat'
import type { Contact } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'

/** The caller shows the Bot's chat, if it isn't on screen already: the words wait in its message box. */
export function showContinueSession(shell: ShellUI, gateway: GatewayModel, contact: Contact, thread: ChatThread, earlier: EarlierChat, excerpt?: string) {
  shell.showDialog((close) => <ContinueSessionSheet gateway={gateway} contact={contact} thread={thread} earlier={earlier} excerpt={excerpt} close={close} />)
}

interface SheetProps {
  gateway: GatewayModel
  contact: Contact
  thread: ChatThread
  earlier: EarlierChat
  excerpt?: string
  close: () => void
}

function ContinueSessionSheet({ gateway, contact, thread, earlier, excerpt, close }: SheetProps) {
  const [context, setContext] = useState<SessionContext | null>(null)
  const [text, setText] = useState('')
  const [loadProblem, setLoadProblem] = useState<string | null>(null)
  const [addProblem, setAddProblem] = useState<string | null>(null)
  const read = useRef(0)
  const field = useId()

  const load = useCallback(() => {
    const turn = ++read.current
    setLoadProblem(null)
    readEarlierChat(gateway, contact, earlier).then(
      (transcript) => {
        if (turn !== read.current) return
        const made = sessionContext(transcript, contact.name, earlier)
        setContext(made)
        setText(made.text)
      },
      (error: unknown) => {
        if (turn === read.current) setLoadProblem(`Couldn’t read this chat: ${describeError(error)}`)
      }
    )
  }, [gateway, contact, earlier])
  useEffect(() => {
    if (excerpt) {
      setText(excerpt.split('\n').map((line) => '> ' + line).join('\n'))
      return
    }
    load()
    const turn = read
    // A read that ends after the sheet closed is dropped.
    return () => {
      turn.current++
    }
  }, [load, excerpt])

  const add = () => {
    setAddProblem(null)
    addContextToDraft(gateway, contact, thread, earlier, text).then(
      () => {
        announce('Added to the message box. Not sent.')
        close()
      },
      (error: unknown) => setAddProblem(describeError(error))
    )
  }

  const ready = !!excerpt || (context !== null && context.messages.length > 0)
  return (
    <SheetForm title="Continue in current chat" cancel={close} action={{ title: 'Add to Message Box', enabled: ready && text.trim() !== '', perform: add }} wide>
      {ready ? (
        <div className="flex flex-col gap-2">
          <label htmlFor={field} className="text-[13px] text-ink">
            {contact.name} doesn’t see the earlier chat. Add these words to your message, and send it when you’re ready.
          </label>
          <Textarea id={field} value={text} dir="auto" onChange={(event) => setText(event.target.value)} className="max-h-80 min-h-48 text-[14px]" />
          <p className="text-[12px] text-secondary-ink">
            {context?.isCut && 'Only the newest messages are here, and long ones are shortened. '}
            Code, files and tool results are left out. Check for anything private before you send it. Your draft stays.
          </p>
          {addProblem && (
            <p role="alert" className="text-[13px] text-danger">
              {addProblem}
            </p>
          )}
        </div>
      ) : context ? (
        <p className="text-[13px] text-secondary-ink">This chat has no messages to carry over.</p>
      ) : loadProblem ? (
        <div role="alert" className="flex flex-col items-start gap-2 text-[13px]">
          <p className="text-secondary-ink">{loadProblem}</p>
          <Button type="button" variant="outline" size="sm" onClick={load}>
            Try Again
          </Button>
        </div>
      ) : (
        <div role="status" aria-label="Loading the earlier chat" className="flex justify-center py-5">
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </div>
      )}
    </SheetForm>
  )
}
