/**
 * Port of the buttons in UsualUI/Thread/MessageBox.swift (`sendButton`, `CallStartButton`) and
 * UsualUI/Thread/ComposerGlass.swift, without the glass: the main one (a call, Send, Stop, and Queue
 * when files can go no other way) is a solid circle in the Bot's colour, or ink in a room.
 *
 * It's one button that changes its icon and what it does. It never comes, goes or moves, so the mic
 * beside it holds still too; with nothing to do it's greyed.
 */
import { ArrowUp, AudioLines, ListEnd, LoaderCircle, Square } from 'lucide-react'
import { type CSSProperties, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { BoxButton, roundButton } from '@/features/composer/boxButton'
import { cn } from '@/lib/utils'

export interface SendState {
  isUploading: boolean
  isRunning: boolean
  /** No words of yours, in the box or under a quote. */
  hasNothingToSay: boolean
  hasAttachments: boolean
  dictating: boolean
  inCall: boolean
  /** A chat's call, while it can start: rooms and a chat not attached have none. */
  canCall: boolean
  /** Where there's a queue, while a reply runs. */
  canQueue: boolean
}

/** What the main button does now. */
export type MainButtonKind = 'uploading' | 'stop' | 'call' | 'send' | 'queue'

/**
 * Stop while a reply runs and there's nothing to send; the call holds Send's spot until there is;
 * with files during a reply there's no steering, so Queue is the one way they go.
 */
export function mainButtonKind(state: SendState): MainButtonKind {
  if (state.isUploading) return 'uploading'
  const idle = state.hasNothingToSay && !state.hasAttachments && !state.dictating
  if (idle && state.isRunning) return 'stop'
  if (idle && state.canCall && !state.inCall) return 'call'
  return state.isRunning && state.canQueue && state.hasAttachments ? 'queue' : 'send'
}

/** Whether Queue is offered beside Send: a reply runs, and your words could steer it or wait for it. */
export function offersQueue(state: SendState): boolean {
  return state.isRunning && state.canQueue && !state.hasNothingToSay && !state.hasAttachments && !state.dictating && !state.isUploading
}

const icons = {
  call: { Icon: AudioLines, className: '', strokeWidth: 2.25 },
  send: { Icon: ArrowUp, className: '', strokeWidth: 2.5 },
  queue: { Icon: ListEnd, className: '', strokeWidth: 2.25 },
  stop: { Icon: Square, className: 'size-3! fill-current', strokeWidth: 2 },
  uploading: { Icon: LoaderCircle, className: 'animate-spin', strokeWidth: 2.25 }
} satisfies Record<MainButtonKind, unknown>

export function MainButton({
  kind,
  accent,
  phone,
  size,
  label,
  tip,
  disabled,
  onClick
}: {
  kind: MainButtonKind
  /** The Bot's colour; `null` in a room, which is ink. */
  accent: string | null
  phone: boolean
  size: number
  label: string
  /** For a greyed button, why it can't be pressed. */
  tip?: string
  disabled?: boolean
  onClick: () => void
}) {
  const style: CSSProperties & { '--composer-fill': string; '--composer-on-fill': string } = {
    width: size,
    height: size,
    '--composer-fill': accent ?? 'var(--primary)',
    '--composer-on-fill': accent ? 'var(--user-bubble-ink)' : 'var(--primary-foreground)'
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-busy={kind === 'uploading' || undefined}
          // Greyed but still there to point at, so its tooltip can say why.
          aria-disabled={disabled || undefined}
          data-kind={kind}
          onClick={(event) => {
            // Send becomes Stop under the pointer: the second click of a double click isn't for it.
            if (disabled || (kind === 'stop' && event.detail > 1)) return
            onClick()
          }}
          // Nor is a held Return or Space.
          onKeyDown={(event) => event.repeat && (event.key === 'Enter' || event.key === ' ') && event.preventDefault()}
          // Keeps the box's focus, so typing goes on after clicking Send.
          onMouseDown={(event) => event.preventDefault()}
          className={cn(roundButton, 'composer-main', disabled && 'cursor-default')}
          style={style}
        >
          {Object.entries(icons).map(([name, { Icon, className, strokeWidth }]) => (
            <span key={name} data-shown={name === kind || undefined} className="composer-main-icon" aria-hidden="true">
              <Icon className={cn(phone ? 'size-[18px]' : 'size-4', className)} strokeWidth={strokeWidth} />
            </span>
          ))}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">{tip ?? label}</TooltipContent>
    </Tooltip>
  )
}

/** Sends your words when the reply ends, where Send steers it. On the text's side of the mic, so nothing else moves as it comes. */
export function QueueButton({ shown, size, tip, disabled, onClick }: { shown: boolean; size: number; tip: string; disabled: boolean; onClick: () => void }) {
  // There from the start (a draft in a chat you open), it's simply there.
  const [fromStart] = useState(shown)
  if (!shown) return null
  return (
    <BoxButton label="Queue" tip={tip} size={size} aria-disabled={disabled || undefined} className={cn(!fromStart && 'composer-pop', disabled && 'cursor-default opacity-40')} onMouseDown={(event) => event.preventDefault()} onClick={() => !disabled && onClick()}>
      <ListEnd className="size-4" strokeWidth={2.25} aria-hidden="true" />
    </BoxButton>
  )
}
