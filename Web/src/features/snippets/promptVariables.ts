/**
 * Blanks in a saved prompt, such as {{domain}} or {{اسم العميل}}, filled in as it's inserted. A name
 * is only words, so most template code ({{ user.name }}, {{#if}}, ${{ secrets.KEY }}) isn't one. Code
 * that does look like one is what "Insert as Written" is for.
 */

/** A letter, then letters, digits, _ and -, with single spaces between words; at most 40 characters. */
const variable = /(?<![{$\\])\{\{(?=[^{}]{1,40}\}\}(?!\}))(\p{L}[\p{L}\p{M}\p{N}_-]*(?: [\p{L}\p{M}\p{N}_-]+)*)\}\}/gu

export type PromptPart = { text: string; name?: undefined } | { text: string; name: string }

/** The prompt cut at its blanks. Joining each part's `text` gives it back exactly. */
export function promptParts(prompt: string): PromptPart[] {
  const parts: PromptPart[] = []
  let end = 0
  for (const match of prompt.matchAll(variable)) {
    if (match.index > end) parts.push({ text: prompt.slice(end, match.index) })
    // One name can be typed as different code points, as آ can.
    parts.push({ text: match[0], name: match[1].normalize('NFC') })
    end = match.index + match[0].length
  }
  if (end < prompt.length) parts.push({ text: prompt.slice(end) })
  return parts
}

/** Each blank's name once, in the order they first appear. */
export function promptVariables(prompt: string): string[] {
  return [...new Set(promptParts(prompt).flatMap((part) => part.name ?? []))]
}

/** The prompt with its blanks filled. A value goes in as typed, and is never searched for blanks itself. */
export function fillPrompt(prompt: string, values: ReadonlyMap<string, string>): string {
  return promptParts(prompt)
    .map((part) => (part.name === undefined ? part.text : values.get(part.name) || part.text))
    .join('')
}
