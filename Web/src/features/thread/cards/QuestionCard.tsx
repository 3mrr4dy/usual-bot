/**
 * Port of UsualUI/Thread/QuestionCard.swift: the Bot's questions, answered in the chat. Pick a
 * suggestion or type your own answer.
 *
 * One question with one answer takes Grok's lighter card: a choice answers at once, ✕ skips, and
 * the message box below answers in your own words. Anything more keeps a form with Send.
 */
import { Check, MessageCircleQuestion, X } from 'lucide-react'
import { useId, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import { Textarea } from '@/components/ui/textarea'
import type { ClarifyPrompt, ClarifyQuestion } from '@/model/chat/prompts'
import { cn } from '@/lib/utils'
import { textDirection } from '@/lib/bidi'
import { CardActions, CardButton, CardStatus, CardSurface, moveThroughChoices } from '@/features/thread/cards/Card'

type Answers = Record<string, string[]>

/** Typed text replaces a single choice and adds to multiple ones. */
export function questionAnswers(prompt: ClarifyPrompt, picked: Answers, typed: Record<string, string>): Answers {
  const result: Answers = {}
  for (const question of prompt.questions) {
    const own = (typed[question.id] ?? '').trim()
    const chosen = picked[question.id] ?? []
    result[question.id] = own === '' ? chosen : question.allowsMultiple ? [...chosen, own] : [own]
  }
  return result
}

/** Every question has an answer. */
export function isComplete(prompt: ClarifyPrompt, answers: Answers): boolean {
  return prompt.questions.every((question) => (answers[question.id] ?? []).length > 0)
}

/** A, B, C… for a choice. Past Z, the number. */
function letter(index: number): string {
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1)
}

export function QuestionCard({
  prompt,
  agentName,
  answersFromBox,
  disabled = false,
  onAnswer,
  onSkip
}: {
  prompt: ClarifyPrompt
  agentName: string
  /** The message box answers this question, so the card needs no field or Send. */
  answersFromBox: boolean
  /** Offline: nothing can be sent or skipped, and what's typed or picked in a form stays. */
  disabled?: boolean
  onAnswer: (answers: Answers) => void
  onSkip: () => void
}) {
  const [picked, setPicked] = useState<Answers>({})
  const [typed, setTyped] = useState<Record<string, string>>({})
  const question = prompt.questions[0]

  if (answersFromBox && question) {
    return (
      <div className="flex flex-col gap-2">
        <CardSurface label={`${agentName} has a question`}>
          <div className="flex items-start gap-3">
            <QuestionTitle question={question} />
            <IconButton label="Skip the question" tip="Skip" icon={X} look="plain" size={28} className="-mt-1 -mr-1 ml-auto" disabled={disabled} onClick={onSkip} />
          </div>
          {question.choices.length > 0 && (
            <div className="flex flex-col gap-2" onKeyDown={moveThroughChoices}>
              {question.choices.map((choice, index) => (
                <Choice key={choice} index={index} choice={choice} picked={false} disabled={disabled} onClick={() => onAnswer({ [question.id]: [choice] })} />
              ))}
            </div>
          )}
          {disabled && <CardStatus tone="waiting">Reconnecting to the gateway. You can answer once it’s back.</CardStatus>}
        </CardSurface>
        {!disabled && <p className="pl-4 text-[12.5px] text-secondary-ink">Or answer in the chat below</p>}
      </div>
    )
  }

  /** What's chosen in a question. Your own words replace a single choice, so it stops showing as picked. */
  const chosen = (item: ClarifyQuestion) => (!item.allowsMultiple && (typed[item.id] ?? '').trim() !== '' ? [] : (picked[item.id] ?? []))
  const toggle = (choice: string, item: ClarifyQuestion) => {
    const current = chosen(item)
    let next: string[]
    if (current.includes(choice)) next = current.filter((value) => value !== choice)
    else {
      next = item.allowsMultiple ? [...current, choice] : [choice]
      if (!item.allowsMultiple) setTyped((value) => ({ ...value, [item.id]: '' }))
    }
    setPicked((value) => ({ ...value, [item.id]: next }))
  }
  const answers = questionAnswers(prompt, picked, typed)

  return (
    <CardSurface label={prompt.questions.length === 1 ? `${agentName} has a question` : `${agentName} has some questions`}>
      <div className="flex flex-col gap-4">
        {prompt.questions.map((item) => (
          <QuestionForm
            key={item.id}
            question={item}
            picked={chosen(item)}
            typed={typed[item.id] ?? ''}
            onToggle={(choice) => toggle(choice, item)}
            onType={(text) => setTyped((value) => ({ ...value, [item.id]: text }))}
          />
        ))}
      </div>
      {disabled && <CardStatus tone="waiting">Reconnecting to the gateway. You can answer once it’s back.</CardStatus>}
      <CardActions>
        <CardButton disabled={disabled} onClick={onSkip}>Skip</CardButton>
        <CardButton prominent disabled={disabled || !isComplete(prompt, answers)} onClick={() => onAnswer(answers)}>
          Send
        </CardButton>
      </CardActions>
    </CardSurface>
  )
}

