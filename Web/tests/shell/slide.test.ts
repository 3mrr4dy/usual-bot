import { describe, expect, it } from 'vitest'
import { columnLead } from '@/features/shell/columnGlide'
import { swipeGoesBack } from '@/features/shell/slide'

describe('columnLead', () => {
  it('centres the column in a wide chat, and keeps its margin in a narrow one', () => {
    expect(columnLead(280, 1160)).toBe(476)
    expect(columnLead(280, 770)).toBe(300)
  })
})

describe('swipeGoesBack', () => {
  it('goes back past halfway, or on a flick', () => {
    expect(swipeGoesBack(0.6, 0)).toBe(true)
    expect(swipeGoesBack(0.1, 0.8)).toBe(true)
  })
  it('stays before halfway, or flicked the other way', () => {
    expect(swipeGoesBack(0.4, 0)).toBe(false)
    expect(swipeGoesBack(0.9, -0.8)).toBe(false)
  })
})
