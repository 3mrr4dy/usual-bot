// @vitest-environment jsdom
/** A reply as it's written (src/features/thread/StreamingReply.tsx, replyStream.ts). */
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { revealed, streamingMarkdown, useSealedInPlace } from '@/features/thread/replyStream'
import { StreamingMarkdown, StreamingReply } from '@/features/thread/StreamingReply'
import { StreamSignal } from '@/model/chat/threadContext'
import { ThreadState } from '@/model/chat/threadState'
import type { TranscriptItem } from '@/model/chat/transcriptItem'

// jsdom has none, and the theme asks as it loads.
vi.hoisted(() => {
  window.matchMedia = (() => ({ matches: false, addEventListener: () => undefined, removeEventListener: () => undefined })) as never
})

describe('what of an unfinished reply shows', () => {
  it.each([
    ['Here it is.\nMED', 'Here it is.'],
    ['Here it is.\nMEDIA:/tmp/secret-pl', 'Here it is.'],
    ['Here it is.\nMEDIA:/tmp/plan.pdf\nDone', 'Here it is.\n\nDone'],
    ['Look:\n::preview{file="/tmp/a.ht', 'Look:'],
    ['Look:\n/home/hermes/pic', 'Look:'],
    ['Hello <!-- not for', 'Hello '],
    ['Total\n-', 'Total'],
    ['Prices\n\n| Name | Cost |', 'Prices\n'],
    ['Media: the plan', 'Media: the plan']
  ])('%j', (draft, shown) => {
    expect(streamingMarkdown(draft).trimEnd()).toBe(shown.trimEnd())
  })

  it('keeps a directive that is an example in code', () => {
    expect(streamingMarkdown('```\nMEDIA:/tmp/a.png')).toContain('MEDIA:/tmp/a.png')
  })

  it('has nothing to click or fetch', () => {
    const html = renderToStaticMarkup(<StreamingMarkdown text={'[site](https://a.example) ![pic](https://a.example/p.png) https://b.example\n\n```mermaid\ngraph TD\n```\n\n| a |\n|---|\n| 1 |\n\n[half](https://c.exam'} />)
    expect(html).not.toMatch(/<(?:a|img|iframe|button|video|audio)\b/)
    expect(html).toContain('site')
    expect(html).toContain('half')
  })

  it('gives Arabic and English paragraphs their own side, and closes emphasis early', () => {
    const html = renderToStaticMarkup(<StreamingMarkdown text={'أهلا بيك\n\nHello there\n\nده **مهم'} />)
    expect(html).toMatch(/<p[^>]*dir="rtl"[^>]*>أهلا/)
    expect(html).toMatch(/<p[^>]*dir="ltr"[^>]*>Hello/)
    expect(html).not.toContain('**')
  })
})

describe('revealed', () => {
  it('goes forward by whole words, and ends on exactly the reply', () => {
    const target = 'مرحبا بيك في التطبيق الجديد 👨‍👩‍👧 and welcome'
    let shown = ''
    for (let turn = 0; shown !== target && turn < 100; turn++) {
      const next = revealed(shown, target, 32)
      expect(next.length).toBeGreaterThan(shown.length)
      expect(next === target || /\s/.test(target[next.length])).toBe(true)
      shown = next
    }
    expect(shown).toBe(target)
  })

  it('takes a different reply as it is', () => {
    expect(revealed('Old words', 'New', 32)).toBe('New')
  })
})

