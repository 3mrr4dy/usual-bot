/**
 * What each thing above the message box says in a few words (`ActivityRow`). One table by `kind`,
 * so a chat reads as one voice; the whole story is in the panel a strip or chip opens.
 *
 * `strip` is what it says with a line to itself, and `label` what's left when it's only a chip.
 * `line` is for what blocks you or went wrong: a sentence with its one action, ahead of the rest.
 */
import {
  CircleAlert,
  CircleCheck,
  CirclePause,
  GitBranch,
  Hourglass,
  Layers,
  ListEnd,
  LoaderCircle,
  type LucideIcon,
  MessageCircle,
  Monitor,
  OctagonX,
  ShieldCheck,
  Target,
  Terminal,
  TriangleAlert,
  Wifi,
  WifiOff
} from 'lucide-react'
import type { ComposerAccessoryProps } from '@/features/composer/accessories'
import { togglePause } from '@/features/pause/Pausing'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { goalActionLabel, goalActionSpoken, goalSpoken, goalTitle, mainGoalAction } from '@/features/thread/goalWording'
import { refName } from '@/model/chat/attachment'
import { shownFileName } from '@/model/chat/pastedText'
import { queuedFiles, type QueuedMessage } from '@/model/chat/queuedMessage'
import { errorWords } from '@/gateway/errors'
import type { LinkState } from '@/gateway/linkStatus'
import { pausesOf } from '@/model/bots/pauses'
import { pausingUnavailable } from '@/model/bots/pausing'
import { isUsedUp, limitName, type PlanLimitWarning } from '@/model/usage/planLimit'

export type ChipTone = 'plain' | 'good' | 'attention' | 'bad'

export interface ChipAction {
  label: string
  /** What a screen reader calls it, when the label alone is too short. */
  spoken?: string
  disabled?: boolean
  busy?: boolean
  run: () => void
}

export interface Chip {
  icon: LucideIcon
  label: string
  /** Stays when there's no room for the label. */
  count?: string | number
  /** The whole of it, for screen readers and a pointer resting on it. */
  title: string
  tone?: ChipTone
  spins?: boolean
  line?: { text: string; action?: ChipAction }
  strip?: ChipStrip
}

