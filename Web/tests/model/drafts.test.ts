// @vitest-environment jsdom
/** Port of HermesKitTests/DraftsTests.swift: drafts kept in this browser, per gateway. */
import { beforeEach, describe, expect, it } from 'vitest'
import { Drafts, draftsKey, movedQuotes } from '@/model/drafts'

const quote = { author: 'Atlas', excerpt: 'Turbopuffer fits best', lines: ['Turbopuffer fits best'], note: '' }

beforeEach(() => {
  window.localStorage.clear()
})

describe('drafts', () => {
  it('keeps each chat’s own draft across visits', () => {
    const drafts = new Drafts('gw')
    drafts.setText('atlas', 'Compare it with pgvector')
    drafts.setText('forge', 'Ship it')
    drafts.save()
    const again = new Drafts('gw')
    expect(again.text('atlas')).toBe('Compare it with pgvector')
    expect(again.text('forge')).toBe('Ship it')
    expect(new Drafts('other').text('atlas')).toBe('')
  })

  it('keeps the replies waiting above the box with the draft', () => {
    const drafts = new Drafts('gw')
    drafts.setQuotes('atlas', [quote])
    drafts.save()
    expect(new Drafts('gw').quotes('atlas')).toEqual([quote])
  })

  it('keeps where quoted words sit among yours, across visits and as the text round them changes', () => {
    const drafts = new Drafts('gw')
    drafts.setText('atlas', 'Is  right?')
    drafts.setQuotes('atlas', [{ ...quote, at: 3 }, quote])
    drafts.setText('atlas', 'So: Is  right?')
    drafts.save()
    expect(new Drafts('gw').quotes('atlas')).toEqual([{ ...quote, at: 7 }, quote])
  })

  it.each([
    ['typing after it', 'ab cd', 'ab cd!', 2, 2],
    ['typing before it', 'ab cd', 'xab cd', 2, 3],
    ['deleting before it', 'ab cd', 'b cd', 2, 1],
    ['deleting round it', 'ab cd', 'ad', 2, 1],
    ['emptying the box', 'ab cd', '', 2, 0]
  ])('moves a quote with %s', (_, before, after, at, moved) => expect(movedQuotes([{ ...quote, at }], before, after)[0].at).toBe(moved))

  it('drops a draft once it’s sent or cleared, and spaces aren’t one', () => {
    const drafts = new Drafts('gw')
    drafts.setText('atlas', 'Hello')
    drafts.save()
    drafts.setText('atlas', '   ')
    drafts.save()
    expect(window.localStorage.getItem(`usualbot.${draftsKey('gw')}`)).toBeNull()
  })

  it('deletes them on signing out', () => {
    const drafts = new Drafts('gw')
    drafts.setText('atlas', 'Hello')
    drafts.save()
    drafts.clear()
    expect(drafts.text('atlas')).toBe('')
    expect(new Drafts('gw').text('atlas')).toBe('')
  })

  it('follows a renamed Bot and goes with a deleted one', () => {
    const drafts = new Drafts('gw')
    drafts.setText('scout', 'Look into it')
    drafts.move('scout', 'finder')
    expect(drafts.text('finder')).toBe('Look into it')
    expect(drafts.text('scout')).toBe('')
    drafts.forget('finder')
    expect(drafts.text('finder')).toBe('')
  })

  it('leaves the other chats’ message boxes alone as you type', () => {
    const drafts = new Drafts('gw')
    let redrawn = 0
    drafts.entry('forge').subscribe(() => redrawn++)
    drafts.setText('atlas', 'a')
    drafts.setText('atlas', 'ab')
    expect(redrawn).toBe(0)
  })

  it('keeps the demo’s only while the page is open', () => {
    const drafts = new Drafts(null)
    drafts.setText('atlas', 'Hello')
    drafts.save()
    expect(window.localStorage.length).toBe(0)
  })
})

describe('messages kept to send', () => {
  it('keeps what a chat holds to send beside the drafts, and forgets it on sign-out', () => {
    const drafts = new Drafts('gw')
    drafts.setOutbox('scout', [{ id: 'a', text: 'Hello', isHeld: false, outbox: 'waiting' }])
    // Written at once, not half a second later.
    expect(JSON.parse(window.localStorage.getItem(`usualbot.${draftsKey('gw')}`) ?? '{}').outbox).toEqual({ scout: [{ id: 'a', text: 'Hello', isHeld: false, outbox: 'waiting' }] })
    expect(new Drafts('gw').outbox('scout').map((item) => item.text)).toEqual(['Hello'])
    // A Bot renamed keeps it.
    drafts.move('scout', 'finder')
    drafts.save()
    expect(new Drafts('gw').outbox('finder').map((item) => item.text)).toEqual(['Hello'])
    drafts.clear()
    expect(new Drafts('gw').outbox('finder')).toEqual([])
  })
})

describe('two tabs on one gateway', () => {
  it('keeps changes to different session drafts and never restores a sent outbox from a stale tab', () => {
    const first = new Drafts('gw')
    first.setText('session:a', 'مراجعة')
    first.setOutbox('session:a', [{ id: 'one', text: 'review', isHeld: false, outbox: 'waiting' }])
    const second = new Drafts('gw')
    first.setText('session:a', 'مراجعة كاملة')
    first.setOutbox('session:a', [])
    second.setText('session:b', 'another task')
    second.save()
    const again = new Drafts('gw')
    expect(again.text('session:a')).toBe('مراجعة كاملة')
    expect(again.outbox('session:a')).toEqual([])
    expect(again.text('session:b')).toBe('another task')
    first.setText('session:a', '')
    first.save()
    expect(new Drafts('gw').pendingIds()).toEqual(['session:b'])
  })
})
