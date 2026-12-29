/**
 * The end of a running chat: the waiting line, and the reply being written, in the bubble the
 * finished message will have. It alone listens for the
 * reply's words (`ChatThread.streaming`), so the rest of the conversation isn't built again for them.
 *
 * Unfinished words do nothing: links are words, pictures their description, code and tables have no
 * buttons, and files, widgets and diagrams wait for the finished message, which `ItemView` draws.
 */
import { type ComponentProps, memo, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createMathPlugin } from '@streamdown/math'
import { defaultRehypePlugins, Streamdown } from 'streamdown'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { useFreshInk } from '@/features/thread/freshInk'
import { AgentBubble } from '@/features/thread/ItemView'
import { useReducedMotion } from '@/features/shell/navigation'
import { withMath } from '@/features/thread/mathText'
import { UnfinishedLink } from '@/features/thread/PreviewLink'
import { rehypeDirection } from '@/features/thread/messageDirection'
import { streamingMarkdown, usePaused, useRevealed } from '@/features/thread/replyStream'
import { startsRight, StreamingBlocks } from '@/features/thread/streamingBlocks'
import { type WorkingWords, continuingWords, stoppingWords, thinkingWords } from '@/features/thread/transcriptRows'
import { WorkingLine } from '@/features/thread/WorkingLine'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { ToolStep } from '@/model/chat/transcriptItem'
import { useModel } from '@/model/observable'

