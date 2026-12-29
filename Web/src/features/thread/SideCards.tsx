/**
 * Port of UsualUI/Thread/SideCards.swift and GoalBar.swift: what the strips above
 * the message box open. A side question (`/btw`) and its answer, the background tasks (`/bg`) still
 * running, and the chat's goal. `ActivityRow` owns the strips, what they say and the surface; these are
 * only what's inside, padding included.
 */
import { CircleCheck, CirclePause, CircleStop, Hourglass, Layers, LoaderCircle, type LucideIcon, MessageCircleQuestion, Play, Square, Target, Trash2, WifiOff, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { discButton } from '@/features/composer/boxButton'
import { CopyButton } from '@/components/CopyButton'
import { IconButton } from '@/components/IconButton'
import { Button } from '@/components/ui/button'
import type { ChipTone } from '@/features/composer/activityChips'
import { panelButton, PanelHeading } from '@/features/composer/ActivityPanel'
import { registerAboveComposer } from '@/features/composer/accessories'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Goal, GoalPhase } from '@/model/chat/goal'
import type { BackgroundTask, SideQuestion } from '@/model/chat/queuedMessage'
import { useModel } from '@/model/observable'
import { cn } from '@/lib/utils'
import { type GoalAction, goalActionHint, goalActionLabel, goalActionSpoken, goalActions, goalDetails, goalTitle, mainGoalAction } from '@/features/thread/goalWording'
import { MessageMarkdown } from '@/features/thread/MessageText'

const panel = 'flex min-w-0 flex-col text-start text-ink'
/** What scrolls in a panel, so its heading and buttons stay in reach. */
const scroller = 'thin-scroll min-h-0 overflow-y-auto overscroll-contain outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50'
/** Words someone wrote: whole, in their own direction, with a long address or path broken. */
const words = 'min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere] text-start select-text'

// MARK: - Side questions

// Keep read indicators local to this in-memory conversation, even across a chat switch.
const readAnswers = new WeakMap<ChatThread, Set<string>>()

// A separate answer is available where the question was sent. It never pushes the transcript up.
export function SideQuestionButton({ thread, size, focus }: { thread: ChatThread; size: number; focus: () => void }) {
  const questions = thread.sideQuestions
  const [seen, setSeen] = useState(() => readAnswers.get(thread) ?? new Set<string>())
  const [open, setOpen] = useState(false)
  const pending = questions.filter(q => q.answer.kind === 'waiting').length
  const failed = questions.some(q => q.answer.kind === 'failed')
  const finished = questions.filter(q => q.answer.kind !== 'waiting')
  const fresh = !open && finished.some(q => !seen.has(q.id))
  const toggle = (next: boolean) => {
    if (!next) {
      const read = new Set(finished.map(q => q.id))
      readAnswers.set(thread, read)
      setSeen(read)
    }
    setOpen(next)
  }
  const label = questions.length === 1 ? 'Side question' : 'Side questions (' + questions.length + ')'
  const state = failed ? 'An answer failed' : pending ? 'Waiting for a reply' : fresh ? 'New answer' : 'View answers'
  return (
    <Popover open={open} onOpenChange={toggle}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button type="button" aria-label={label} aria-description={state} data-side-questions=""
              className={cn(discButton, 'aria-expanded:text-ink')} style={{ width: size, height: size }}>
              {pending ? <LoaderCircle aria-hidden="true" className="size-[15px] animate-spin motion-reduce:animate-none" />
                : <MessageCircleQuestion aria-hidden="true" className="size-[16px]" />}
              {fresh && <span aria-hidden="true" className={cn('absolute end-0 top-0 size-2 rounded-full ring-2 ring-bubble', failed ? 'bg-danger' : 'bg-online')} />}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{label} · {state}</TooltipContent>
      </Tooltip>
      <PopoverContent side="top" align="end" sideOffset={12} aria-label="Side questions" className="w-[23rem] overflow-hidden rounded-[20px] p-0">
        <SideQuestions questions={questions.toReversed()} onDismiss={id => {
          thread.dismissSideQuestion(id)
          if (questions.length === 1) focus()
        }} />
      </PopoverContent>
    </Popover>
  )
}

