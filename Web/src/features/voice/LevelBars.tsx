import { cn } from '@/lib/utils'

/** Levels at or below this are room noise: a dot. */
const quiet = 0.12
/** Levels from this up fill the height. */
const loud = 0.55

/**
 * A bar's share of the height for a microphone level. Speech mostly sits low on that scale, so the
 * range between `quiet` and `loud` is stretched over the whole height, and the square root lifts
 * soft speech clear of the dots.
 */
export function barHeight(level: number): number {
  return Math.sqrt((Math.min(Math.max(level, quiet), loud) - quiet) / (loud - quiet))
}

/** More than the widest message box shows; the oldest run off its start. */
const count = 130

/** How loud you are, newest on the right, quiet as a row of dots, across the width there is. */
export function LevelBars({ levels, height, className }: { levels: readonly number[]; height: number; className?: string }) {
  const shown = levels.slice(-count)
  const bars = [...new Array<number>(count - shown.length).fill(0), ...shown]
  return (
    <span className={cn('composer-bars flex min-w-0 flex-1 items-center justify-end gap-[2.5px] overflow-hidden', className)} style={{ height }} aria-hidden="true">
      {bars.map((level, index) => (
        <span key={index} className="w-[3px] shrink-0 rounded-full bg-ink" style={{ height: Math.max(3, height * barHeight(level)) }} />
      ))}
    </span>
  )
}
