/**
 * How quotes in the message box look: a soft round pill in line with your words, with a small speech
 * bubble and a few of theirs; pressed, a card with all you picked and Remove. The words are the
 * field's (`inlineQuotes.ts`): this lies under it with the same text unseen, so what it draws falls
 * exactly where the words do.
 */
import { MessageCircleMore } from 'lucide-react'
import { type CSSProperties, Fragment, type RefObject, useRef } from 'react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { shownDirection } from '@/features/composer/composerBidi'
import { type FieldPiece, tokenSlot } from '@/features/composer/inlineQuotes'
import type { DraftQuote } from '@/model/drafts'

/** `className`, `style` and `dir` are the field's, so lines break in the same places. `open`: the quote whose card shows. */
export function QuoteMirror({ mirror, pieces, open, className, style, dir }: { mirror: RefObject<HTMLDivElement | null>; pieces: readonly FieldPiece[]; open: DraftQuote | null; className: string; style: CSSProperties; dir: string }) {
  return (
    <div ref={mirror} aria-hidden="true" className="quote-mirror" style={{ gridArea: 'text' }}>
      <div dir={dir} className={className} style={style}>
        {pieces.map((piece, index) => {
          if (!piece.quote) return <Fragment key={index}>{piece.text}</Fragment>
          const slot = piece.text.indexOf(tokenSlot)
          return (
            <span key={index} className="inline-quote" data-open={piece.quote === open ? '' : undefined}>
              {piece.text.slice(0, slot)}
              <span className="inline-quote-mark">
                {tokenSlot}
                <MessageCircleMore strokeWidth={1.75} />
              </span>
              {piece.text.slice(slot + tokenSlot.length)}
            </span>
          )
        })}
      </div>
    </div>
  )
}

/** The whole of a quote, over its words. */
export function QuoteInspector({ quote, index, mirror, onRemove, onClose }: { quote: DraftQuote | null; index: number | null; mirror: RefObject<HTMLDivElement | null>; onRemove: (index: number) => void; onClose: () => void }) {
  const place = useRef(0)
  if (index !== null) place.current = index
  const anchor = useRef({ getBoundingClientRect: () => mirror.current?.querySelectorAll('.inline-quote')[place.current]?.getBoundingClientRect() ?? new DOMRect() })
  if (!quote || index === null) return null
  const words = quote.lines.join('\n')
  return (
    <Popover open onOpenChange={(open) => !open && onClose()}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        side="top"
        align="start"
        sideOffset={8}
        aria-label={`Quote from ${quote.author === 'You' ? 'your message' : quote.author}`}
        className="flex max-h-[min(320px,var(--radix-popover-content-available-height))] w-[320px] flex-col overflow-hidden p-0"
        // The card itself, so a screen reader names it and no ring shows inside it.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          ;(event.currentTarget as HTMLElement).focus()
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <p dir={shownDirection(words)} tabIndex={0} className="thin-scroll min-h-0 flex-1 overflow-y-auto px-3.5 pt-3 pb-2 text-start text-[13.5px] leading-5 whitespace-pre-wrap [overflow-wrap:anywhere] text-ink outline-none select-text focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset">
          {words}
        </p>
        <div className="flex items-center justify-between gap-3 px-3.5 pt-1 pb-2 text-[12px] text-secondary-ink">
          <bdi className="truncate">{quote.author}</bdi>
          <button
            type="button"
            onClick={() => onRemove(index)}
            className="-mr-2 flex h-7 shrink-0 cursor-pointer items-center rounded-full px-2 font-medium text-ink outline-none hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:h-11 pointer-coarse:px-3"
          >
            Remove
          </button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