/** A side question and its answer: the Bot keeps working and the answer stays out of the conversation. ✕ dismisses it. */
export function SideQuestionCard({ question, onDismiss }: { question: SideQuestion; onDismiss: () => void }) {
  const { answer } = question
  return (
    <section aria-label={`Side question: ${question.question}`} className="flex flex-col px-4 pb-4">
      <div className="flex items-start gap-3 pt-3.5">
        <p dir="auto" className={cn('min-w-0 flex-1 py-1.5 text-[14px] leading-5 font-medium', words)}>{question.question}</p>
        <IconButton label="Dismiss the side question" icon={X} look="plain" size={28} className="-me-1 shrink-0" onClick={onDismiss} />
      </div>
      {answer.kind === 'waiting' && (
        <div aria-hidden="true" className="flex animate-pulse flex-col gap-2 pt-4 pb-1 motion-reduce:animate-none">
          <span className="h-2.5 w-11/12 rounded-full bg-ink/10" />
          <span className="h-2.5 w-full rounded-full bg-ink/10" />
          <span className="h-2.5 w-3/5 rounded-full bg-ink/10" />
        </div>
      )}
      {answer.kind === 'answered' && (
        <>
          <div className="min-w-0 pt-3 [overflow-wrap:anywhere] select-text">
            <MessageMarkdown text={answer.text} />
          </div>
          <div className="flex pt-3">
            <CopyButton icon text={answer.text} accessibleLabel="Copy the answer" />
          </div>
        </>
      )}
      {answer.kind === 'failed' && (
        <p dir="auto" className={cn('pt-3 text-[13px] leading-5 text-danger', words)}>
          {answer.reason}
        </p>
      )}
    </section>
  )
}

function SideQuestions({ questions, onDismiss }: { questions: readonly SideQuestion[]; onDismiss: (id: string) => void }) {
  const list = useRef<HTMLDivElement>(null)
  return (
    <div ref={list} role="group" aria-label="Side questions" tabIndex={0} className={cn(panel, 'block max-h-[min(60dvh,520px,var(--radix-popover-content-available-height))] divide-y divide-ink/10', scroller)}>
      {questions.map((question) => (
        <SideQuestionCard
          key={question.id}
          question={question}
          onDismiss={() => {
            // The button goes with its card, so the keyboard's place moves to the rest.
            list.current?.focus({ preventScroll: true })
            onDismiss(question.id)
          }}
        />
      ))}
    </div>
  )
}

// MARK: - Background tasks

/** The background tasks still running, each in full. Each answer joins the chat. */
export function BackgroundTasksBar({ tasks }: { tasks: readonly BackgroundTask[] }) {
  const several = tasks.length > 1
  return (
    <section aria-label="Background tasks" className={panel}>
      <div className="px-4 pt-4 pb-3">
        <PanelHeading icon={Layers} title={several ? 'Background tasks' : 'Background task'} note={several ? `${tasks.length} running. You can keep chatting.` : 'Running. You can keep chatting.'} />
      </div>
      <div role="group" aria-label="Running tasks" tabIndex={0} className={cn('max-h-[min(45dvh,360px)] px-4', scroller)}>
        <ul className="flex flex-col divide-y divide-ink/[0.07] rounded-xl bg-ink/[0.04]">
          {tasks.map((task) => (
            <li key={task.id} className="flex items-start gap-2.5 px-3 py-2.5">
              <LoaderCircle aria-hidden="true" className="mt-[3px] size-3.5 shrink-0 animate-spin text-secondary-ink motion-reduce:animate-none" />
              <p dir="auto" className={cn('flex-1 text-[13.5px] leading-5', words)}>
                {task.task}
              </p>
            </li>
          ))}
        </ul>
      </div>
      <p className="px-4 pt-3 pb-4 text-[12px] leading-4 text-secondary-ink">{several ? 'Each answer joins this chat when its task is done.' : 'The answer joins this chat when it’s done.'}</p>
    </section>
  )
}

// MARK: - The goal

const goalMark: Record<GoalPhase, { icon: LucideIcon; tone: ChipTone; note: string }> = {
  working: { icon: Target, tone: 'plain', note: 'In progress' },
  waiting: { icon: Hourglass, tone: 'plain', note: 'Goes on by itself' },
  notRunning: { icon: CirclePause, tone: 'attention', note: 'Ready to continue' },
  stopped: { icon: CircleStop, tone: 'plain', note: 'Kept, so you can continue it' },
  done: { icon: CircleCheck, tone: 'good', note: 'Finished' }
}

