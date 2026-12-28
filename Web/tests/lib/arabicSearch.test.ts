/** The folding shared by the Sessions, saved prompts, earlier-chat and Go To searches. */
import { describe, expect, it } from 'vitest'
import { sessionMatches, sessionRow } from '@/features/sessions/sessionList'
import { matchingSnippets } from '@/features/snippets/snippetLibrary'
import { earlierMatches } from '@/features/thread/earlierTranscript'
import { chatOutline, filterOutline } from '@/features/thread/outline'
import { foldForSearch, searchRanges, searchWords } from '@/lib/arabicSearch'
import { ThreadState } from '@/model/chat/threadState'
import { fold } from '@/model/search/messageSearch'

describe('Arabic spellings', () => {
  it.each([
    ['ى and ي', 'مستشفى', 'مستشفي'],
    ['ة and ه', 'مكتبة', 'مكتبه'],
    ['hamza seats', 'أإآٱ مسؤول', 'اااا مسوول'],
    ['a hamza on its own', 'شيء', 'شئ'],
    ['vowel marks and tatweel', 'كِتَـــابٌ', 'كتاب'],
    ['digits', '٢٠٢٦ ۲۰۲۶', '2026 2026'],
    ['Persian letters', 'کتابی', 'كتابي']
  ])('reads %s alike', (_, one, other) => expect(foldForSearch(one)).toBe(foldForSearch(other)))

  it('leaves English as the plain fold has it', () => {
    const text = 'Café №5 ＷＩＤＥ don’t'
    expect(foldForSearch(text)).toBe(fold(text))
  })

  it('finds a word where it’s written, with its marks', () => {
    const text = 'في المَكتبةُ الآن'
    expect(searchRanges(searchWords('المكتبه الان'), text).map(({ start, end }) => text.slice(start, end))).toEqual(['المَكتبةُ', 'الآن'])
  })

  it('is the same in all four lists', () => {
    const text = 'خطة المستشفى ٢٠٢٦'
    const query = 'خطه المستشفي 2026'
    const items = ThreadState.fromHistory([{ role: 'user', text, reactions: [] }], false).items
    const row = sessionRow({ id: 'a', title: text, endedAt: 1, startedAt: null, preview: null, current: false, source: 'local' }, {})
    expect(sessionMatches(row, query)).toBe(true)
    expect(matchingSnippets([{ id: 'a', title: '', text, usedAt: 1 }], query)).toHaveLength(1)
    expect(earlierMatches(query, items)).toHaveLength(1)
    expect(filterOutline(chatOutline(items), query)).toHaveLength(1)
  })
})