describe('on the page', () => {
  let root: Root
  let page: HTMLElement
  let frames: FrameRequestCallback[] = []
  let now = 0
  const frame = () =>
    act(() => {
      now += 40
      frames.splice(0).forEach((run) => run(now))
    })

  beforeEach(() => {
    now = 0
    frames = []
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run))
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = []
    })
    page = document.createElement('div')
    root = createRoot(page)
  })
  afterEach(() => {
    act(() => root.unmount())
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('shows what was written on opening, then each new word in the same bubble', () => {
    const thread = { state: new ThreadState(), streaming: new StreamSignal() }
    const say = (text: string) => thread.state.apply({ type: 'message.delta', session_id: 's', payload: { text } } as never)
    thread.state.beginTurn()
    say('First words')
    const drawn = vi.fn()
    act(() => root.render(<StreamingReply thread={thread} agentName="Scout" joinsAbove={false} streams working={{ text: 'Thinking…' }} steps={null} still={false} onDrawn={drawn} />))
    expect(page.textContent).toBe('First words')
    const bubble = page.querySelector('.bubble-incoming')

    act(() => {
      say(' and then quite a few more words arrive together')
      thread.streaming.ping()
    })
    frame()
    expect(page.textContent).toMatch(/^First words and/)
    expect(page.textContent).not.toMatch(/together$/)
    for (let turn = 0; turn < 60; turn++) frame()
    expect(page.textContent).toBe('First words and then quite a few more words arrive together')
    expect(page.querySelector('.bubble-incoming')).toBe(bubble)
    expect(drawn).toHaveBeenCalledTimes(1)
  })

  it('keeps one line from sending to the last tool, then the reply takes its place', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const thread = { state: new ThreadState(), streaming: new StreamSignal() }
    const draw = (props: Partial<Parameters<typeof StreamingReply>[0]>) =>
      act(() =>
        root.render(<StreamingReply thread={thread} agentName="Scout" joinsAbove={false} streams={false} working={{ text: 'Thinking…' }} steps={null} still={false} onDrawn={() => undefined} {...props} />)
      )
    const wait = (time: number) => act(() => vi.advanceTimersByTime(time))
    const said = () => page.querySelector('[role=status]')?.textContent
    const steps = [{ id: 'a', name: 'terminal', context: 'npm test', state: 'running' as const }]

    draw({})
    const line = page.querySelector('.working-row')
    draw({ working: { text: 'Running a command', target: 'npm test' }, steps })
    wait(500)
    expect(said()).toBe('Running a commandnpm test')
    // A gap between two tools doesn't flash another word.
    draw({ steps })
    wait(300)
    draw({ working: { text: 'Reading', target: 'notes.md' }, steps })
    wait(500)
    expect(said()).toBe('Readingnotes.md')
    expect(page.querySelector('.working-row')).toBe(line)

    thread.state.beginTurn()
    thread.state.apply({ type: 'message.delta', session_id: 's', payload: { text: 'All good.' } } as never)
    draw({ streams: true, steps })
    for (let turn = 0; turn < 20; turn++) frame()
    expect(page.querySelector('.bubble-incoming')?.textContent).toBe('All good.')
    expect(page.querySelector('[role=status]')).toBeNull()
    vi.useRealTimers()
  })

  it('leaves only the message that replaces a drawn reply still', () => {
    const cancel = vi.fn()
    const item = (id: number): TranscriptItem => ({ id, content: { kind: 'assistant', text: `m${id}` }, rowId: null, reactions: [], date: null })
    const first = [item(1)]
    const second = [...first, item(2)]
    const third = [...second, item(3)]
    function Harness({ items, streams, draws = false }: { items: TranscriptItem[]; streams: boolean; draws?: boolean }) {
      const content = useRef<HTMLDivElement>(null)
      const drawn = useRef(draws)
      useSealedInPlace({ content, drawn, load: 1, items, streams })
      const animated = (id: number) => (row: HTMLDivElement | null) => {
        if (row) row.getAnimations = () => [{ cancel: () => cancel(id) } as unknown as Animation]
      }
      return <div ref={content}>{items.map(({ id }) => <div key={id} data-row-id={id} ref={animated(id)} />)}</div>
    }
    act(() => root.render(<Harness items={first} streams draws />))
    act(() => root.render(<Harness items={second} streams={false} />))
    act(() => root.render(<Harness items={third} streams={false} />))
    expect(cancel.mock.calls).toEqual([[2]])
  })
})
