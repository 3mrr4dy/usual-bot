/**
 * Port of UsualUI/Thread/ApprovalCard.swift: the Bot asking to run a command, or in a sandbox to open
 * a folder or reach a site, answered right in the chat or room. Allow once is the default: filled, and
 * what Return does while the message box is empty. The Simple view leads with what a command does in
 * plain words, keeps the command behind Show Command, and offers Don't allow and Allow once, with the
 * wider allows in More.
 */
import { Check, ChevronDown, ChevronRight, Folder, Globe, SquareTerminal, X } from 'lucide-react'
import { useId, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { approvalKeyChoice } from '@/features/composer/approvalKeys'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { cn } from '@/lib/utils'
import { approvalHeading, type ApprovalKind, plainDescription } from '@/model/chat/approvalWords'
import type { ApprovalChoice } from '@/model/chat/prompts'
import { CardActions, CardButton, CardCode, CardHeader, CardNote, CardOffline, CardSurface } from '@/features/thread/cards/Card'
import { useChosen } from '@/features/thread/cards/cardPlace'

/** What the card shows of an approval: a chat's `ApprovalPrompt`, or a room member's. */
export interface ApprovalShown {
  command: string
  description: string
  choices: readonly ApprovalChoice[]
  kind?: ApprovalKind
  readWrite?: boolean
}

const titles: Record<ApprovalChoice, string> = { once: 'Allow once', session: 'Allow in this chat', always: 'Always allow', deny: 'Don’t allow' }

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

/** The line over the buttons for a choice that covers more than this once. */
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

const icons = { command: SquareTerminal, folder: Folder, site: Globe }

/** What the card says for the moment it takes to fold away. */
const answered: Record<ApprovalChoice, string> = { once: 'Allowed once', session: 'Allowed in this chat', always: 'Always allowed', deny: 'Not allowed' }

export function ApprovalCard({
  approval,
  agentName,
  onAnswer,
  disabled = false
}: {
  approval: ApprovalShown
  agentName: string
  onAnswer: (choice: ApprovalChoice) => void
  disabled?: boolean
}) {
  const { advancedView } = useChatPreferences()
  const [showsCommand, setShowsCommand] = useState(false)
  const [pressed, setPressed] = useState<ApprovalChoice | null>(null)
  const chosen = useChosen(pressed)
  const commandId = useId()
  const kind = approval.kind ?? 'command'
  const heading = approvalHeading(approval, agentName)
  const words = plainDescription({ kind, command: approval.command, description: approval.description })
  const offers = (choice: ApprovalChoice) => approval.choices.includes(choice)
  const wider = (['session', 'always'] as const).filter(offers)
  const answer = (choice: ApprovalChoice) => {
    setPressed(choice)
    onAnswer(choice)
  }

  const button = (choice: ApprovalChoice) => (
    <Tooltip key={choice}>
      <TooltipTrigger asChild>
        <CardButton tone={choice === 'once' ? 'primary' : 'quiet'} disabled={disabled} onClick={() => answer(choice)} className="whitespace-nowrap" aria-description={explanation(choice, kind, agentName)}>
          {titles[choice]}
        </CardButton>
      </TooltipTrigger>
      <TooltipContent>{explanation(choice, kind, agentName)}</TooltipContent>
    </Tooltip>
  )

  const more = wider.length > 0 && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <CardButton disabled={disabled} aria-description="Allows more than this once" className="gap-1">
          More
          <ChevronDown className="size-3.5 opacity-70" aria-hidden="true" />
        </CardButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-80">
        {wider.map((choice) => (
          <DropdownMenuItem key={choice} disabled={disabled} onSelect={() => answer(choice)} className="flex-col items-start gap-0.5">
            <span className="text-[13px] font-medium">{titles[choice]}</span>
            <span className="text-[12px] text-secondary-ink">{explanation(choice, kind, agentName)}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  // A folder or site shows its path or host in both views, which reads as one; a command only once asked for in the Simple one.
  const showsCode = advancedView || kind !== 'command' || showsCommand
  const scopes = advancedView ? (['once', 'session', 'always'] as const).filter(offers).flatMap((choice) => scope(choice, kind, agentName) ?? []) : []

  return (
    <CardSurface
      label={`${heading}: ${advancedView ? approval.command : words}`}
      onKeyDown={(event) => {
        // The message box's 1 and 2, with the focus on the card. Return stays with the button it's on.
        if (disabled || event.repeat || event.key === 'Enter') return
        const choice = approvalKeyChoice(event.nativeEvent, true, approval.choices)
        if (!choice) return
        event.preventDefault()
        answer(choice)
      }}
    >
      <CardHeader icon={icons[kind]} title={heading}>
        {(advancedView ? approval.description : words) && <CardNote>{advancedView ? approval.description : words}</CardNote>}
        {!advancedView && kind === 'command' && (
          <button
            type="button"
            onClick={() => setShowsCommand(!showsCommand)}
            aria-expanded={showsCommand}
            aria-controls={showsCommand ? commandId : undefined}
            className="relative flex w-fit cursor-pointer items-center gap-0.5 rounded-md text-[13px] leading-5 text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:text-[14px] pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-3"
          >
            {showsCommand ? 'Hide Command' : 'Show Command'}
            <ChevronRight className={cn('size-3.5 transition-transform duration-150', showsCommand && 'rotate-90')} aria-hidden="true" />
          </button>
        )}
      </CardHeader>
      {showsCode && (
        <div className={cn(showsCommand && 'card-part-in')}>
          <CardCode id={commandId} folds>
            {approval.command}
          </CardCode>
        </div>
      )}
      {/* What each wider allow covers, on every layout: a phone shows no tooltip. Each button's description says the same. */}
      {scopes.length > 0 && (
        <p aria-hidden="true" className="card-part px-3.5 pt-2 pb-1.5 text-[12.5px] leading-[18px] text-secondary-ink">
          {scopes.join(' ')}
        </p>
      )}
      {disabled && <CardOffline />}
      {chosen ? (
        <p className="flex min-h-10 items-center justify-end gap-1.5 px-3.5 pb-2 text-[13px] font-medium text-ink">
          {chosen === 'deny' ? <X className="size-3.5" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
          {answered[chosen]}
        </p>
      ) : (
        <CardActions divided={showsCode && scopes.length === 0} start={advancedView ? wider.map((choice) => button(choice)) : more}>
          {offers('deny') && button('deny')}
          {offers('once') && button('once')}
        </CardActions>
      )}
    </CardSurface>
  )
}