/**
 * The chat's goal in full: how it stands, how many turns are gone, and what to do about it. Its Stop
 * is "Stop Goal", never "Stop": the message box's own Stop ends one reply, and the goal carries on
 * after it.
 */
export function GoalBar({ thread, goal, phase, agentName }: { thread: ChatThread; goal: Goal; phase: GoalPhase; agentName: string }) {
  useModel(thread)
  const offline = !thread.isAttached
  const mark = goalMark[phase]
  // The first line says how it stands and why; turns, last check and criteria have places of their own.
  const [standing] = goalDetails(goal, phase, agentName, offline)
  const showsCheck = (phase === 'working' || phase === 'waiting' || phase === 'notRunning') && goal.lastCheck
  return (
    <section aria-label="Goal" className={panel}>
      <div className="px-4 pt-4 pb-3">
        <PanelHeading icon={mark.icon} tone={mark.tone} title={goalTitle(phase)} note={offline ? 'Offline. This is how it stood when last seen.' : mark.note} />
      </div>
      <div role="group" aria-label="Goal details" tabIndex={0} className={cn('flex max-h-[min(45dvh,380px)] flex-col gap-3.5 px-4 pb-4', scroller)}>
        <p dir="auto" className={cn('text-[15px] leading-[1.45] font-medium', words)}>
          {goal.text}
        </p>
        {goal.turnsAllowed > 0 && phase !== 'done' && <GoalTurns used={goal.turnsUsed} allowed={goal.turnsAllowed} live={phase === 'working' && !offline} />}
        <p dir="auto" className={cn('text-[13px] leading-5 text-secondary-ink', words)}>
          {standing}
        </p>
        {showsCheck && (
          <GoalFact title="Last check">
            <p dir="auto" className={words}>
              {goal.lastCheck}
            </p>
          </GoalFact>
        )}
        {goal.criteria.length > 0 && (
          <GoalFact title="Also has to hold">
            <ul className="flex flex-col gap-1.5">
              {goal.criteria.map((criterion, index) => (
                <li key={index} dir="auto" className="flex items-start gap-2">
                  <span aria-hidden="true" className="mt-2 size-1 shrink-0 rounded-full bg-secondary-ink" />
                  <span className={cn('flex-1', words)}>{criterion}</span>
                </li>
              ))}
            </ul>
          </GoalFact>
        )}
      </div>
      {/* A question about one state of the goal doesn't outlive it. */}
      <GoalButtons key={`${phase} ${goal.text}`} thread={thread} phase={phase} />
    </section>
  )
}

function GoalFact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-ink/[0.04] px-3 py-2.5 text-[13px] leading-5">
      <h4 className="text-[12px] leading-4 font-medium text-secondary-ink">{title}</h4>
      {children}
    </div>
  )
}

/** More turns than this are too thin to tell apart, so they're one bar. */
const mostSegments = 30

/** How many of the goal's turns are gone: a mark for each, or one bar when there are many. Not how close the goal is to done, which nobody knows. */
function GoalTurns({ used, allowed, live }: { used: number; allowed: number; live: boolean }) {
  const gone = Math.min(Math.max(used, 0), allowed)
  const left = allowed - gone
  const low = left / allowed <= 0.2
  const fill = low ? 'bg-update-dot' : live ? 'bg-ink' : 'bg-secondary-ink'
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[12px] leading-4 text-secondary-ink tabular-nums">
        <span>
          <span className="font-semibold text-ink">{used}</span> of {allowed} turns used
        </span>
        <span className={cn(low && 'font-medium text-needs-you-ink')}>{left === 0 ? 'None left' : `${left} left`}</span>
      </div>
      <div role="meter" aria-label="Turns used" aria-valuemin={0} aria-valuemax={allowed} aria-valuenow={gone} aria-valuetext={`${used} of ${allowed} turns used`} className="flex h-1.5 gap-[3px]">
        {allowed <= mostSegments ? (
          Array.from({ length: allowed }, (_, index) => <span key={index} className={cn('min-w-0 flex-1 rounded-full transition-colors duration-300', index < gone ? fill : 'bg-ink/10')} />)
        ) : (
          <span className="flex-1 overflow-hidden rounded-full bg-ink/10">
            <span className={cn('block h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none', fill)} style={{ width: `${(gone / allowed) * 100}%` }} />
          </span>
        )}
      </div>
    </div>
  )
}

