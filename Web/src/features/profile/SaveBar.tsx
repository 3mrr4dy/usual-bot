/** Discard and Save for a profile page's text, in sight at the page's foot while there's something to save. */
import { Check, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import '@/features/profile/profile.css'

export type SaveState = 'idle' | 'saving' | 'saved'

/** `saved` shows for a moment, then goes. */
export function useSaveState(): [SaveState, (state: SaveState) => void] {
  const [state, setState] = useState<SaveState>('idle')
  useEffect(() => {
    if (state !== 'saved') return
    const timer = setTimeout(() => setState('idle'), 1800)
    return () => clearTimeout(timer)
  }, [state])
  return [state, setState]
}

export function SaveBar({ dirty, state, canSave, onSave, onDiscard }: { dirty: boolean; state: SaveState; canSave: boolean; onSave: () => void; onDiscard: () => void }) {
  const shown = dirty || state !== 'idle'
  // The buttons go as they're pressed; the keyboard stays here, so Esc and Tab carry on from the page.
  const bar = useRef<HTMLDivElement>(null)
  const press = (perform: () => void) => () => {
    bar.current?.focus({ preventScroll: true })
    perform()
  }
  return (
    <div ref={bar} tabIndex={-1} role="status" className="outline-none pointer-events-none sticky bottom-0 z-[1] -mx-4 mt-auto flex justify-center px-4 pt-3 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      {shown && (
        <div className="profile-save pointer-events-auto flex h-12 items-center gap-1.5 rounded-full bg-floating px-1.5 text-[14px] text-ink shadow-float ring-1 ring-border">
          {state === 'saving' ? (
            <span className="flex items-center gap-2 px-3">
              <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
              Saving…
            </span>
          ) : !dirty ? (
            <span className="flex items-center gap-2 px-3">
              <Check className="size-4 text-online" strokeWidth={2.5} aria-hidden="true" />
              Saved
            </span>
          ) : (
            <>
              <Button type="button" variant="ghost" className="rounded-full pointer-coarse:h-11" onClick={press(onDiscard)}>
                Discard
              </Button>
              <Button type="button" className="rounded-full pointer-coarse:h-11" disabled={!canSave} onClick={press(onSave)}>
                Save
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
