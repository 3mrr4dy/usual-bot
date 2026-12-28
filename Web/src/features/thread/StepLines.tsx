/** Port of TranscriptView.swift's `ActivityLine` and `StepRow`: a run of tool calls as one quiet line, and the steps behind it. */
import { createContext, useContext, useState } from 'react'
import type { ToolStep } from '@/model/chat/transcriptItem'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import { activityLine, category, duration, symbol as stepsSymbol, verb } from '@/features/thread/activitySummary'
import { FoldedRow } from '@/features/thread/FoldedLines'

/** The runs of steps you opened in this conversation, by their first step: one stays open as the waiting line becomes the finished one. */
export const OpenedRunsContext = createContext<Set<string> | null>(null)

/** Whether you opened this run of steps, and the way to change it. */
export function useOpenedRun(steps: readonly ToolStep[] | null): [boolean, (open: boolean) => void] {
  const runs = useContext(OpenedRunsContext)
  const [, redraw] = useState(0)
  const id = steps?.[0]?.id
  const change = (open: boolean) => {
    if (id === undefined || !runs) return
    if (open) runs.add(id)
    else runs.delete(id)
    redraw((count) => count + 1)
  }
  return [id !== undefined && runs?.has(id) === true, change]
}

/** One quiet line for a run of tool calls; click to see each step. `took`: how long the whole reply took, once it's known (seconds). */
export function ActivityLine({ steps, agentName, took }: { steps: readonly ToolStep[]; agentName: string; took?: number }) {
  const [opened, setOpened] = useOpenedRun(steps)
  const failed = steps.filter((step) => step.state === 'failed').length
  return (
    <FoldedRow
      icon={stepsSymbol(steps)}
      startsOpen={opened}
      onOpen={setOpened}
      label={
        <>
          {activityLine(steps, agentName, took)}
          {failed > 0 && <span className="text-danger"> · {failed} failed</span>}
        </>
      }
    >
      <StepList steps={steps} />
    </FoldedRow>
  )
}

/** A long run opens at its newest steps; the earlier ones are a click away. */
const mostSteps = 12
const newestSteps = 10

export function StepList({ steps }: { steps: readonly ToolStep[] }) {
  const [showsEarlier, setShowsEarlier] = useState(false)
  const earlier = steps.length > mostSteps ? steps.length - newestSteps : 0
  return (
    <div className="-ms-1 flex min-w-0 flex-col">
      {earlier > 0 && (
        <button type="button" aria-expanded={showsEarlier} onClick={() => setShowsEarlier(!showsEarlier)} className={cn(moreButton, 'px-2 py-1')}>
          {showsEarlier ? 'Hide' : 'Show'} {earlier} earlier steps
        </button>
      )}
      <div role="list" className="flex min-w-0 flex-col">
        {(showsEarlier ? steps : steps.slice(earlier)).map((step) => (
          <StepRow key={step.id} step={step} />
        ))}
      </div>
    </div>
  )
}

const moreButton =
  'relative w-fit cursor-pointer rounded-md text-[12px] font-medium text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:py-2 pointer-coarse:before:absolute pointer-coarse:before:-inset-y-1.5 pointer-coarse:before:inset-x-0'

/** Longer than these, a step's text may not fit the lines it gets on a phone, so it can be opened. */
const longContext = 80
const longResult = 60
/** A result this short ("48 lines") sits at the row's end; a longer one goes under what it's about. */
const shortResult = 16

/** What the Bot used, on what, what came of it and how long it took. */
function StepRow({ step }: { step: ToolStep }) {
  const [whole, setWhole] = useState(false)
  const context = step.context || step.name.replaceAll('_', ' ')
  const result = step.state === 'running' ? null : (step.summary ?? null)
  const beside = result !== null && step.state === 'done' && result.length <= shortResult && !result.includes('\n')
  const time = step.duration !== undefined && step.duration >= 1 ? duration(step.duration) : null
  const long = (text: string, limit: number) => text.length > limit || text.includes('\n')
  const opens = long(context, longContext) || (result !== null && !beside && long(result, longResult))
  const kind = category(step.name)
  // What it searched for can be in any language; paths and commands always read left to right.
  const direction = kind === 'search' || kind === 'web' ? textDirection(context) : 'ltr'
  return (
    <div role="listitem" data-state={step.state} className="activity-step flex min-w-0 items-baseline gap-3 rounded-lg px-2 py-1 text-[12.5px]">
      <span className="w-[52px] shrink-0 [overflow-wrap:anywhere] text-secondary-ink">{verb(step.name)}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* A column of targets: each starts at its edge, whatever way its words run. */}
        <span dir={direction} className={cn('text-left font-mono break-words [overflow-wrap:anywhere] text-ink', whole ? 'whitespace-pre-wrap' : 'line-clamp-3')}>
          {context}
        </span>
        {result && !beside && (
          <span dir={textDirection(result)} className={cn('text-left text-[12px] [overflow-wrap:anywhere] text-secondary-ink', whole ? 'whitespace-pre-wrap' : 'line-clamp-2')}>
            {result}
          </span>
        )}
        {opens && (
          <button type="button" aria-expanded={whole} aria-label={`${whole ? 'Show less' : 'Show more'} of this ${verb(step.name)} step`} onClick={() => setWhole(!whole)} className={moreButton}>
            {whole ? 'Show less' : 'Show more'}
          </button>
        )}
      </div>
      <span className="flex shrink-0 items-baseline gap-2 text-secondary-ink tabular-nums">
        {step.state === 'running' && <span role="img" aria-label="Running" className="size-1.5 self-center rounded-full bg-online" />}
        {step.state === 'failed' && <span className="font-medium text-danger">failed</span>}
        {beside && <span>{result}</span>}
        {time && <span>{time}</span>}
      </span>
    </div>
  )
}
