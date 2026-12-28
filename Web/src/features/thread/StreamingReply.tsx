/**
 * The end of a running chat: the waiting line, and the reply being written, in the bubble the
 * finished message will have. It alone listens for the
 * reply's words (`ChatThread.streaming`), so the rest of the conversation isn't built again for them.
 *
 * Unfinished words do nothing: links are words, pictures their description, code and tables have no
 * buttons, and files, widgets and diagrams wait for the finished message, which `ItemView` draws.
 */
import { type ComponentProps, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createMathPlugin } from '@streamdown/math'
import { defaultRehypePlugins, parseMarkdownIntoBlocks, Streamdown } from 'streamdown'
import { useReducedMotion } from '@/features/shell/navigation'
import { AgentBubble } from '@/features/thread/ItemView'
import { withMath } from '@/features/thread/mathText'
import { rehypeDirection } from '@/features/thread/messageDirection'
import { streamingMarkdown, usePaused, useRevealed } from '@/features/thread/replyStream'
import type { WorkingWords } from '@/features/thread/transcriptRows'
import { WorkingLine, WorkingRow } from '@/features/thread/WorkingLine'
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
  a: ({ dir, children }: ComponentProps<'a'>) => <span dir={dir}>{children}</span>,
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

/** One paragraph, list or the like. Only the last changes as words come in; `open` closes the emphasis or code it's in the middle of. */
const Block = memo(function Block({ text, side, open }: { text: string; side?: 'rtl' | 'ltr'; open: boolean }) {
  return (
    <div dir={side}>
      <Streamdown mode="streaming" parseIncompleteMarkdown={open} parseMarkdownIntoBlocksFn={oneBlock} controls={false} plugins={open ? noPlugins : plugins} rehypePlugins={rehypePlugins} components={components} className="message-markdown message-text text-ink">
        {open ? text : withMath(text)}
      </Streamdown>
    </div>
  )
})

/** An unfinished reply's Markdown. */
export function StreamingMarkdown({ text }: { text: string }) {
  const blocks = useMemo(() => {
    let previous: 'rtl' | 'ltr' | undefined
    return parseMarkdownIntoBlocks(text)
      .filter((block) => block.trim() !== '')
      .map((block) => {
        const own = textDirection(block)
        if (own !== 'auto') previous = own
        // Numbers alone read as the paragraph before them, as in the finished message.
        return { text: block, side: own === 'auto' ? previous : undefined }
      })
  }, [text])
  return (
    <div className="message-markdown message-text min-w-0">
      {blocks.map((block, index) => (
        <Block key={index} text={block.text} side={block.side} open={index === blocks.length - 1} />
      ))}
    </div>
  )
}

/** How long the waiting line takes to go as the reply comes in its place (ms), as `.working-leaves` in activity.css. */
const leaveTime = 160

/**
 * The end of a running chat: the waiting line, then the reply in its place as its words come, and
 * the waiting line under it when they pause. `streams`: the turn is writing words. `working`: what
 * it's doing, `null` while it waits for you. `steps`: the tools used since it last said something.
 * `still`: the chat lost its gateway, so nothing more is coming for now. `onDrawn`: words of the
 * reply are on screen.
 */
export function StreamingReply({
  thread,
  agentName,
  joinsAbove,
  streams,
  working,
  steps,
  still,
  onDrawn
}: {
  thread: Pick<ChatThread, 'state' | 'streaming'>
  agentName: string
  joinsAbove: boolean
  streams: boolean
  working: WorkingWords | null
  steps: readonly ToolStep[] | null
  still: boolean
  onDrawn: () => void
}) {
  useModel(thread.streaming)
  const reduced = useReducedMotion()
  const words = useRevealed(streams ? thread.state.draft : '', reduced)
  const text = useMemo(() => streamingMarkdown(words), [words])
  const shows = text.trim() !== ''
  const paused = usePaused(words, shows)
  useLayoutEffect(() => {
    if (shows) onDrawn()
  }, [shows, onDrawn])
  const waits = working !== null && (!shows || paused || still)
  // The line that waited goes where it was while the reply comes in over it. One with steps doesn't: their finished line takes its place.
  const [leaving, setLeaving] = useState<WorkingWords | null>(null)
  const waited = useRef<WorkingWords | null>(null)
  useLayoutEffect(() => {
    const before = waited.current
    if (shows) waited.current = null
    // The first words clear what it was doing, before any of them show.
    else if (!streams) waited.current = waits && steps === null ? working : null
    if (shows && before && !reduced) setLeaving(before)
  }, [shows, streams, waits, steps, working, reduced])
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setLeaving(null), leaveTime)
    return () => clearTimeout(timer)
  }, [leaving])
  return (
    <>
      {shows && (
        <article key="reply" aria-label={`${agentName}, still writing`} aria-busy="true" className={cn('flex w-full min-w-0 flex-col items-start', joinsAbove && '-mt-3')}>
          <AgentBubble joinsAbove={joinsAbove}>
            <StreamingMarkdown text={text} />
          </AgentBubble>
        </article>
      )}
      {leaving && (
        <div key="leaving" aria-hidden="true" className="working-leaves pointer-events-none absolute top-0">
          <WorkingRow words={leaving} />
        </div>
      )}
      {waits && <WorkingLine key="working" words={working} steps={shows ? null : steps} agentName={agentName} still={still} />}
    </>
  )
}
