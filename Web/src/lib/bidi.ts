/** Direction of a single piece of prose, independent of the app's layout.
 * Ignore punctuation, marks, emoji and digits. A URL, command, mention or
 * inline snippet leading a sentence shouldn't choose its reading order.
 * Never insert invisible controls into the text the user sends or copies. */
const rtlLetter = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u
const letter = /\p{Letter}/u
const technical = /^(?:`[^`\n]+`|(?:https?:\/\/|www\.|[@#/$]|--?|[.~]\/|[a-z]:\\)\S+|[\w.+-]+@[\w.-]+|(?:[\w-]+\.)+[a-z]{2,}(?:[/:?#]\S*)?|[\w-]+\/[\w./-]+)$/i

export function textDirection(text: string): 'rtl' | 'ltr' | 'auto' {
  // Fast path for Latin-only messages, including long pastes. Digits are neutral.
  if (!rtlLetter.test(text)) return letter.test(text) ? 'ltr' : 'auto'

  // A product name at the beginning of an Arabic sentence is common. Count the
  // prose words in each sentence, then use words and first letter to break ties.
  let sentences = 0
  let sentence = 0
  let total = 0
  let first = 0
  let technicalOnly = false
  for (const token of text.matchAll(/`[^`\n]+`|\S+/gu)) {
    const word = token[0]
    const initial = letter.exec(word)?.[0]
    if (initial) {
      if (technical.test(word.replace(/[.,،!?؟:;)\]}]+$/u, ''))) technicalOnly = true
      else {
        const vote = rtlLetter.test(initial) ? 1 : -1
        first ||= vote
        sentence += vote
        total += vote
      }
    }
    if (/[.?!؟。！]$/u.test(word)) {
      sentences += Math.sign(sentence)
      sentence = 0
    }
  }
  const vote = (sentences + Math.sign(sentence)) || total || first
  if (vote) return vote > 0 ? 'rtl' : 'ltr'
  return technicalOnly ? 'ltr' : 'auto'
}
