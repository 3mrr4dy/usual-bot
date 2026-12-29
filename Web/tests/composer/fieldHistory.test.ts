import { describe, expect, it } from 'vitest'
import { FieldHistory } from '@/features/composer/fieldHistory'

/** What undo shows, step by step, after the field went through `values`. */
function undone(values: string[], composing = false): string[] {
  const history = new FieldHistory()
  for (let index = 1; index < values.length; index += 1) history.add(values[index - 1], values[index], composing)
  const seen: string[] = []
  for (let now = values.at(-1)!, step = history.step(now, -1); step; step = history.step(now, -1)) {
    now = step.value
    seen.push(now)
  }
  return seen
}

describe('undo steps', () => {
  it('are a word typed, and letters deleted in a row', () => {
    expect(undone(['', 'a', 'ab', 'ab ', 'ab c', 'ab cd', 'ab c', 'ab '])).toEqual(['ab cd', 'ab ', ''])
  })

  it('are one for a paste, for typing elsewhere, and for an input method’s word', () => {
    expect(undone(['', 'pasted', 'pasted!', 'xpasted!'])).toEqual(['pasted!', 'pasted', ''])
    expect(undone(['', 'n', 'に', 'にh', 'にほ'], true)).toEqual([''])
  })

  it('go forward again until something else is written, with the cursor after what changed', () => {
    const history = new FieldHistory()
    history.add('', 'one three')
    history.add('one three', 'one two three')
    expect(history.step('one two three', 1)).toBeNull()
    expect(history.step('one two three', -1)).toMatchObject({ value: 'one three' })
    expect(history.step('one three', 1)).toEqual({ value: 'one two three', caret: 9 })
    history.step('one two three', -1)
    history.add('one three', 'one three!')
    expect(history.step('one three!', 1)).toBeNull()
  })

  it('never bring back a draft that was sent or changed from elsewhere', () => {
    const history = new FieldHistory()
    history.add('', 'sent')
    expect(history.step('', -1)).toBeNull()
    history.add('synced', 'synced!')
    expect(history.step('synced!', -1)?.value).toBe('synced')
    expect(history.step('synced', -1)).toBeNull()
  })
})
