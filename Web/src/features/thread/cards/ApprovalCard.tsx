/**
 * Port of UsualUI/Thread/ApprovalCard.swift: the Bot asking to run a command, or in a sandbox to open
 * a folder or reach a site, answered right in the chat or room. Allow once is the default: filled, and
 * what Return does while the message box is empty. The Simple view leads with what a command does in
 * plain words, keeps the command behind Show Command, and offers Don't allow and Allow once, with the
 * wider allows in More.
 */
import { ChevronDown, ChevronRight, Folder, Globe, SquareTerminal } from 'lucide-react'
import { useId, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useShell } from '@/features/shell/ShellContext'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import { approvalHeading, type ApprovalKind, plainDescription } from '@/model/chat/approvalWords'
import type { ApprovalChoice } from '@/model/chat/prompts'
import { CardButton, CardCode, CardNote, CardStatus, CardSurface, CardTitle } from '@/features/thread/cards/Card'

/** What the card shows of an approval: a chat's `ApprovalPrompt`, or a room member's. */
export interface ApprovalShown {
  command: string
  description: string
  choices: readonly ApprovalChoice[]
  kind?: ApprovalKind
  readWrite?: boolean
}

const titles: Record<ApprovalChoice, string> = { once: 'Allow once', session: 'Allow in this chat', always: 'Always allow', deny: 'Don’t allow' }

/** The key that picks a choice while its card waits and the message box is empty: only the two safe answers, so a stray digit never allows more than this once. */
export const approvalKeys: Partial<Record<string, ApprovalChoice>> = { Enter: 'once', '1': 'once', '2': 'deny' }

/** What a choice covers, from Hermes. On a folder or site, `once` lasts until the sandbox is switched off and `always` saves the rule. */
function explanation(choice: ApprovalChoice, kind: ApprovalKind, agentName: string): string {
  const command = kind === 'command'
  switch (choice) {
    case 'once':
      return command ? 'Runs this command this time only.' : 'Allows it until the sandbox is switched off.'
    case 'session':
      return command ? 'Allows commands like this one for the rest of this chat.' : 'Allows it for the rest of this chat.'
    case 'always':
      return command ? `Allows commands like this one in every chat with ${agentName}, from now on.` : `Saves it as a rule for ${agentName}, from now on.`
    case 'deny':
      return `Doesn’t run it. ${agentName} is told and carries on.`
  }
}

/** The line under the buttons for a choice that covers more than this once. */
function scope(choice: ApprovalChoice, kind: ApprovalKind, agentName: string): string | null {
  const command = kind === 'command'
  switch (choice) {
    case 'session':
      return command ? '“Allow in this chat” covers commands like this one until the chat ends.' : '“Allow in this chat” covers it until the chat ends.'
    case 'always':
      return command ? `“Always allow” covers commands like this one in every chat with ${agentName}.` : `“Always allow” saves it as a rule for ${agentName}.`
    case 'once':
      return command ? null : '“Allow once” lasts until the sandbox is switched off.'
    default:
      return null
  }
}

/** Allows more than this one command. */
const isWider = (choice: ApprovalChoice) => choice === 'always' || choice === 'session'

/**
 * A row of answers, measured by the card and not the window: a chat beside a side panel can be
 * narrower than the pair. There they stack at full width, in the same order, so Always allow and
 * Allow once stay at opposite ends and no label breaks inside a word.
 */
const rowLook = 'flex flex-wrap items-center gap-2 pt-1 @max-[17rem]:flex-col @max-[17rem]:items-stretch'
const pairLook = 'ml-auto flex shrink-0 gap-2 @max-[17rem]:ml-0 @max-[17rem]:flex-col'

const icons = { command: SquareTerminal, folder: Folder, site: Globe }

