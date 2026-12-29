/** A search field for Settings: Esc clears what's typed before it closes Settings. */
import { Search, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export function SearchField({ label, value, onChange, className }: { label: string; value: string; onChange: (value: string) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null)
  const filled = value !== ''
  useEffect(() => {
    if (!filled) return
    // On the window, ahead of the dialog's own Esc, which listens on the document as it captures.
    const clear = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || document.activeElement !== input.current) return
      event.preventDefault()
      event.stopImmediatePropagation()
      onChange('')
    }
    window.addEventListener('keydown', clear, { capture: true })
    return () => window.removeEventListener('keydown', clear, { capture: true })
  }, [filled, onChange])
  return (
    <div className={cn('relative', className)}>
      <Search aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-secondary-ink" />
      <Input ref={input} type="text" role="searchbox" dir="auto" aria-label={label} placeholder={label} value={value} onChange={(event) => onChange(event.target.value)} autoComplete="off" spellCheck={false} className="px-9 pointer-coarse:h-11" />
      {filled && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
          className="absolute end-1 top-1/2 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-full text-secondary-ink outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" className="size-3.5" />
        </button>
      )}
    </div>
  )
}
