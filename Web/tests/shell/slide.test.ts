import { describe, expect, it } from 'vitest'
import { columnShift, swipeGoesBack } from '@/features/shell/slide'

describe('columnShift', () => {
  it('moves a centred column by half of what the panel takes', () => {
    expect(columnShift(1800, 400)).toBe(200)
    expect(columnShift(1200, 390)).toBe(195)
  })
  it('stops at the column’s margin', () => {
    expect(columnShift(1000, 390)).toBe(96)
  })
  it('leaves a chat with no spare room where it is', () => {
    expect(columnShift(800, 390)).toBe(0)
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
