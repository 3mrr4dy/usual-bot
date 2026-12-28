/** Radix normally dismisses the whole chain on Escape. Return to the row that opened this level. */
import { createContext, useRef, useState } from 'react'

interface SubmenuProps {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
}

export const SubmenuLevel = createContext<{
  trigger: React.RefObject<HTMLDivElement | null>
  back: (event: KeyboardEvent) => void
} | null>(null)

export function useSubmenu({ open, defaultOpen, onOpenChange }: SubmenuProps) {
  const [shown, setShown] = useState(defaultOpen ?? false)
  const trigger = useRef<HTMLDivElement>(null)
  function change(next: boolean) {
    if (open === undefined) setShown(next)
    onOpenChange?.(next)
  }
  function back(event: KeyboardEvent) {
    if (event.defaultPrevented || event.isComposing) return
    event.preventDefault()
    change(false)
    trigger.current?.focus({ preventScroll: true })
  }
  return { level: { trigger, back }, open: open ?? shown, change }
}