/** `CodeBlock` without its buttons and colours. */
function Code(props: ComponentProps<'code'> & { 'data-block'?: unknown }) {
  if (!('data-block' in props)) return <code dir="ltr">{props.children}</code>
  const language = /language-([\w+#.-]+)/.exec(props.className ?? '')?.[1]
  return (
    <figure dir="ltr" className="thread-code my-1 overflow-hidden rounded-[12px] border border-border bg-code-fill">
      <figcaption className="flex h-8 items-center pr-1.5 pl-3 text-[12px] text-secondary-ink">{language ?? 'Code'}</figcaption>
      <pre className="thin-scroll overflow-x-auto px-3 pb-3 font-mono text-[12.5px] leading-[1.55] text-code-ink select-text">
        <code>{String(props.children ?? '').replace(/\n+$/, '')}</code>
      </pre>
    </figure>
  )
}

const components = {
  a: ({ href, dir, children }: ComponentProps<'a'>) => <UnfinishedLink href={href} dir={dir}>{children}</UnfinishedLink>,
  img: ({ alt }: ComponentProps<'img'>) => <bdi>{alt}</bdi>,
  code: Code,
  inlineCode: ({ children }: ComponentProps<'code'>) => <code dir="ltr">{children}</code>,
  table: ({ dir, children }: ComponentProps<'table'>) => (
    // As tall as the finished one, whose tools sit in a row under it (`ReplyTable`), so what follows stays where it is.
    <div className="flex min-w-0 flex-col gap-1">
      <div dir={dir} className="thin-scroll max-w-full overflow-x-auto">
        <table dir={dir}>{children}</table>
      </div>
      <span aria-hidden="true" className="h-7" />
    </div>
  )
}

const plugins = { math: createMathPlugin({ singleDollarTextMath: false }) }
const noPlugins = {}
const rehypePlugins = [...Object.values(defaultRehypePlugins), rehypeDirection]
const oneBlock = (text: string) => [text]

/** One paragraph, list or the like. Only the last changes as words come in; `open` closes the emphasis or code it's in the middle of. `leans`: it stays on the right until its words say otherwise (`startsRight`). */
const Block = memo(function Block({ text, side, open, leans }: { text: string; side?: 'rtl' | 'ltr'; open: boolean; leans: boolean }) {
  return (
    <div dir={leans ? 'rtl' : side} data-leans={leans || undefined}>
      <Streamdown mode="streaming" parseIncompleteMarkdown={open} parseMarkdownIntoBlocksFn={oneBlock} controls={false} plugins={open ? noPlugins : plugins} rehypePlugins={rehypePlugins} components={components} className="message-markdown message-text text-ink">
        {open ? text : withMath(text)}
      </Streamdown>
    </div>
  )
})

/** An unfinished reply's Markdown. `asked`: the way the message it answers reads, for its first words. */
export function StreamingMarkdown({ text, asked }: { text: string; asked?: 'rtl' | 'ltr' | 'auto' }) {
  const [splitter] = useState(() => new StreamingBlocks())
  const blocks = useMemo(() => {
    let previous: 'rtl' | 'ltr' | undefined
    return splitter
      .split(text)
      .filter((block) => block.trim() !== '')
      .map((block, index, all) => {
        const leans = index === all.length - 1 && startsRight(block, previous ?? asked)
        const own = textDirection(block)
        if (own !== 'auto') previous = own
        // Numbers alone read as the paragraph before them, as in the finished message.
        return { text: block, side: own === 'auto' ? previous : undefined, leans }
      })
  }, [text, asked, splitter])
  return (
    <div className="message-markdown message-text min-w-0">
      {blocks.map((block, index) => (
        <Block key={index} text={block.text} side={block.side} leans={block.leans} open={index === blocks.length - 1} />
      ))}
    </div>
  )
}

/**
 * The end of a running chat: the waiting line, then the reply in its place as its words come, and
 * the waiting line under it when they pause. `streams`: the turn is writing words. `working`: what
 * it's doing, `null` while it waits for you. `steps`: the tools used since it last said something.
 * `session`: a Hermes session, whose newest words settle into ink (`useFreshInk`).
 * `still`: the chat lost its gateway, so nothing more is coming for now. `onDrawn`: words of the
 * reply are on screen. `asked`: the way the message it answers reads. `drawnWords`: keeps the words on
 * screen, for the finished message to go on from (`useSealedInPlace`).
 */
export function StreamingReply({
  thread,
  agentName,
  joinsAbove,
  streams,
  working,
  steps,
  still,
  session = false,
  asked,
  drawnWords,
  onDrawn
}: {
  thread: Pick<ChatThread, 'state' | 'streaming'>
  agentName: string
  joinsAbove: boolean
  streams: boolean
  working: WorkingWords | null
  steps: readonly ToolStep[] | null
  still: boolean
  session?: boolean
  asked?: 'rtl' | 'ltr' | 'auto'
  drawnWords?: RefObject<string>
  onDrawn: () => void
}) {
  useModel(streams ? thread.streaming : null)
  const reduced = useReducedMotion()
  const instant = useChatPreferences().instantSessionStream && session
  const words = useRevealed(streams ? thread.state.draft : '', reduced || instant)
  const text = useMemo(() => streamingMarkdown(words), [words])
  const shows = text.trim() !== ''
  const written = useRef<HTMLElement>(null)
  const settles = session && !reduced && !instant
  useFreshInk(written, text, settles)
  useLayoutEffect(() => {
    // Not emptied here: the finished message comes in the same update that ends these words.
    if (drawnWords && shows) drawnWords.current = settles ? words : ''
  }, [drawnWords, shows, settles, words])
  const paused = usePaused(words, shows, working?.target !== undefined)
  useLayoutEffect(() => {
    if (shows) onDrawn()
  }, [shows, onDrawn])
  // The words take the line's place in one step: one fading over them hides the first of them.
  const waits = working !== null && (!shows || paused || still || working.text === stoppingWords)
  const activity = shows && paused && working?.text === thinkingWords ? { ...working, text: continuingWords } : working
  return (
    <>
      {shows && (
        <article key="reply" ref={written} aria-label={`${agentName}, still writing`} aria-busy="true" className={cn('flex w-full min-w-0 flex-col items-start', joinsAbove && '-mt-3')}>
          <AgentBubble joinsAbove={joinsAbove}>
            <StreamingMarkdown text={text} asked={asked} />
          </AgentBubble>
        </article>
      )}
      {waits && activity && <WorkingLine key="working" words={activity} steps={shows ? null : steps} agentName={agentName} still={still} />}
    </>
  )
}
