import { Check, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import { iconButton } from './sessionLook'

/** A name being edited in its row. Leaving the field keeps a changed name; Escape and Cancel drop it. */
export function SessionNameForm({ name, className, buttonClass, onSave, onClose }: {
  name: string
  className?: string
  buttonClass?: string
  onSave: (name: string) => void
  /** `refocus`: it was closed from the keyboard or its buttons, so focus goes back to what opened it. */
  onClose: (refocus: boolean) => void
}) {
  const [draft, setDraft] = useState(name)
  const field = useRef<HTMLInputElement>(null)
  // A menu that opened this may still pull focus back as it closes: that is not leaving the field.
  const ready = useRef(false)
  const done = useRef(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== field.current) field.current?.focus()
      ready.current = true
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const close = (save: boolean, refocus: boolean) => {
    if (done.current) return
    done.current = true
    const next = draft.trim()
    if (save && next && next !== name.trim()) onSave(next)
    onClose(refocus)
  }
  // Safari doesn't focus a button it clicks, so without this the field would save before Cancel is heard.
  const holdFocus = (event: { preventDefault: () => void }) => event.preventDefault()
  return (
    <form
      className={cn('flex items-center rounded-[10px] bg-field ps-3 pe-0.5 ring-1 ring-ring ring-inset', className)}
      onSubmit={event => {
        event.preventDefault()
        if (draft.trim()) close(true, true)
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        close(false, true)
      }}
      onBlur={event => {
        // Switching to another window isn't leaving the field either.
        if (!ready.current || !document.hasFocus() || event.currentTarget.contains(event.relatedTarget)) return
        close(true, false)
      }}
    >
      <input
        ref={field}
        autoFocus
        onFocus={event => event.target.select()}
        aria-label="Session name"
        autoComplete="off"
        enterKeyHint="done"
        dir={textDirection(draft)}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        className="h-9 min-w-0 flex-1 bg-transparent text-base outline-none pointer-coarse:h-11 sm:text-sm"
      />
      <button type="submit" aria-label="Save name" disabled={!draft.trim()} onMouseDown={holdFocus} className={cn(iconButton, 'disabled:cursor-default disabled:opacity-40', buttonClass)}><Check size={16} /></button>
      <button type="button" aria-label="Cancel rename" onMouseDown={holdFocus} onClick={() => close(false, true)} className={cn(iconButton, buttonClass)}><X size={16} /></button>
    </form>
  )
}
