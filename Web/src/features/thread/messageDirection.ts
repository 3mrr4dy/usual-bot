/**
 * Which way each part of a message reads. Every paragraph, heading, quote, list and table takes the
 * direction of its own words, so Arabic or Hebrew and English sit in one message. A list's items
 * and a table's cells keep their list's or table's side, so markers and columns line up; one in the
 * other direction is set apart inside its line (`<bdi>`), which keeps its punctuation in place.
 * Leave the words themselves alone, so a selection copies exactly as written.
 */
import { textDirection } from '@/lib/bidi'

type Direction = 'rtl' | 'ltr'

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

/** Code and maths always read left to right, and don't say which way the words round them go. */
const codeTags = new Set(['code', 'pre', 'kbd', 'samp', 'svg', 'math', 'script', 'style'])
const paragraphs = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dt', 'dd', 'summary'])
const blocks = new Set([...paragraphs, 'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'hr', 'div', 'details', 'dl', 'section', 'img'])

function words(node: HastNode): string {
  if (node.type === 'text') return node.value ?? ''
  if (node.tagName === 'br') return '\n'
  if (node.tagName && codeTags.has(node.tagName)) return ' '
  return (node.children ?? []).map(words).join(node.tagName && blocks.has(node.tagName) ? ' ' : '')
}

/** `null` for words with no direction of their own (a number, a line of code): they follow what they're in. */
function directionOf(text: string): Direction | null {
  const direction = textDirection(text)
  return direction === 'auto' ? null : direction
}

/** The direction most of `parts` read in, right to left when they're even. */
function shared(parts: readonly HastNode[]): Direction | null {
  const found = parts.map((part) => directionOf(words(part))).filter((direction) => direction !== null)
  if (found.length === 0) return null
  return found.filter((direction) => direction === 'rtl').length * 2 >= found.length ? 'rtl' : 'ltr'
}

function descendants(node: HastNode, ...tags: string[]): HastNode[] {
  return (node.children ?? []).flatMap((child) => (child.tagName && tags.includes(child.tagName) ? [child] : descendants(child, ...tags)))
}

function setDirection(node: HastNode, direction: Direction | null) {
  if (direction) node.properties = { ...node.properties, dir: direction }
}

// A soft break in a chat is visible. Keep inline formatting together on each side of it.
function directLines(node: HastNode, side: Direction | null) {
  const lines: HastNode[][] = [[]]
  let hardBreak = false
  for (const child of node.children ?? []) {
    if (child.type !== 'text' || !child.value?.includes('\n')) {
      lines[lines.length - 1].push(child)
      continue
    }
    // CommonMark emits both a br and a literal newline. Our pre-wrap displays the latter.
    const current = lines[lines.length - 1]
    if (child.value.startsWith('\n') && current.at(-1)?.tagName === 'br') {
      current.pop()
      hardBreak = true
    }
    for (const part of child.value.split(/(?<=\n)/)) {
      lines[lines.length - 1].push({ type: 'text', value: part })
      if (part.endsWith('\n')) lines.push([])
    }
  }
  if (lines.length < 2) return
  let previous = side
  const runs = lines.map((children): HastNode => {
    previous = directionOf(children.map(words).join('')) ?? previous
    return { type: 'element', tagName: 'span', properties: { className: ['message-line'], dir: previous ?? 'auto' }, children }
  })
  if (runs.some((run) => run.properties?.dir !== side)) node.children = runs
  else if (hardBreak) node.children = lines.flat()
}

/** Sets apart each run of `node`'s own words that read against `side`. */
function setApart(node: HastNode, side: Direction | null) {
  const children: HastNode[] = []
  let run: HastNode[] = []
  const endRun = () => {
    const direction = directionOf(run.map(words).join(''))
    if (direction && direction !== (side ?? 'ltr')) children.push({ type: 'element', tagName: 'bdi', properties: { dir: direction }, children: run })
    else children.push(...run)
    run = []
  }
  for (const child of node.children ?? []) {
    // A task's checkbox stays by its marker's side.
    if (child.tagName === 'input' || (child.tagName && blocks.has(child.tagName))) {
      endRun()
      children.push(child)
    } else run.push(child)
  }
  endRun()
  node.children = children
}

/** `list`: the node is inside a list or table going `side`, which its words keep to. */
function direct(node: HastNode, side: Direction | null, list: boolean) {
  const tag = node.tagName ?? ''
  if (codeTags.has(tag)) return
  if (tag === 'a') {
    setDirection(node, directionOf(words(node)))
    return
  }
  let inner = side
  let inList = list
  if (tag === 'ul' || tag === 'ol') {
    // A list inside another keeps its side, so their markers step in from the same edge.
    if (!list) {
      inner = shared((node.children ?? []).filter((child) => child.tagName === 'li')) ?? side
      setDirection(node, inner)
    }
    inList = true
  } else if (tag === 'table') {
    inner = shared(descendants(node, 'th')) ?? shared(descendants(node, 'td')) ?? side
    setDirection(node, inner)
    inList = true
  } else if (tag === 'blockquote') {
    inner = directionOf(words(node)) ?? side
    setDirection(node, inner)
    inList = false
  } else if (paragraphs.has(tag) && !list) {
    inner = directionOf(words(node)) ?? side
    setDirection(node, inner)
  }
  let previous = inner
  for (const child of node.children ?? []) {
    direct(child, previous, inList)
    const dir = child.properties?.dir
    if (node.type === 'root' && (dir === 'ltr' || dir === 'rtl')) previous = dir
  }
  if (tag === 'p' && !list) directLines(node, inner)
  if (list && (paragraphs.has(tag) || tag === 'li' || tag === 'td' || tag === 'th')) setApart(node, side)
}

/** The rehype step, after the reply's HTML is made safe. */
export function rehypeDirection() {
  return (tree: HastNode) => direct(tree, null, false)
}
