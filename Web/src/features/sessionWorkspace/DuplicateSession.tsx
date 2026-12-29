/** Duplicate session: says what a copy has before Hermes makes it, and why when it can't. */
import { useRef, useState } from 'react'
import { SheetForm } from '@/features/profile/SheetForm'
import { textDirection } from '@/lib/bidi'
import type { WorkspaceRow } from '@/model/chat/workspace'

/** The menu's item for a session. `blocked` says why it's off for now. */
export interface DuplicateAction {
  blocked: string
  run: () => void
}

/** `onDuplicate` makes the copy and shows it; it answers why it couldn't, or `null` when it did. */
export function DuplicateSheet({ row, onDuplicate, close }: { row: WorkspaceRow; onDuplicate: () => Promise<string | null>; close: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const working = useRef(false)
  const perform = () => {
    if (working.current) return
    working.current = true
    setBusy(true)
    setProblem(null)
    onDuplicate()
      .catch(() => 'Couldn’t duplicate the session. Try again.')
      .then((failure) => {
        working.current = false
        if (failure === null) return close()
        setBusy(false)
        setProblem(failure)
      })
  }
  return (
    <SheetForm title="Duplicate session" description="Make a separate copy of this session with its saved history. Nothing is sent." cancel={close} busy={busy ? 'Duplicating…' : null}
      action={{ title: problem ? 'Try Again' : 'Duplicate', perform }}>
      <div className="flex flex-col gap-2.5 text-[13px] leading-5">
        <p dir={textDirection(row.title)} className="line-clamp-2 text-start text-[15px] font-medium text-ink [overflow-wrap:anywhere]">{row.title}</p>
        <p className="text-ink">
          The copy has all the saved history, including code and tool results. It’s a separate session on the same profile{row.profileLabel && <>, <bdi className="font-medium">{row.profileLabel}</bdi></>}.
        </p>
        <p className="text-secondary-ink">Nothing is sent or run. The original and its unsent draft stay as they are.</p>
        {problem && <p role="alert" dir="auto" className="text-danger [overflow-wrap:anywhere]">{problem}</p>}
      </div>
    </SheetForm>
  )
}
