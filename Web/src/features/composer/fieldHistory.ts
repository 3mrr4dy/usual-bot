/**
 * The message box's own undo, for WebKit (Safari) once a quote has been in it. WebKit can run a
 * quote going in, its Backspace and the typing before them into one step, so a ⌘Z meant for the quote
 * emptied the box. Without quotes, and in other browsers, undo stays the browser's (`useInlineQuotes.ts`).
 */

/** Undo of a long draft goes back this far. */
const maxSteps = 200

/** How `after` came from `before`: at `start`, `removed` gave way to `added`. */
function difference(before: string, after: string): { start: number; removed: string; added: string } {
  const most = Math.min(before.length, after.length)
  let start = 0
  while (start < most && before[start] === after[start]) start += 1
  let end = 0
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end += 1
  return { start, removed: before.slice(start, before.length - end), added: after.slice(start, after.length - end) }
}

const isLetter = (text: string) => [...text].length === 1

export class FieldHistory {
  /** The field's values, oldest first. */
  private values: string[] = []
  private index = 0
  /** Where typing or deleting a letter at a time goes on from, as one step. */
  private run: { kind: 'typed' | 'deleted' | 'composed'; at: number; space: boolean } | null = null

  /** What the browser undid, or what came from elsewhere, isn't a step: it starts afresh from there. */
  reset(value: string) {
    this.values = [value]
    this.index = 0
    this.run = null
  }

  /** `composing`: an input method is still at its word, which is one step. */
  add(before: string, after: string, composing = false) {
    if (this.values[this.index] !== before) this.reset(before)
    if (before === after) return
    const { start, removed, added } = difference(before, after)
    const last = this.run
    const space = /\s/.test(added || removed)
    let goesOn = false
    this.run = null
    if (composing) {
      goesOn = last?.kind === 'composed'
      this.run = { kind: 'composed', at: start + added.length, space: false }
    } else if (removed === '' && isLetter(added)) {
      // A new word is a new step.
      goesOn = last?.kind === 'typed' && last.at === start && (space || !last.space)
      this.run = { kind: 'typed', at: start + added.length, space }
    } else if (added === '' && isLetter(removed)) {
      goesOn = last?.kind === 'deleted' && (last.at === start + removed.length || last.at === start)
      this.run = { kind: 'deleted', at: start, space }
    }
    this.values.length = this.index + 1
    if (goesOn && this.index > 0) this.values[this.index] = after
    else this.values.push(after)
    if (this.values.length > maxSteps) this.values.shift()
    this.index = this.values.length - 1
  }

  /** The value a step back (-1) or forward (1), with the cursor after what changed; `null` when there's none. */
  step(now: string, by: -1 | 1): { value: string; caret: number } | null {
    if (this.values[this.index] !== now) this.reset(now)
    const value = this.values[this.index + by]
    if (value === undefined) return null
    this.index += by
    this.run = null
    const { start, added } = difference(now, value)
    return { value, caret: start + added.length }
  }

  some(test: (value: string) => boolean): boolean {
    return this.values.some(test)
  }
}

/** Safari and every browser on an iPhone or iPad. */
export const isWebKit = () => typeof navigator !== 'undefined' && navigator.vendor.startsWith('Apple')

/** ⌘Z goes back, ⇧⌘Z forward. */
export function historyKey(event: { key: string; code: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean }): -1 | 1 | null {
  if ((event.key.toLowerCase() !== 'z' && event.code !== 'KeyZ') || !event.metaKey || event.ctrlKey || event.altKey) return null
  return event.shiftKey ? 1 : -1
}