const goalActionIcon: Record<GoalAction, LucideIcon> = { stop: Square, carryOn: Play, clear: Trash2 }

/** What to do about the goal, with what it does in words. Clearing one that isn't done asks first, as it can't be brought back. */
function GoalButtons({ thread, phase }: { thread: ChatThread; phase: GoalPhase }) {
  const [asking, setAsking] = useState(false)
  const clear = useRef<HTMLButtonElement>(null)
  const keep = useRef<HTMLButtonElement>(null)
  const asked = useRef(false)
  useEffect(() => {
    // The button just pressed is gone, so the keyboard goes to the safe one, and back after.
    if (asking) keep.current?.focus()
    else if (asked.current) clear.current?.focus()
    asked.current = asking
  }, [asking])

  const main = mainGoalAction(phase)
  const run = (action: GoalAction) => {
    if (action === 'stop') thread.stopGoal()
    else if (action === 'carryOn') thread.continueGoal()
    else if (phase === 'done' || asking) thread.clearGoal()
    else setAsking(true)
  }
  // Continue starts a reply, so it waits for the one that's running.
  const ready = (action: GoalAction) => thread.canChangeGoal && (action !== 'carryOn' || !thread.state.isRunning)
  const offline = !thread.isAttached
  const hint = offline ? 'Reconnect to your gateway to change the goal.' : main === 'carryOn' && thread.state.isRunning ? 'You can continue the goal when this reply ends.' : goalActionHint[main]

  return (
    <div className="flex flex-col gap-3 border-t border-ink/10 px-4 pt-3 pb-4">
      {asking ? (
        <div role="group" aria-label="Clear the goal?" className="flex flex-col gap-3">
          <p role="alert" className="text-[13px] leading-5">
            <span className="font-semibold">Clear this goal?</span> <span className="text-secondary-ink">{offline ? hint : 'You’d have to set it again. The conversation stays.'}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button ref={keep} type="button" variant="secondary" className={cn(panelButton, 'bg-ink/[0.07] hover:bg-ink/[0.12]')} onClick={() => setAsking(false)}>
              Keep Goal
            </Button>
            <Button type="button" variant="destructive" className={panelButton} disabled={!ready('clear')} onClick={() => run('clear')}>
              {thread.isChangingGoal && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              Clear Goal
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="flex items-start gap-1.5 text-[12px] leading-4 text-secondary-ink">
            {offline && <WifiOff className="mt-px size-3.5 shrink-0" aria-hidden="true" />}
            {hint}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {goalActions(phase).map((action) => {
              const busy = thread.isChangingGoal && action === main
              const Icon = busy ? LoaderCircle : goalActionIcon[action]
              return (
                <Button
                  key={action}
                  ref={action === 'clear' ? clear : undefined}
                  type="button"
                  variant={action === 'carryOn' ? 'default' : action === main ? 'secondary' : 'ghost'}
                  aria-label={goalActionSpoken[action]}
                  disabled={!ready(action)}
                  onClick={() => run(action)}
                  className={cn(panelButton, action !== 'carryOn' && (action === main ? 'bg-ink/[0.07] hover:bg-ink/[0.12]' : 'text-secondary-ink'))}
                >
                  <Icon className={cn('size-3.5', busy && 'animate-spin')} aria-hidden="true" />
                  {goalActionLabel[action]}
                </Button>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

// Above the chat's message box, in Composer.swift's order: the goal, then background tasks.
registerAboveComposer({
  id: 'goal',
  order: 20,
  shows: ({ thread }) => thread.goal !== null && thread.goalPhase !== null,
  render: ({ thread, contact }) => {
    const phase = thread.goalPhase
    // A question asked about one chat's goal doesn't carry over to the next.
    return thread.goal && phase ? <GoalBar key={contact.id} thread={thread} goal={thread.goal} phase={phase} agentName={contact.name} /> : null
  }
})
registerAboveComposer({
  id: 'backgroundTasks',
  order: 30,
  shows: ({ thread }) => thread.backgroundTasks.length > 0,
  render: ({ thread }) => (thread.backgroundTasks.length > 0 ? <BackgroundTasksBar tasks={thread.backgroundTasks} /> : null)
})
