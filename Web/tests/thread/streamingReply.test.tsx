// @vitest-environment jsdom
/** A reply as it's written (src/features/thread/StreamingReply.tsx, replyStream.ts). */
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chatPreferences } from '@/features/settings/chatPreferences'
import { useFreshInk } from '@/features/thread/freshInk'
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
    ['Hello <!-', 'Hello'],
    ['ده **', 'ده'],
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

  it('starts a Latin name on the right in answer to Arabic, and only while it is being written', () => {
    expect(renderToStaticMarkup(<StreamingMarkdown text="Hermes Agent" asked="rtl" />)).toContain('data-leans')
    expect(renderToStaticMarkup(<StreamingMarkdown text="Hermes Agent" asked="ltr" />)).not.toContain('data-leans')
    expect(renderToStaticMarkup(<StreamingMarkdown text={'Hermes Agent\n\nده مساعد شاطر'} asked="rtl" />)).not.toContain('data-leans')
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

  it('waits for the rest of a last word until it settles', () => {
    expect(revealed('أهلا', 'أهلا مرح', 32, false).trimEnd()).toBe('أهلا')
    expect(revealed('أهلا', 'أهلا مرحبا ', 32, false)).toBe('أهلا مرحبا ')
    expect(revealed('أهلا', 'أهلا مرحبا', 32)).toBe('أهلا مرحبا')
  })

  it('keeps what a changed reply shares', () => {
    expect(revealed('One two three', 'One two four five', 1)).toBe('One two four')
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

  it('spreads a burst over several updates, with nothing left of the waiting line over the first words', () => {
    const thread = { state: new ThreadState(), streaming: new StreamSignal() }
    const draw = (streams: boolean) =>
      act(() => root.render(<StreamingReply thread={thread} agentName="Scout" joinsAbove={false} streams={streams} working={{ text: 'Thinking…' }} steps={null} still={false} onDrawn={() => undefined} />))
    draw(false)
    expect(page.querySelector('.working-row')).not.toBeNull()
    const reply = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ')
    thread.state.beginTurn()
    thread.state.apply({ type: 'message.delta', session_id: 's', payload: { text: reply } } as never)
    draw(true)

    const lengths = [0]
    for (let turn = 0; turn < 30; turn++) {
      frame()
      const shown = page.querySelector('.bubble-incoming')?.textContent ?? ''
      if (shown) expect(page.querySelector('.working-row')).toBeNull()
      lengths.push(shown.length)
    }
    expect(lengths[1]).toBeGreaterThan(0)
    expect(lengths[lengths.length - 1]).toBe(reply.length)
    const steps = lengths.slice(1).map((length, index) => length - lengths[index])
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...steps)).toBeLessThan(reply.length / 3)
  })

  it('has a whole burst on screen when due, however slowly the page draws', () => {
    const thread = { state: new ThreadState(), streaming: new StreamSignal() }
    const draw = (streams: boolean) =>
      act(() => root.render(<StreamingReply thread={thread} agentName="Scout" joinsAbove={false} streams={streams} working={null} steps={null} still={false} onDrawn={() => undefined} />))
    draw(false)
    const reply = Array.from({ length: 200 }, (_, index) => `word${index}`).join(' ')
    thread.state.beginTurn()
    thread.state.apply({ type: 'message.delta', session_id: 's', payload: { text: reply } } as never)
    draw(true)
    // The opening burst is due 216 ms after it comes: 180, and a fifth more for the next one to join it.
    const drawAt = (time: number) => {
      now = time - 40
      frame()
      return page.querySelector('.bubble-incoming')?.textContent ?? ''
    }
    const early = drawAt(120)
    expect(early.length).toBeGreaterThan(reply.length / 2)
    expect(early.length).toBeLessThan(reply.length)
    expect(drawAt(240)).toBe(reply)
  })

  it('keeps up with a long, fast Arabic reply in whole words, never going back', () => {
    const thread = { state: new ThreadState(), streaming: new StreamSignal() }
    const draw = (streams: boolean) =>
      act(() => root.render(<StreamingReply thread={thread} agentName="Scout" joinsAbove={false} streams={streams} working={null} steps={null} still={false} session onDrawn={() => undefined} />))
    draw(false)
    const words = ['المستخدمين', 'في', 'التطبيق', 'الجديد', 'بيكتبوا', 'رسائل', 'طويلة', 'ومُشَكَّلة']
    const reply = Array.from({ length: 450 }, (_, index) => words[index % words.length]).join(' ')
    // Cut anywhere, as tokens are: 1500 characters a second.
    const size = 60
    thread.state.beginTurn()
    let before = ''
    for (let sent = size; before !== reply && sent < reply.length + size * 15; sent += size) {
      const chunk = reply.slice(sent - size, sent)
      if (chunk) act(() => {
        thread.state.apply({ type: 'message.delta', session_id: 's', payload: { text: chunk } } as never)
        thread.streaming.ping()
      })
      if (sent === size) draw(true)
      frame()
      const shown = (page.querySelector('.bubble-incoming')?.textContent ?? '').trimEnd()
      expect(reply.startsWith(shown)).toBe(true)
      expect(shown.length).toBeGreaterThanOrEqual(before.length)
      expect(shown === reply || shown === '' || reply[shown.length] === ' ').toBe(true)
      // Never further behind than what came in the last 320 ms.
      expect(shown.length).toBeGreaterThanOrEqual(Math.min(sent, reply.length) - size * 8)
      before = shown
    }
    expect(before).toBe(reply)
  })

  it('lightens each session’s newest words alone, and leaves another’s when one goes', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const highlights = new Map<string, Set<Range>>()
    vi.stubGlobal('CSS', { highlights })
    vi.stubGlobal('Highlight', class extends Set<Range> {})
    function Ink({ text, on }: { text: string; on: boolean }) {
      const ref = useRef<HTMLParagraphElement>(null)
      useFreshInk(ref, text, on)
      return <p ref={ref}>{text}</p>
    }
    const draw = (texts: Record<string, string>) =>
      act(() => root.render(<>{Object.entries(texts).map(([id, text]) => <Ink key={id} text={text} on={id !== 'bot'} />)}</>))
    const light = () => [...highlights.values()].flatMap((ranges) => [...ranges].map(String)).sort()

    draw({ a: 'أهلا', b: 'One', bot: 'Hi' })
    expect(light()).toEqual([])
    draw({ a: 'أهلا بيك', b: 'One two', bot: 'Hi there' })
    expect(light()).toEqual([' two', ' بيك'])
    draw({ b: 'One two', bot: 'Hi there, you' })
    expect(light()).toEqual([' two'])
    now = 300
    act(() => vi.advanceTimersByTime(300))
    expect(light()).toEqual([])
    vi.useRealTimers()
  })

  it.each([true, false])('skips the smoothing for a session only when asked (session: %s)', (session) => {
    chatPreferences.set('instantSessionStream', true)
    const thread = { state: new ThreadState(), streaming: new StreamSignal() }
    const draw = (streams: boolean) =>
      act(() => root.render(<StreamingReply thread={thread} agentName="Scout" joinsAbove={false} streams={streams} working={null} steps={null} still={false} session={session} onDrawn={() => undefined} />))
    draw(false)
    const reply = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ')
    thread.state.beginTurn()
    thread.state.apply({ type: 'message.delta', session_id: 's', payload: { text: reply } } as never)
    draw(true)
    frame()
    const shown = page.querySelector('.bubble-incoming')?.textContent
    chatPreferences.set('instantSessionStream', false)
    expect(shown === reply).toBe(session)
  })

  it('keeps partial words through a pause, reconnect and stop, without waiting for another token', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const thread = { state: new ThreadState(), streaming: new StreamSignal() }
    thread.state.beginTurn()
    thread.state.apply({ type: 'message.delta', session_id: 's', payload: { text: 'راجعت البيانات.' } } as never)
    const draw = (text: string, still = false) => act(() => root.render(
      <StreamingReply thread={thread} agentName="Scout" joinsAbove={false} streams working={{ text }} steps={null} still={still} session onDrawn={() => undefined} />
    ))
    draw('Thinking…')
    expect(page.querySelector('.working-row')).toBeNull()
    act(() => vi.advanceTimersByTime(2600))
    expect(page.querySelector('.working-row')?.textContent).toContain('Waiting for more…')
    draw('Reconnecting…', true)
    expect(page.querySelector('.working-row [role=status]')?.textContent).toBe('Reconnecting…')
    expect(page.querySelector('.working-row')?.hasAttribute('data-moving')).toBe(false)
    draw('Stopping…')
    expect(page.querySelector('.working-row [role=status]')?.textContent).toBe('Stopping…')
    expect(page.querySelector('article')?.textContent).toBe('راجعت البيانات.')
    vi.useRealTimers()
  })

  it('says sooner what a running tool does under the words', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const thread = { state: new ThreadState(), streaming: new StreamSignal() }
    thread.state.beginTurn()
    thread.state.apply({ type: 'message.delta', session_id: 's', payload: { text: 'Let me look.' } } as never)
    const draw = (working: { text: string; target?: string }) =>
      act(() => root.render(<StreamingReply thread={thread} agentName="Scout" joinsAbove={false} streams working={working} steps={null} still={false} onDrawn={() => undefined} />))
    draw({ text: 'Thinking…' })
    act(() => vi.advanceTimersByTime(1000))
    expect(page.querySelector('.working-row')).toBeNull()
    draw({ text: 'Reading', target: 'notes.md' })
    act(() => vi.advanceTimersByTime(800))
    expect(page.querySelector('.working-row')).not.toBeNull()
    expect(page.querySelector('.bubble-incoming')?.textContent).toBe('Let me look.')
    vi.useRealTimers()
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

  it('settles only the words a finished message adds to what was on screen', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const highlights = new Map<string, Set<Range>>()
    vi.stubGlobal('CSS', { highlights })
    vi.stubGlobal('Highlight', class extends Set<Range> {})
    const light = () => [...highlights.values()].flatMap((ranges) => [...ranges].map(String))
    const item = (id: number, text: string): TranscriptItem => ({ id, content: { kind: 'assistant', text }, rowId: null, reactions: [], date: null })
    function Harness({ items, streams }: { items: TranscriptItem[]; streams: boolean }) {
      const content = useRef<HTMLDivElement>(null)
      const drawn = useRef(streams)
      const written = useRef(streams ? 'أهلا بيك ' : '')
      useSealedInPlace({ content, drawn, written, load: 1, items, streams })
      return (
        <div ref={content}>
          {items.map(({ id, content }) => (
            <div key={id} data-row-id={id}>
              <p data-message-words="">{content.kind === 'assistant' && content.text}</p>
              <button>Reply</button>
            </div>
          ))}
        </div>
      )
    }
    const first = [item(1, 'Before')]
    const second = [...first, item(2, 'أهلا بيك في التطبيق')]
    act(() => root.render(<Harness items={first} streams />))
    act(() => root.render(<Harness items={second} streams={false} />))
    expect(light()).toEqual([' في التطبيق'])
    act(() => vi.advanceTimersByTime(300))
    expect(light()).toEqual([])
    // A message that wasn't written on screen just comes in.
    act(() => root.render(<Harness items={[...second, item(3, 'Another')]} streams={false} />))
    expect(light()).toEqual([])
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