export function ApprovalCard({
  approval,
  agentName,
  onAnswer,
  showsKeys = false,
  disabled = false
}: {
  approval: ApprovalShown
  agentName: string
  onAnswer: (choice: ApprovalChoice) => void
  /** This card takes the message box's keys, so its buttons show them. */
  showsKeys?: boolean
  disabled?: boolean
}) {
  const { isPhone } = useShell()
  const { advancedView } = useChatPreferences()
  const [showsCommand, setShowsCommand] = useState(false)
  const commandId = useId()
  const kind = approval.kind ?? 'command'
  const heading = approvalHeading(approval, agentName)
  const words = plainDescription({ kind, command: approval.command, description: approval.description })
  // Leading to trailing in a row: the wider allows, then Don't allow and Allow once, the default.
  const order = (['always', 'session', 'deny', 'once'] as const).filter((choice) => approval.choices.includes(choice))
  const keys = showsKeys && !isPhone

  const button = (choice: ApprovalChoice, fill = false) => (
    <Tooltip key={choice}>
      <TooltipTrigger asChild>
        <CardButton prominent={choice === 'once'} fill={fill} disabled={disabled} onClick={() => onAnswer(choice)} className={cn('[overflow-wrap:normal]', !fill && 'whitespace-nowrap')} aria-description={explanation(choice, kind, agentName)}>
          {titles[choice]}
          {/* Return for the default and 2 for Don't allow; 1 also allows once. The wider allows take no key. */}
          {keys && (choice === 'once' || choice === 'deny') && (
            <span aria-hidden="true" className="font-mono opacity-55">
              {choice === 'once' ? '↩' : '2'}
            </span>
          )}
        </CardButton>
      </TooltipTrigger>
      <TooltipContent>{explanation(choice, kind, agentName)}</TooltipContent>
    </Tooltip>
  )

  const command = <CardCode>{approval.command}</CardCode>

  const advanced = (
    <>
      {command}
      {approval.description && <CardNote>{approval.description}</CardNote>}
      {isPhone ? (
        // Too narrow for a row: full-width buttons, Allow once on top and Always allow at the bottom, furthest from it.
        <div className="flex flex-col gap-2 pt-1">{[...order].reverse().map((choice) => button(choice, true))}</div>
      ) : (
        // As in a Mac dialog: Don't allow beside the default, the wider allows apart at the leading end, so Always allow is never one slip from it.
        <div className={rowLook}>
          {order.filter(isWider).map((choice) => button(choice))}
          <span className="min-w-4 flex-1 @max-[17rem]:hidden" />
          {/* Together, so a narrow card wraps the pair to the trailing end rather than leave the default alone. */}
          <div className={pairLook}>{order.filter((choice) => !isWider(choice)).map((choice) => button(choice))}</div>
        </div>
      )}
      {/* What each wider allow covers, on every layout. Each button's description says the same. */}
      <div aria-hidden="true" className="flex flex-col gap-0.5">
        {[...order].reverse().flatMap((choice) => {
          const line = scope(choice, kind, agentName)
          return line ? [<p key={choice} className="text-[12.5px] leading-[1.45] text-secondary-ink">{line}</p>] : []
        })}
      </div>
    </>
  )

  const answers = (['deny', 'once'] as const).filter((choice) => approval.choices.includes(choice))
  const wider = order.filter(isWider).reverse()
  const more = wider.length > 0 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <CardButton disabled={disabled} aria-description="Allows more than this once" className={isPhone ? 'w-full' : undefined}>
          More
          <ChevronDown className="size-3.5 opacity-60" aria-hidden="true" />
        </CardButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80">
        {wider.map((choice) => (
          <DropdownMenuItem key={choice} disabled={disabled} onSelect={() => onAnswer(choice)} className="flex-col items-start gap-0.5">
            <span className="text-[13px] font-medium">{titles[choice]}</span>
            <span className="text-[12px] text-secondary-ink">{explanation(choice, kind, agentName)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  const simple = (
    <>
      {/* A folder or site shows its path or host, which reads as one. */}
      {kind !== 'command' && command}
      {words && <p dir={textDirection(words)} className="text-[14px] leading-[1.45] text-ink">{words}</p>}
      {kind === 'command' && (
        <>
          <button type="button" onClick={() => setShowsCommand(!showsCommand)} aria-expanded={showsCommand} aria-controls={showsCommand ? commandId : undefined} className="-my-1 flex w-fit cursor-pointer items-center gap-1 rounded-md py-1 pr-1.5 text-[13px] text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <ChevronRight className={cn('size-3.5 transition-transform duration-150', showsCommand && 'rotate-90')} aria-hidden="true" />
            {showsCommand ? 'Hide Command' : 'Show Command'}
          </button>
          {showsCommand && <div id={commandId}>{command}</div>}
        </>
      )}
      {isPhone ? (
        // The two answers side by side, full width, and More under them.
        <div className="flex flex-col gap-2 pt-1">
          {/* A grid, so the two share the width: a full-width button doesn't shrink in a row. */}
          <div className="grid grid-cols-2 gap-2">{answers.map((choice) => button(choice, true))}</div>
          {more}
        </div>
      ) : (
        <div className={rowLook}>
          {more}
          <span className="min-w-4 flex-1 @max-[17rem]:hidden" />
          <div className={pairLook}>{answers.map((choice) => button(choice))}</div>
        </div>
      )}
    </>
  )

  return (
    <CardSurface label={`${heading}: ${advancedView ? approval.command : words}`}>
      <CardTitle icon={icons[kind]}>{heading}</CardTitle>
      <div className="@container flex flex-col gap-2.5">{advancedView ? advanced : simple}</div>
      {disabled && <CardStatus tone="waiting">Reconnecting to the gateway. You can answer once it’s back.</CardStatus>}
    </CardSurface>
  )
}
