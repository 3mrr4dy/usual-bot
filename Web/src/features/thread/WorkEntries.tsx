/**
 * What a finished turn did, once it's opened: in a session's line (TurnWorkLine.tsx) or beside a Bot's
 * reply (ReplyTools.tsx). Simple names the tools and how often each was used, never what they were given
 * or gave back; Advanced lists every step.
 */
import { Brain, Plug } from 'lucide-react'
import { lazy, Suspense } from 'react'
import { shownSeconds, spokenSeconds } from '@/model/chat/replyTime'
import { FindMarkBar } from '@/features/thread/ChatFindBars'
import { ProgressLines } from '@/features/thread/FoldedLines'
import { MessageMarkdown } from '@/features/thread/MessageText'
import { StepList } from '@/features/thread/StepLines'
import { toolIcon } from '@/features/thread/toolIcons'
import type { WorkEntry } from '@/features/thread/turnWork'
import { actionNote, callsNote, type UsedTool, usedTools } from '@/features/thread/usedTools'
import '@/features/thread/activity.css'

export function Entry({ entry, showsTools, found = false }: { entry: WorkEntry; showsTools: boolean; found?: boolean }) {
  switch (entry.kind) {
    case 'words':
      return (
        <div data-work-item={entry.id} data-found-bubble={found || undefined} className="relative min-w-0 rounded-md">
          <FindMarkBar item={entry.id} />
          <MessageMarkdown text={entry.text} className="turn-work-words" />
        </div>
      )
    case 'thought':
      return (
        <p className="flex items-center gap-2">
          <Brain aria-hidden="true" className="mx-0.5 size-3.5 shrink-0" />
          <span aria-label={`Thought for ${spokenSeconds(entry.seconds)}`} className="tabular-nums">Thought for {shownSeconds(entry.seconds)}</span>
        </p>
      )
    case 'progress':
      return <ProgressLines todos={entry.todos} helpers={entry.helpers} />
    case 'tools':
      return showsTools ? <StepList steps={entry.steps} /> : <UsedTools tools={usedTools(entry.steps)} />
  }
}

function PlugMark(_: { name: string }) {
  return <Plug aria-hidden="true" className="size-3.5" />
}

/** The services' marks are many drawings, so they load as the first work with one opens. Without them, a plug does. */
const ServiceMark = lazy(() =>
  import('@/features/apps/ServiceIcon').then(
    ({ ServiceIcon }) => ({ default: ({ name }: { name: string }) => <ServiceIcon service={name} icon={Plug} size={18} /> }),
    () => ({ default: PlugMark })
  )
)

export function UsedTools({ tools }: { tools: readonly UsedTool[] }) {
  return (
    <ul aria-label="Tools used" className="flex min-w-0 flex-col gap-2 leading-[18px]">
      {tools.map((tool) => (
        <ToolRow key={tool.label} tool={tool} />
      ))}
    </ul>
  )
}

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
