/**
 * Under a finished reply in the Simple view: which tools it took, in one quiet line. It opens onto
 * each of them with its icon, how often it was used and what didn't work; a service lists what it
 * was asked to do.
 */
import { Plug, Wrench } from 'lucide-react'
import { lazy, memo, Suspense } from 'react'
import type { ToolStep } from '@/model/chat/transcriptItem'
import { FoldedRow } from '@/features/thread/FoldedLines'
import { toolIcon } from '@/features/thread/toolIcons'
import { actionNote, callsNote, receiptLine, type UsedTool, usedTools } from '@/features/thread/usedTools'
import '@/features/thread/toolReceipt.css'

function PlugMark(_: { name: string }) {
  return <Plug aria-hidden="true" className="size-3.5" />
}

/** The services' marks are many drawings, so they load as the first receipt with one opens. Without them, a plug does. */
const ServiceMark = lazy(() =>
  import('@/features/apps/ServiceIcon').then(
    ({ ServiceIcon }) => ({ default: ({ name }: { name: string }) => <ServiceIcon service={name} icon={Plug} size={18} /> }),
    () => ({ default: PlugMark })
  )
)

export const ToolReceipt = memo(
  function ToolReceipt({ steps, session }: { steps: readonly ToolStep[]; session: boolean }) {
    const tools = usedTools(steps)
    if (tools.length === 0) return null
    const { title, note } = receiptLine(tools, session)
    return (
      <div data-tool-receipt="" className="bot-side mt-1 min-w-0">
        <FoldedRow
          icon={tools.length === 1 ? toolIcon(tools[0].tool) : Wrench}
          spoken={note ? `${title}, ${note}` : title}
          label={
            <>
              <bdi className="receipt-title">{title}</bdi>
              {note && <span className="receipt-note">· {note}</span>}
            </>
          }
        >
          <ul aria-label="Tools used" className="flex min-w-0 flex-col gap-2 py-0.5 text-[13px] leading-[18px]">
            {tools.map((tool) => (
              <ToolRow key={tool.label} tool={tool} />
            ))}
          </ul>
        </FoldedRow>
      </div>
    )
  },
  // The steps are gathered again for each draw of the conversation; the calls themselves are kept.
  (before, after) => before.session === after.session && before.steps.length === after.steps.length && before.steps.every((step, at) => step === after.steps[at])
)

function ToolRow({ tool }: { tool: UsedTool }) {
  const Icon = toolIcon(tool.tool)
  return (
    <li className="flex min-w-0 items-start gap-2">
      <span className="grid size-[18px] shrink-0 place-items-center text-secondary-ink">
        {tool.service ? (
          <Suspense fallback={<PlugMark name={tool.service} />}>
            <ServiceMark name={tool.service} />
          </Suspense>
        ) : (
          <Icon aria-hidden="true" className="size-3.5" />
        )}
      </span>
      <div className="min-w-0 flex-1">
        {/* What a service was asked to do says how each went. */}
        <Counted label={tool.service && tool.actions.length > 0 ? tool.service : tool.label} note={tool.actions.length > 0 ? null : callsNote(tool)} />
        {tool.actions.length > 0 && (
          <ul aria-label={`What ${tool.service} was asked to do`} className="mt-0.5 flex min-w-0 flex-col gap-0.5 text-[12.5px]">
            {tool.actions.map((action) => (
              <li key={action.label}>
                <Counted quiet label={action.label} note={actionNote(action)} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

/** A name, then how often. They wrap together, so a long name keeps its count beside its last word. */
function Counted({ label, note, quiet = false }: { label: string; note: string | null; quiet?: boolean }) {
  return (
    <span className="block min-w-0 [overflow-wrap:anywhere] text-secondary-ink">
      <bdi className={quiet ? undefined : 'text-ink'}>{label}</bdi>
      {note && <span className="tabular-nums"> · {note}</span>}
    </span>
  )
}
