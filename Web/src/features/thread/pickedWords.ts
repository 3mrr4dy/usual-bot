/**
 * The words picked in one message, for a quote. A selection often reaches past the message without
 * looking like it does: three clicks on a last paragraph end it at the start of the next row, and a
 * drag can take in the time beside the bubble. Only what's inside the message's own bubbles counts,
 * and a selection with words of two messages is nobody's quote.
 */

export interface PickedWords {
  /** The message's row, or `null` in one that doesn't say whose it is, such as a reply being written. */
  row: HTMLElement | null
  /** The bubble the words start in. */
  bubble: HTMLElement
  /** The selection cut to the message's bubbles, in order. They follow the page as it changes. */
  ranges: Range[]
}

/** Where messages have their words: their bubbles, or all of a message drawn without one, such as a command's output. */
function wordBoxes(root: ParentNode): HTMLElement[] {
  const boxes = [...root.querySelectorAll<HTMLElement>('[data-message-words]')]
  for (const content of root.querySelectorAll<HTMLElement>('.message-content')) if (!content.querySelector('[data-message-words]')) boxes.push(content)
  return boxes
}

/** The part of `range` inside `box`, or `null` when it has no words of it. */
function within(range: Range, box: HTMLElement): Range | null {
  if (!range.intersectsNode(box)) return null
  const cut = document.createRange()
  cut.selectNodeContents(box)
  if (range.compareBoundaryPoints(Range.START_TO_START, cut) > 0) cut.setStart(range.startContainer, range.startOffset)
  if (range.compareBoundaryPoints(Range.END_TO_END, cut) < 0) cut.setEnd(range.endContainer, range.endOffset)
  return cut.toString().trim() === '' ? null : cut
}

const selectedRanges = (selection: Selection) => Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index))

/** What's picked inside `root`, or `null` when it's nothing, or words of more than one message. */
export function pickedIn(root: ParentNode): PickedWords | null {
  const selection = typeof window === 'undefined' ? null : window.getSelection()
  if (!selection || selection.isCollapsed) return null
  const selected = selectedRanges(selection)
  let owner: HTMLElement | null = null
  let bubble: HTMLElement | null = null
  const ranges: Range[] = []
  for (const box of wordBoxes(root)) {
    // Firefox splits a selection around words that can't be picked.
    const cuts = selected.flatMap((range) => within(range, box) ?? [])
    if (cuts.length === 0) continue
    const from = box.closest<HTMLElement>('[data-quote-author]') ?? box
    if (owner && owner !== from) return null
    owner = from
    bubble ??= box
    ranges.push(...cuts)
  }
  return owner && bubble ? { row: owner.hasAttribute('data-quote-author') ? owner : null, bubble, ranges } : null
}

const isSameRange = (lhs: Range, rhs: Range) => lhs.compareBoundaryPoints(Range.START_TO_START, rhs) === 0 && lhs.compareBoundaryPoints(Range.END_TO_END, rhs) === 0

/**
 * The picked words as Copy would give them: a range alone runs its paragraphs together, so each is
 * read as the page's selection, which is then put back.
 */
export function wordsOf(picked: PickedWords): string {
  const selection = window.getSelection()
  if (!selection) return ''
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
  const before = selectedRanges(selection)
  if (before.length === 1 && picked.ranges.length === 1 && isSameRange(before[0], picked.ranges[0])) return selection.toString()
  const saved = before.map((range) => range.cloneRange())
  const words = picked.ranges.map((range) => {
    selection.removeAllRanges()
    selection.addRange(range.cloneRange())
    return selection.toString()
  })
  selection.removeAllRanges()
  // Its ends rather than its range, so Shift-arrow goes on from the same one.
  if (saved.length === 1 && anchorNode && focusNode) selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
  else for (const range of saved) selection.addRange(range)
  return words.filter((part) => part.trim() !== '').join('\n\n')
}
