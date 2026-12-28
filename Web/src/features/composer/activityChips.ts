/**
 * What each thing in the row above the message box says in a few words (`ActivityRow`). One table by
 * `kind`, so a chat's row reads as one voice; the whole story is in the panel a chip opens.
 *
 * `line` is for what blocks you or went wrong: the first of those shows as a sentence with its one
 * action, ahead of every chip.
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
import { goalSpoken, goalTitle } from '@/features/thread/goalWording'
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
  /** Work under way that asks nothing of you: several of these share one chip (`ActivityRow`). */
  running?: boolean
  line?: { text: string; action?: ChipAction }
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
      return {
        // Without its words a goal is still told from a held queue or a pause.
        icon: phase === 'done' ? CircleCheck : phase === 'waiting' ? Hourglass : Target,
        label: goalTitle(phase),
        count: active && goal.turnsAllowed > 0 ? `${goal.turnsUsed}/${goal.turnsAllowed}` : undefined,
        title: goalSpoken(goal, phase, !thread.isAttached),
        running: active,
        tone: phase === 'done' ? 'good' : phase === 'notRunning' ? 'attention' : 'plain'
      }
    }
    case 'queue': {
      const queue = thread.queuedOnGateway
      const held = queue.filter((message) => message.isHeld || thread.isHeldByStop(message)).length
      if (held === 0) return { icon: ListEnd, label: 'Queued', count: queue.length, title: `Queued messages, ${queue.length}` }
      return {
        icon: CirclePause,
        label: 'Held',
        count: held,
        tone: 'attention',
        title: `Queued messages, ${held} held of ${queue.length}`,
        line: { text: `${plural(held, 'message')} held`, action: { label: 'Resume', spoken: 'Resume the held messages', disabled: !thread.canSend, run: () => thread.resumeQueue() } }
      }
    }
    case 'backgroundTasks': {
      const count = thread.backgroundTasks.length
      return { icon: Layers, label: count === 1 ? 'Task' : 'Tasks', count, title: plural(count, 'background task'), running: true }
    }
    case 'processes': {
      const count = thread.runningProcesses.length
      return { icon: Terminal, label: 'Running', count, title: plural(count, 'background command'), running: true }
    }
    case 'branches': {
      const count = thread.branches.length
      return { icon: GitBranch, label: count === 1 ? 'Branch' : 'Branches', count, title: plural(count, 'branch', 'branches'), running: true }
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
        running: !failed && !answered
      }
    }
    case 'paused': {
      const pauses = pausesOf(gateway)
      const problem = pauses.problem(contact.id)
      const title = `${contact.name} is paused. Its routines are off; what you send still reaches it.`
      if (!problem) return { icon: CirclePause, label: 'Paused', title }
      const action = { label: 'Resume', spoken: `Resume ${contact.name}`, disabled: pausingUnavailable(gateway) !== null, busy: pauses.isBusy(contact.id), run: () => togglePause(gateway, contact) }
      return { icon: CirclePause, label: 'Paused', tone: 'bad', title: `${title} ${problem}`, line: { text: `Couldn’t resume ${contact.name}`, action } }
    }
    case 'allowed': {
      const count = thread.allowedInChat.length
      return { icon: ShieldCheck, label: 'Allowed', count, title: `${plural(count, 'command')} allowed in this chat` }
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
  return { icon: TriangleAlert, label: 'Plan limit', count: `${Math.min(99, Math.floor(warning.limit.usedPercent))}%`, tone: 'attention', title: text }
}
