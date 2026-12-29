/**
 * Under a finished reply in the Simple view: which tools it took, in one quiet line. It opens onto
 * their names and counts when there's more than one kind; a single kind has said it all already.
 */
import { memo } from 'react'
import type { ToolStep } from '@/model/chat/transcriptItem'
import { symbol } from '@/features/thread/activitySummary'
import { FoldedRow } from '@/features/thread/FoldedLines'
import { receiptLine, toldSteps, usedTools } from '@/features/thread/usedTools'

export const ToolReceipt = memo(
  function ToolReceipt({ steps, session }: { steps: readonly ToolStep[]; session: boolean }) {
    const tools = usedTools(steps)
    if (tools.length === 0) return null
    return (
      <div data-tool-receipt="" className="bot-side mt-1 min-w-0">
        <FoldedRow icon={symbol(toldSteps(steps))} opens={tools.length > 1} label={receiptLine(tools, session)}>
          <ul aria-label="Tools used" className="flex min-w-0 flex-col gap-1 text-[12.5px] text-secondary-ink">
            {tools.map(({ label, count, failed }) => (
              <li key={label} className="flex min-w-0 items-baseline gap-2">
                <bdi className="min-w-0 [overflow-wrap:anywhere] text-ink">{label}</bdi>
                {count > 1 && (
                  <span className="shrink-0 tabular-nums">
                    <span aria-hidden="true">×{count}</span>
                    <span className="sr-only">{count} times</span>
                  </span>
                )}
                {/* When none did, the label says so. */}
                {failed > 0 && failed < count && <span className="shrink-0">{failed} didn’t work</span>}
              </li>
            ))}
          </ul>
        </FoldedRow>
      </div>
    )
  },
  // The steps are gathered again for each draw of the conversation; the calls themselves are kept.
  (before, after) => before.session === after.session && before.steps.length === after.steps.length && before.steps.every((step, at) => step === after.steps[at])
)
