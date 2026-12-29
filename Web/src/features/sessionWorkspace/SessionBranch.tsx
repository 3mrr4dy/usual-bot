/** Branch from Here in a session's messages: shows the words a new session would start with, for you to edit, then opens it with them in the message box. */
import { type ReactNode, useId, useMemo, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { Textarea } from '@/components/ui/textarea'
import { SheetForm } from '@/features/profile/SheetForm'
import { useShell } from '@/features/shell/ShellContext'
import { type MessageBranch, MessageBranchContext } from '@/features/thread/messageActions'
import { sessionContact, type WorkspaceRow } from '@/model/chat/workspace'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { type BranchContext, branchContext } from './branchContext'

/** Makes the new session and shows it. Answers why it couldn't, or `null` when it did. */
export type StartBranch = (from: WorkspaceRow, text: string) => Promise<string | null>

export function SessionBranch({ gateway, row, onBranch, children }: { gateway: GatewayModel; row: WorkspaceRow; onBranch: StartBranch; children: ReactNode }) {
  const { showDialog } = useShell()
  const latest = useRef({ row, onBranch, showDialog })
  latest.current = { row, onBranch, showDialog }
  // One value for as long as the session shows, so the messages aren't drawn again with the list.
  const branch = useMemo<MessageBranch>(() => {
    const thread = () => gateway.existingThread(sessionContact(row.id))
    return {
      canBranch: (item) => (item.content.kind === 'user' || item.content.kind === 'assistant') && item.content.text.trim() !== '',
      unavailable: () => (gateway.isDemo || gateway.onlineLink ? null : 'Reconnect to branch from here'),
      open: (item) => {
        const current = thread()
        // Taken now: what arrives while the sheet is open was said after the branch.
        const context = current ? branchContext(current.state.items, item, current.historyOmitted) : null
        const { row: from, onBranch: start } = latest.current
        latest.current.showDialog((close) => <BranchSheet from={from} context={context} onBranch={start} close={close} />)
      }
    }
  }, [gateway, row.id])
  return <MessageBranchContext.Provider value={branch}>{children}</MessageBranchContext.Provider>
}

export function BranchSheet({ from, context, onBranch, close }: { from: WorkspaceRow; context: BranchContext | null; onBranch: StartBranch; close: () => void }) {
  const [text, setText] = useState(context?.text ?? '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const working = useRef(false)
  const field = useId()
  const note = useId()
  const ready = !!context?.text
  const start = () => {
    // Two presses in one frame would make two sessions.
    if (working.current) return
    working.current = true
    setBusy(true)
    setProblem(null)
    onBranch(from, text.trim() + '\n')
      .catch(() => 'Couldn’t start the new session. Try again.')
      .then((failure) => {
        working.current = false
        if (failure === null) {
          close()
          announce('New session opened. Your message isn’t sent yet.')
          return
        }
        setBusy(false)
        setProblem(failure)
      })
  }
  return (
    <SheetForm title="Branch from here" description="Start a new session from this message. Nothing is sent." cancel={close} busy={busy ? 'Opening…' : null} wide
      action={ready ? { title: 'Open New Session', enabled: text.trim() !== '', perform: start } : null}>
      {ready ? (
        <div className="flex flex-col gap-2.5">
          <label htmlFor={field} className="text-[13px] leading-5 text-ink">
            A new session{from.profileLabel && <> on <bdi className="font-medium">{from.profileLabel}</bdi></>} opens with this in its message box. Edit it, then send it when you’re ready.
          </label>
          <Textarea id={field} value={text} dir="auto" aria-describedby={note} onChange={(event) => setText(event.target.value)} className="thin-scroll max-h-80 min-h-48 text-[14px] leading-6" />
          <p id={note} className="text-[12px] leading-[18px] text-secondary-ink">
            {context.endsBefore && 'The message you chose has no words to copy, so this ends just before it. '}
            {context.isCut && 'Only the newest messages up to this point are here, and long ones are shortened. '}
            This is a copy of the words, not the session’s full history: code, files and tool results are left out. Check for anything private. <bdi>{from.title}</bdi> stays as it is.
          </p>
          {problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>}
        </div>
      ) : (
        <p className="text-[13px] leading-5 text-secondary-ink">
          {context ? 'There are no words to carry over up to this message: only code, files or tool results.' : 'This message is no longer in the session. Close this and choose another.'}
        </p>
      )}
    </SheetForm>
  )
}
