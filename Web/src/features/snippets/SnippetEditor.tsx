/** Writes a saved prompt: its name, which can be left out, and its text. */
import { useId, useState, type KeyboardEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useFieldDirection } from '@/features/composer/composerBidi'
import { promptVariables } from '@/features/snippets/promptVariables'
import { snippetTitle } from '@/features/snippets/snippetLibrary'

export interface SnippetDraft {
  /** `null` for a new one. */
  id: string | null
  title: string
  text: string
}

export function SnippetEditor({
  draft,
  onChange,
  save,
  cancel,
  remove
}: {
  draft: SnippetDraft
  onChange: (draft: SnippetDraft) => void
  /** Whether the browser kept it. */
  save: () => boolean
  cancel: () => void
  /** Asks first. */
  remove: () => void
}) {
  const id = useId()
  const titleDirection = useFieldDirection(draft.title)
  const textDirection = useFieldDirection(draft.text)
  const [failed, setFailed] = useState(false)
  const canSave = draft.text.trim() !== ''
  const variables = promptVariables(draft.text)
  const submit = () => {
    if (canSave) setFailed(!save())
  }
  const keyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return
    event.preventDefault()
    submit()
  }

  return (
    <form
      className="flex min-h-0 flex-col gap-4 p-[18px]"
      onKeyDown={keyDown}
      onSubmit={(event) => {
        event.preventDefault()
        // React hands a portal's events to its parents, so the composer's own form would hear it too.
        event.stopPropagation()
        submit()
      }}
    >
      <h2 className="text-[15px] font-semibold text-ink">{draft.id === null ? 'New Prompt' : 'Edit Prompt'}</h2>
      <div className="flex min-h-0 flex-col gap-1.5">
        <Label htmlFor={`${id}-text`}>Prompt</Label>
        <Textarea
          id={`${id}-text`}
          autoFocus
          value={draft.text}
          {...textDirection}
          aria-describedby={`${id}-hint`}
          onChange={(event) => onChange({ ...draft, text: event.target.value })}
          className="max-h-[40dvh] min-h-32 resize-none overflow-y-auto text-start"
        />
        <p id={`${id}-hint`} className="text-[12.5px] wrap-anywhere text-secondary-ink">
          {variables.length ? (
            <>
              Asks before inserting:{' '}
              {variables.map((name, index) => (
                <span key={name}>
                  {index > 0 && ', '}
                  <bdi>{name}</bdi>
                </span>
              ))}
            </>
          ) : (
            <>
              For a part that changes each time, type a name like <bdi>{'{{domain}}'}</bdi> or <bdi>{'{{التاريخ}}'}</bdi>.
            </>
          )}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-title`}>Name (optional)</Label>
        <Input
          id={`${id}-title`}
          value={draft.title}
          {...titleDirection}
          autoComplete="off"
          placeholder={snippetTitle({ title: '', text: draft.text }) || 'The first line is used'}
          onChange={(event) => onChange({ ...draft, title: event.target.value })}
          className="text-start"
        />
      </div>
      {failed && (
        <p role="alert" className="text-[12.5px] text-destructive">
          This browser couldn’t save the prompt. Allow this site to store data, or free some space, then save again.
        </p>
      )}
      <div className="flex items-center gap-2">
        {draft.id !== null && (
          <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={remove}>
            Delete…
          </Button>
        )}
        <span className="flex-1" />
        <Button type="button" variant="outline" onClick={cancel}>Cancel</Button>
        <Button type="submit" disabled={!canSave}>Save</Button>
      </div>
    </form>
  )
}
