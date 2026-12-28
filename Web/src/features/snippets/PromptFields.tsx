/** Fills in a saved prompt's blanks before it goes in the message box, and shows how it will read. */
import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { fieldDirection, shownDirection, useFieldDirection } from '@/features/composer/composerBidi'
import { fillPrompt, promptParts, promptVariables } from '@/features/snippets/promptVariables'
import { cn } from '@/lib/utils'

export function PromptFields({
  title,
  prompt,
  insert,
  cancel
}: {
  title: string
  prompt: string
  insert: (text: string) => void
  cancel: () => void
}) {
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const [values, setValues] = useState<ReadonlyMap<string, string>>(new Map())
  const names = promptVariables(prompt)
  const isEmpty = (name: string) => !values.get(name)?.trim()
  const ready = !names.some(isEmpty)
  const direction = fieldDirection(fillPrompt(prompt, values))
  const submit = () => {
    if (ready) insert(fillPrompt(prompt, values))
  }
  /** Return goes to the next empty field, and inserts once there is none. */
  const keyDown = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    // Still held from choosing the prompt in the list.
    if (event.repeat) return
    const order = [...names.keys()]
    const next = [...order.slice(index + 1), ...order.slice(0, index + 1)].find((at) => isEmpty(names[at]))
    if (next === undefined) submit()
    else form.current?.querySelectorAll('input')[next]?.focus()
  }

  return (
    <form
      ref={form}
      aria-labelledby={`${id}-heading`}
      className="flex min-h-0 flex-col gap-4 p-[18px]"
      onSubmit={(event) => {
        event.preventDefault()
        // React hands a portal's events to its parents, so the composer's own form would hear it too.
        event.stopPropagation()
        submit()
      }}
    >
      <div className="flex shrink-0 flex-col gap-1">
        <h2 id={`${id}-heading`} className="text-[15px] font-semibold text-ink">Fill In Prompt</h2>
        <p dir={shownDirection(title)} className="truncate text-start text-[12.5px] text-secondary-ink">{title}</p>
      </div>
      {/* The margin and padding keep the focus ring from being cut off. */}
      <div className="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-1 pb-1">
        {names.map((name, index) => (
          <Field
            key={name}
            id={`${id}-${index}`}
            name={name}
            value={values.get(name) ?? ''}
            autoFocus={index === 0}
            last={index === names.length - 1}
            onChange={(value) => setValues(new Map(values).set(name, value))}
            onKeyDown={(event) => keyDown(event, index)}
          />
        ))}
        <div className="flex flex-col gap-1.5">
          <h3 id={`${id}-preview`} className="text-sm leading-none font-medium text-ink">Preview</h3>
          <div
            role="group"
            aria-labelledby={`${id}-preview`}
            tabIndex={0}
            dir={direction}
            className={cn(
              'max-h-[30dvh] min-h-16 overflow-y-auto rounded-md border border-border px-3 py-2 text-start text-[13px] leading-relaxed wrap-anywhere whitespace-pre-wrap text-ink outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
              // Lines that disagree each take their own side, as in the message box.
              direction === 'auto' && '[unicode-bidi:plaintext]'
            )}
          >
            {promptParts(prompt).map((part, index) =>
              part.name === undefined ? (
                part.text
              ) : (
                <bdi key={index} dir="auto" className={cn('inline-block max-w-full rounded-[4px] bg-selection align-bottom', isEmpty(part.name) && 'text-secondary-ink')}>
                  {values.get(part.name) || part.text}
                </bdi>
              )
            )}
          </div>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        <Button type="button" variant="ghost" className="me-auto" onClick={() => insert(prompt)}>Insert as Written</Button>
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={cancel}>Back</Button>
          <Button type="submit" disabled={!ready}>Insert</Button>
        </div>
      </div>
    </form>
  )
}

function Field({
  id,
  name,
  value,
  autoFocus,
  last,
  onChange,
  onKeyDown
}: {
  id: string
  name: string
  value: string
  autoFocus: boolean
  last: boolean
  onChange: (value: string) => void
  onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
}) {
  const direction = useFieldDirection(value)
  const nameDirection = shownDirection(name)
  return (
    <div dir={nameDirection} className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="leading-normal wrap-anywhere">{name}</Label>
      <Input
        id={id}
        value={value}
        {...direction}
        // Empty, it starts on its name's side.
        dir={value === '' ? nameDirection : direction.dir}
        autoFocus={autoFocus}
        autoComplete="off"
        enterKeyHint={last ? 'done' : 'next'}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        className="shrink-0 text-start"
      />
    </div>
  )
}