/** A strip: its name, what it's about, a number and the one thing to do. Without one, `line` or `label` stands in. */
export interface ChipStrip {
  lead: string
  /** The part of `lead` a phone leaves out: "2 tasks". */
  omits?: string
  /** Whole texts, each in its own language's direction. */
  details?: readonly string[]
  /** A whole sentence in place of both, when nothing shares the stack and there's width for it. */
  sentence?: string
  meta?: string
  action?: ChipAction
  /** Work that's really running now. */
  working?: boolean
  /** Only as wide as its words. */
  hugs?: boolean
  /** Its panel's button, as a ✕ here, puts it away. */
  dismisses?: boolean
  /** A list the strip shows whole when there's room. */
  list?: { headings: number; rows: number; files: number }
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`

/** The chip for a bar a chat's features registered (`registerAboveComposer`); a kind missing here doesn't show. */
export function activityChip(kind: string, { gateway, contact, thread }: ComposerAccessoryProps, openScreen: () => void): Chip | null {
  switch (kind) {
    case 'computerAsk':
      return {
        icon: Monitor,
        label: 'Needs you',
        tone: 'attention',
        title: `${contact.name} needs you at its computer`,
        line: { text: `${contact.name} needs you at its computer`, action: { label: 'Open Screen', run: openScreen } }
      }
    case 'stopFailed':
      return {
        icon: CircleAlert,
        label: 'Still running',
        tone: 'bad',
        title: `Couldn’t stop the reply: ${thread.stopFailure}`,
        line: { text: 'Couldn’t stop the reply', action: { label: 'Retry', spoken: 'Retry Stop', disabled: !thread.canSend, run: () => thread.stop() } }
      }
    case 'goal': {
      const { goal, goalPhase: phase } = thread
      if (!goal || !phase) return null
      const active = phase === 'working' || phase === 'waiting'
      const main = mainGoalAction(phase)
      const counts = active && goal.turnsAllowed > 0
      return {
        // Without its words a goal is still told from a held queue or a pause.
        icon: phase === 'done' ? CircleCheck : phase === 'waiting' ? Hourglass : Target,
        label: goalTitle(phase),
        count: counts ? `${goal.turnsUsed}/${goal.turnsAllowed}` : undefined,
        title: goalSpoken(goal, phase, !thread.isAttached),
        tone: phase === 'done' ? 'good' : phase === 'notRunning' ? 'attention' : 'plain',
        strip: {
          lead: goalTitle(phase),
          details: [goal.text],
          meta: counts ? `${goal.turnsUsed} of ${goal.turnsAllowed}` : undefined,
          working: phase === 'working' && thread.isAttached,
          action: {
            label: goalActionLabel[main],
            spoken: goalActionSpoken[main],
            // Continue starts a reply, so it waits for the one that's running.
            disabled: !thread.canChangeGoal || (main === 'carryOn' && thread.state.isRunning),
            busy: thread.isChangingGoal,
            run: () => (main === 'stop' ? thread.stopGoal() : main === 'carryOn' ? thread.continueGoal() : thread.clearGoal())
          }
        }
      }
    }
    case 'queue': {
      const queue = thread.queuedOnGateway
      const isHeld = (message: QueuedMessage) => message.isHeld || thread.isHeldByStop(message)
      const held = queue.filter(isHeld).length
      const headings = [queue.some((message) => thread.isHeldByStop(message)), queue.some((message) => message.isHeld), held < queue.length].filter(Boolean).length
      const files = queue.slice(0, 3).filter((message) => queuedFiles(message).length > 0).length
      const next = queue.find((message) => held === 0 || isHeld(message))
      const strip = { details: next ? [queuedWords(next)] : undefined, list: { headings, rows: queue.length, files } }
      if (held === 0) return { icon: ListEnd, label: 'Queued', count: queue.length, title: `Queued messages, ${queue.length}`, strip: { ...strip, lead: 'Queued', meta: String(queue.length) } }
      const text = `${plural(held, 'message')} held`
      const action = { label: 'Resume', spoken: 'Resume the held messages', disabled: !thread.canSend, run: () => thread.resumeQueue() }
      return { icon: CirclePause, label: 'Held', count: held, tone: 'attention', title: held < queue.length ? `${text}, of ${queue.length} queued` : text, line: { text, action }, strip: { ...strip, lead: text, action } }
    }
    case 'backgroundTasks': {
      const count = thread.backgroundTasks.length
      return { icon: Layers, label: count === 1 ? 'Task' : 'Tasks', count, title: plural(count, 'background task'), strip: { lead: plural(count, 'background task'), omits: 'background ', details: thread.backgroundTasks.map((task) => task.task), working: thread.isAttached } }
    }
    case 'processes': {
      const count = thread.runningProcesses.length
      // Simple shows no commands.
      const details = chatPreferences.advancedView ? thread.runningProcesses.map((process) => process.command) : undefined
      return { icon: Terminal, label: 'Running', count, title: plural(count, 'background command'), strip: { lead: plural(count, 'background command'), omits: 'background ', details, working: thread.isAttached } }
    }
    case 'branches': {
      const count = thread.branches.length
      return { icon: GitBranch, label: count === 1 ? 'Branch' : 'Branches', count, title: plural(count, 'branch', 'branches'), strip: { lead: plural(count, 'branch', 'branches'), details: thread.branches.flatMap((item) => item.branch ?? []) } }
    }
    case 'sideQuestions':
    case 'sideQuestionAnswered': {
      const count = thread.sideQuestions.length
      const failed = thread.sideQuestions.some((question) => question.answer.kind === 'failed')
      const answered = kind === 'sideQuestionAnswered'
      return {
        icon: failed ? TriangleAlert : MessageCircle,
        label: failed ? 'Not answered' : answered ? 'Answered' : 'Side question',
        count: count > 1 ? count : undefined,
        title: `${plural(count, 'side question')}, ${failed ? 'not answered' : answered ? 'answered' : 'waiting for an answer'}`,
        tone: failed ? 'bad' : answered ? 'good' : 'plain',
        strip: {
          lead: failed ? 'Not answered' : answered ? 'Answered' : plural(count, 'side question'),
          details: thread.sideQuestions.map((item) => item.question),
          working: !failed && !answered && thread.isAttached
        }
      }
    }
    case 'paused': {
      const pauses = pausesOf(gateway)
      const problem = pauses.problem(contact.id)
      const title = `${contact.name} is paused. Its routines are off; what you send still reaches it.`
      const action = { label: 'Resume', spoken: `Resume ${contact.name}`, disabled: pausingUnavailable(gateway) !== null, busy: pauses.isBusy(contact.id), run: () => togglePause(gateway, contact) }
      if (!problem) return { icon: CirclePause, label: 'Paused', title, strip: { lead: `${contact.name} is paused`, details: ['Its routines are off; what you send still reaches it.'], action } }
      return { icon: CirclePause, label: 'Paused', tone: 'bad', title: `${title} ${problem}`, line: { text: `Couldn’t resume ${contact.name}`, action } }
    }
    case 'allowed': {
      const count = thread.allowedInChat.length
      return { icon: ShieldCheck, label: 'Allowed', count, title: `${plural(count, 'command')} allowed in this chat`, strip: { lead: `${plural(count, 'command')} allowed`, hugs: true } }
    }
    default:
      return null
  }
}

/** The connection, once it's been gone a while (`useConnectionNoticed`). */
export function connectionChip(state: LinkState, onRetry: () => void): Chip {
  const connecting = state.hasNetwork && state.kind === 'connecting'
  const text = !state.hasNetwork ? 'No network' : connecting ? 'Reconnecting…' : state.problem === errorWords.serverUnreachable ? 'Can’t reach the Usual Bot server' : 'Can’t reach your gateway'
  return {
    icon: connecting ? LoaderCircle : state.hasNetwork ? Wifi : WifiOff,
    spins: connecting,
    label: 'Offline',
    title: text,
    tone: connecting ? 'plain' : 'attention',
    line: { text, action: state.hasNetwork ? { label: 'Retry', spoken: 'Retry the connection', run: onRetry } : undefined }
  }
}

/** A subscription near its limit, or past it. `text` is the whole sentence. */
export function planLimitChip(warning: PlanLimitWarning, text: string): Chip {
  if (isUsedUp(warning.limit)) {
    return { icon: OctagonX, label: 'Limit used up', tone: 'bad', title: text, line: { text: `${warning.provider}’s ${limitName(warning.limit)} limit is used up` } }
  }
  // Rounded as the sentence rounds it.
  const used = `${Math.min(99, Math.floor(warning.limit.usedPercent))}%`
  return { icon: TriangleAlert, label: 'Plan limit', count: used, tone: 'attention', title: text, strip: { lead: warning.provider, details: [`${used} used`], sentence: text, hugs: true, dismisses: true } }
}

/** A queued message in a line: its words, or its files' names. A widget's are for the Bot. */
function queuedWords(message: QueuedMessage): string {
  if (message.isFromWidget) return 'From a widget'
  return message.text || queuedFiles(message).map((ref) => shownFileName(refName(ref))).join(' · ')
}
