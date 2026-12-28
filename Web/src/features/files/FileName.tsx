/**
 * A file's name on one line, cut in the middle when it doesn't fit: the end of a name tells two
 * files apart (`report-final-v2.pdf`), so its last letters and extension always stay.
 */
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'

const joined = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Adlam}\p{M}\u200d]/u
const tailLetters = 6

/** The part that may be cut, and the end that stays. Letters that join, such as Arabic's, are never parted. */
export function nameParts(name: string): { start: string; end: string } {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 && name.length - dot <= 9 ? name.slice(0, dot) : name
  const extension = name.slice(stem.length)
  const letters = [...stem]
  if (letters.length <= tailLetters * 2) return { start: stem, end: extension }
  const tail = letters.slice(-tailLetters)
  const parts = joined.test(tail[0]) || joined.test(letters[letters.length - tailLetters - 1])
  return parts ? { start: stem, end: extension } : { start: letters.slice(0, -tailLetters).join(''), end: tail.join('') + extension }
}

export function FileName({ name, className }: { name: string; className?: string }) {
  const { start, end } = nameParts(name)
  const side = textDirection(name.replace(/\.[^.]*$/, ''))
  return (
    // `whitespace-pre`: a space where the two parts meet still shows. An Arabic name reads from the
    // right but stays beside its icon, on the left.
    <span dir={side === 'rtl' ? 'rtl' : 'ltr'} title={name} className={cn('flex max-w-full min-w-0 whitespace-pre', side === 'rtl' && 'justify-end', className)}>
      <span className="min-w-0 truncate">{start}</span>
      {end && <bdi dir="ltr" className="shrink-0">{end}</bdi>}
    </span>
  )
}
