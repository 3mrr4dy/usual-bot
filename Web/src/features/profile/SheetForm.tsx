/**
 * Port of UsualUI/SheetForm.swift: every profile sheet's frame. A dialog with its title, a Back
 * button where there's somewhere to go back to, Cancel, and the main action (Create, Add, Save,
 * Done or Delete) at the bottom right. A destructive action is red and never the default, so
 * Return can't press it. `busy` names what's under way, such as "Creating…", and keeps the sheet
 * open until it's done.
 */
import { ChevronLeft, LoaderCircle } from 'lucide-react'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@/components/ui/sheets.css'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { VisibleArea } from '@/components/ui/VisibleArea'
import { cn } from '@/lib/utils'

export interface SheetAction {
  title: string
  destructive?: boolean
  /** Off until the form is filled in. */
  enabled?: boolean
  /** Return presses it. Off where pressing it by accident would lose something. */
  isDefault?: boolean
  perform: () => void
}

export interface SheetBack {
  /** What a screen reader says for Back, naming where it goes. */
  label: string
  perform: () => void
}

export function SheetForm({
  open = true,
  title,
  description,
  back,
  cancel,
  action,
  busy,
  extra,
  wide = false,
  children
}: {
  open?: boolean
  title: string
  /** Said by screen readers when the sheet opens; shown when `showDescription`. */
  description?: string
  back?: SheetBack | null
  /** Absent leaves Cancel out, for a sheet whose action only closes it (Done). Closing it another way (Esc, outside) calls it, or the action. */
  cancel?: (() => void) | null
  action?: SheetAction | null
  busy?: string | null
  /** At the bottom left: a secondary action such as Remove. */
  extra?: ReactNode
  wide?: boolean
  children: ReactNode
}) {
  useFocusReturn()
  const form = useRef<HTMLFormElement>(null)
  useBusyFocus(form, !!busy)
  const close = () => {
    if (busy) return
    if (cancel) cancel()
    else if (back) back.perform()
    else if (action) action.perform()
  }
  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    if (action && action.isDefault !== false && action.enabled !== false && !busy && !action.destructive) action.perform()
  }
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent
        showCloseButton={false}
        className={cn(
          'ui-sheet-form flex flex-col gap-0 overflow-hidden rounded-card bg-floating p-0 shadow-float',
          wide ? 'sm:max-w-lg' : 'sm:max-w-[460px]'
        )}
        onEscapeKeyDown={(event) => {
          // Esc goes back a page before it closes the sheet, as on the Mac.
          if (busy) event.preventDefault()
          else if (back) {
            event.preventDefault()
            back.perform()
          }
        }}
        onInteractOutside={(event) => busy && event.preventDefault()}
      >
        <VisibleArea />
        <form ref={form} tabIndex={-1} aria-busy={!!busy} onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col outline-none">
          <header className="flex shrink-0 items-center gap-2 border-b border-border px-5 py-3.5">
            {back && (
              <Button type="button" variant="ghost" size="icon-sm" className="-ml-2" aria-label={back.label} onClick={back.perform} disabled={!!busy}>
                <ChevronLeft aria-hidden="true" />
              </Button>
            )}
            <DialogTitle className="min-w-0 flex-1 truncate text-[15px] leading-5 font-semibold text-ink">{title}</DialogTitle>
            <DialogDescription className="sr-only">{description ?? title}</DialogDescription>
          </header>
          <div className="min-h-0 flex-1 scroll-py-4 overflow-y-auto overscroll-contain px-5 py-4">
            <fieldset disabled={!!busy} className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0">
              {children}
            </fieldset>
          </div>
          {(cancel || action || extra || busy) && (
            <footer className="ui-sheet-footer flex shrink-0 flex-wrap items-center gap-2 border-t border-border px-5 py-3">
              {extra}
              {/* Always here, taking the spare room, so the buttons stay put when work starts. */}
              <span className={cn('flex flex-1 justify-end', busy && 'min-w-24')} role="status">
                {busy && (
                  <span className="ui-busy flex min-w-0 items-center gap-1.5 text-[12.5px] leading-tight text-secondary-ink">
                    <LoaderCircle className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />
                    {busy}
                  </span>
                )}
              </span>
              {cancel && (
                <Button type="button" variant="outline" size="sm" onClick={cancel} disabled={!!busy}>
                  Cancel
                </Button>
              )}
              {action && (
                <Button
                  type={action.isDefault === false || action.destructive ? 'button' : 'submit'}
                  variant={action.destructive ? 'destructive' : 'default'}
                  size="sm"
                  disabled={action.enabled === false || !!busy}
                  onClick={action.isDefault === false || action.destructive ? action.perform : undefined}
                >
                  {action.title}
                </Button>
              )}
            </footer>
          )}
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A group of fields in a sheet, with an optional heading above and note below. */
export function SheetSection({ title, footer, children, className }: { title?: ReactNode; footer?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <section className={cn('flex flex-col gap-2', className)}>
      {title && <h3 className="text-[12.5px] font-medium text-secondary-ink">{title}</h3>}
      {children}
      {footer && <div className="text-[12px] leading-snug text-secondary-ink">{footer}</div>}
    </section>
  )
}

/**
 * Turning the sheet's controls off drops the focus of the one in use. The form holds it while work
 * is under way, and the control gets it back if the sheet is still open after, such as on an error.
 */
function useBusyFocus(form: React.RefObject<HTMLFormElement | null>, busy: boolean) {
  const interrupted = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    const focused = document.activeElement
    if (busy) {
      if (!(focused instanceof HTMLElement) || !form.current?.contains(focused)) return
      interrupted.current = focused
      form.current.focus({ preventScroll: true })
    } else {
      // Not in a clean-up, which runs before the controls are back on. Something else may have
      // taken focus meanwhile, such as an error's field.
      if (focused === form.current) interrupted.current?.focus({ preventScroll: true })
      interrupted.current = null
    }
  }, [form, busy])
}

/** What has focus as the sheet opens. A menu's item goes with its menu, so that's the button the menu came from. */
function openerOf(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  let opener = document.activeElement
  for (let menu = opener?.closest('[role=menu]'); menu; menu = opener?.closest('[role=menu]')) {
    opener = document.getElementById(menu.getAttribute('aria-labelledby') ?? '')
  }
  return opener instanceof HTMLElement ? opener : null
}

/**
 * Sheets are drawn open and taken away to close, so Radix never runs its own return of focus and a
 * keyboard user lands on the page's top. This puts focus back on what opened the sheet, if it's still there.
 */
function useFocusReturn() {
  const [opener] = useState(openerOf)
  useEffect(
    () => () => {
      // After Radix's own clean-up, which leaves focus on the body.
      setTimeout(() => {
        const focused = document.activeElement
        if (opener?.isConnected && (!focused || focused === document.body)) opener.focus()
      }, 0)
    },
    [opener]
  )
}
