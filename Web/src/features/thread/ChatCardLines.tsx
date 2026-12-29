/**
 * Port of UsualUI/Thread/AnsweredApprovalsLine.swift and PluginCardLine.swift: quiet lines in a
 * conversation. ReplyTimeLine.swift's is in TurnWorkLine.tsx.
 */
import { Puzzle, ShieldCheck, ShieldX } from 'lucide-react'
import { type AnsweredApproval, answeredSummary, answerWords, subjectLabel } from '@/model/chat/answeredApproval'
import { pluginName } from '@/model/chat/pluginCard'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { cn } from '@/lib/utils'
import { textDirection } from '@/lib/bidi'
import { FoldedRow } from '@/features/thread/FoldedLines'

/**
 * The approvals you answered in a turn, folded into one quiet line ("Allowed 3 commands · Denied 1")
 * that opens to show each with its answer. The cards go once answered; this keeps what you decided.
 */
export function AnsweredApprovalsLine({ answers }: { answers: readonly AnsweredApproval[] }) {
  const { advancedView } = useChatPreferences()
  // A shield, crossed out when every answer was no.
  const denied = answers.every((answer) => answer.choice === 'deny')
  const only = answers.length === 1 ? answers[0] : null
  // One answer says itself, with what it was about; Simple names no command, and has nothing behind the line.
  const label = only ? (
    <>
      {answerWords(only)}
      {' · '}
      {advancedView ? <bdi dir="ltr" className="font-mono text-[12px]">{only.command}</bdi> : (subjectLabel(only) ?? 'Command').toLowerCase()}
    </>
  ) : (
    answeredSummary(answers)
  )
  return (
    <FoldedRow icon={denied ? ShieldX : ShieldCheck} opens={advancedView} label={label}>
      {answers.map((answer, index) => {
        const label = subjectLabel(answer)
        return (
          <div key={index} role="listitem" className="flex items-baseline gap-3 text-[12.5px]">
            <span className={cn('w-[118px] shrink-0 truncate', answer.choice === 'deny' ? 'text-danger' : 'text-secondary-ink')}>{answerWords(answer)}</span>
            <span className="flex min-w-0 flex-1 flex-col gap-px">
              {answer.asker && <span className="truncate text-secondary-ink">{answer.asker}</span>}
              {label && <span className="truncate text-secondary-ink">{label}</span>}
              <span dir="ltr" className="line-clamp-2 font-mono break-all text-ink">{answer.command}</span>
            </span>
          </div>
        )
      })}
    </FoldedRow>
  )
}

/**
 * A card a plugin posted into the chat, as a quiet card with the plugin's name on it. Nobody wrote it,
 * so it isn't a bubble and has no message actions. Its words show as plain text, not Markdown: a
 * plugin wrote them, and a card has nothing to tap.
 */
export function PluginCardLine({ plugin, text }: { plugin: string; text: string }) {
  const name = pluginName(plugin)
  return (
    <div aria-label={`Card from ${name}: ${text}`} className="bubble-incoming bot-side flex w-fit max-w-(--bubble-max) flex-col gap-0.5 rounded-bubble bg-bubble px-3.5 py-2.5 [overflow-wrap:anywhere]">
      <span aria-hidden="true" className="flex items-center gap-1.5 text-[12.5px] font-medium text-secondary-ink">
        <Puzzle className="size-3.5 shrink-0" />
        <span className="truncate">From {name}</span>
      </span>
      <p dir={textDirection(text)} aria-hidden="true" className="message-text text-start whitespace-pre-wrap text-ink select-text">
        {text}
      </p>
    </div>
  )
}
