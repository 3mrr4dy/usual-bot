/**
 * Port of UsualUI/Thread/QuestionCard.swift: the Bot's questions, answered in the chat. Pick a
 * suggestion or type your own answer.
 *
 * One question with one answer takes Grok's lighter card: a choice answers at once, ✕ skips, and
 * the message box below, which says so itself, answers in your own words. Anything more keeps a form with Send.
 */
import { Check, X } from 'lucide-react'
import { useId, useState } from 'react'
import { IconButton } from '@/components/IconButton'
import type { ClarifyPrompt, ClarifyQuestion } from '@/model/chat/prompts'
import { cn } from '@/lib/utils'
import { textDirection } from '@/lib/bidi'
import { CardActions, CardButton, CardHeader, CardNote, CardOffline, CardSurface, choiceLetter, moveThroughChoices } from '@/features/thread/cards/Card'
import { useChosen } from '@/features/thread/cards/cardPlace'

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
  const [pressed, setPressed] = useState<string | null>(null)
  const chosenHere = useChosen(pressed)
  const question = prompt.questions[0]

  if (answersFromBox && question) {
    return (
      <CardSurface label={`${agentName} has a question`}>
        <CardHeader
          title={question.text}
          trailing={<IconButton label="Skip the question" tip="Skip" icon={X} look="plain" size={28} className="-mt-0.5 -mb-1.5" disabled={disabled} onClick={onSkip} />}
        />
        {question.choices.length > 0 && (
          <div className="flex flex-col px-1.5 pb-1.5" onKeyDown={moveThroughChoices}>
            {question.choices.map((choice, index) => (
              <Choice
                key={choice}
                index={index}
                choice={choice}
                picked={chosenHere === choice}
                faded={chosenHere !== null && chosenHere !== choice}
                disabled={disabled}
                onClick={() => {
                  setPressed(choice)
                  onAnswer({ [question.id]: [choice] })
                }}
              />
            ))}
          </div>
        )}
        {disabled && <CardOffline />}
      </CardSurface>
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
      <div className="card-part pt-2">
        {disabled && <CardOffline />}
        <CardActions>
          <CardButton disabled={disabled} onClick={onSkip}>
            Skip
          </CardButton>
          <CardButton tone="primary" disabled={disabled || !isComplete(prompt, answers)} onClick={() => onAnswer(answers)}>
            Send
          </CardButton>
        </CardActions>
      </div>
    </CardSurface>
  )
}

function QuestionForm({ question, picked, typed, onToggle, onType }: { question: ClarifyQuestion; picked: string[]; typed: string; onToggle: (choice: string) => void; onType: (text: string) => void }) {
  const field = useId()
  const hint = question.choices.length === 0 ? 'Your answer' : 'Or type your own answer'
  return (
    // A fieldset is as wide as its longest word unless told otherwise.
    <fieldset className="min-w-0 [&+&]:border-t [&+&]:border-ink/8">
      <legend className="contents">
        <CardHeader title={question.text}>
          {question.allowsMultiple && <CardNote>Pick any that fit.</CardNote>}
        </CardHeader>
      </legend>
      {question.choices.length > 0 && (
        <div className="flex flex-col px-1.5 pb-1.5" onKeyDown={moveThroughChoices}>
          {question.choices.map((choice, index) => (
            <Choice key={choice} index={index} choice={choice} picked={picked.includes(choice)} multiple={question.allowsMultiple} onClick={() => onToggle(choice)} />
          ))}
        </div>
      )}
      <label htmlFor={field} className="sr-only">
        {hint}
      </label>
      <div className="card-part card-row px-3.5 has-[:focus-visible]:after:absolute has-[:focus-visible]:after:inset-[3px] has-[:focus-visible]:after:rounded-[14px] has-[:focus-visible]:after:ring-2 has-[:focus-visible]:after:ring-ring after:pointer-events-none">
        <textarea
          id={field}
          rows={1}
          dir={textDirection(typed)}
          value={typed}
          placeholder={hint}
          className="message-text block field-sizing-content max-h-28 min-h-10 w-full resize-none bg-transparent py-[9px] text-ink outline-none placeholder:text-secondary-ink"
          onChange={(event) => onType(event.target.value)}
        />
      </div>
    </fieldset>
  )
}

/** A choice, as a row of the card with its letter leading. The letter presses it only while the focus is in the list: typed anywhere else it's text. */
function Choice({ index, choice, picked, faded = false, multiple = false, disabled = false, onClick }: { index: number; choice: string; picked: boolean; /** Another was chosen. */ faded?: boolean; multiple?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role={multiple ? 'checkbox' : undefined}
      aria-checked={multiple ? picked : undefined}
      aria-pressed={multiple ? undefined : picked}
      aria-keyshortcuts={choiceLetter(index)}
      disabled={disabled}
      onClick={onClick}
      className={cn('card-row card-choice message-text flex min-h-10 w-full min-w-0 cursor-pointer items-start gap-2.5 px-2 py-2 text-left text-ink outline-none disabled:cursor-default disabled:opacity-50 pointer-coarse:min-h-11', faded && 'opacity-45')}
    >
      <span aria-hidden="true" className="flex h-[1.5em] shrink-0 items-center">
        <span className={cn('flex size-6 items-center justify-center rounded-[6px] text-[12px] font-medium', picked ? 'card-primary' : 'bg-ink/8 text-secondary-ink')}>{picked ? <Check className="size-3.5" /> : choiceLetter(index)}</span>
      </span>
      <span dir={textDirection(choice)} className="min-w-0 flex-1 text-start">
        {choice}
      </span>
    </button>
  )
}