function QuestionTitle({ question }: { question: ClarifyQuestion }) {
  return (
    <h3 className="message-text flex min-w-0 items-start gap-2 text-[14px] font-semibold text-ink max-sm:text-[15px]">
      <MessageCircleQuestion className="mt-0.5 size-4 shrink-0 text-needs-you-ink" aria-hidden="true" />
      <span dir={textDirection(question.text)} className="min-w-0 flex-1 text-start">{question.text}</span>
    </h3>
  )
}

function QuestionForm({ question, picked, typed, onToggle, onType }: { question: ClarifyQuestion; picked: string[]; typed: string; onToggle: (choice: string) => void; onType: (text: string) => void }) {
  const field = useId()
  return (
    // A fieldset is as wide as its longest word unless told otherwise.
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="contents">
        <QuestionTitle question={question} />
      </legend>
      {question.choices.length > 0 && (
        <div className="flex flex-col gap-2" onKeyDown={moveThroughChoices}>
          {question.choices.map((choice, index) => (
            <Choice key={choice} index={index} choice={choice} picked={picked.includes(choice)} multiple={question.allowsMultiple} onClick={() => onToggle(choice)} />
          ))}
        </div>
      )}
      <label htmlFor={field} className="sr-only">
        {question.choices.length === 0 ? 'Your answer' : 'Or type your own answer'}
      </label>
      <Textarea
        id={field}
        rows={1}
        dir={textDirection(typed)}
        value={typed}
        placeholder={question.choices.length === 0 ? 'Your answer' : 'Or type your own answer'}
        className="max-h-28 min-h-10 resize-none rounded-[12px] bg-pane shadow-none dark:bg-pane"
        onChange={(event) => onType(event.target.value)}
      />
    </fieldset>
  )
}

/** A full-width bordered button per choice, its letter leading, as a list of options. Round, as a list marker: typing a letter mustn't answer. */
function Choice({ index, choice, picked, multiple = false, disabled = false, onClick }: { index: number; choice: string; picked: boolean; multiple?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role={multiple ? 'checkbox' : undefined}
      aria-checked={multiple ? picked : undefined}
      aria-pressed={multiple ? undefined : picked}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'message-text flex min-h-10 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-[12px] border border-border bg-pane px-3 py-2 text-left text-[14px] text-ink outline-none transition-colors duration-100 hover:bg-selection active:bg-accent disabled:pointer-events-none disabled:opacity-50 max-sm:text-[15px] pointer-coarse:min-h-11 focus-visible:ring-[3px] focus-visible:ring-ring/50',
        picked && 'border-ink bg-selection'
      )}
    >
      <span
        aria-hidden="true"
        className={cn('flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-[12px] font-semibold', picked ? 'border-primary bg-primary text-primary-foreground' : 'bg-pane text-secondary-ink')}
      >
        {letter(index)}
      </span>
      <span dir={textDirection(choice)} className="min-w-0 flex-1 text-start">{choice}</span>
      {picked && <Check className="size-4 shrink-0 text-ink" aria-hidden="true" />}
    </button>
  )
}
