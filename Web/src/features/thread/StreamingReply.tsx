/**
 * The reply being written, in the bubble the finished message will have. It alone listens for the
 * reply's words (`ChatThread.streaming`), so the rest of the conversation isn't built again for them.
 *
 * Unfinished words do nothing: links are words, pictures their description, code and tables have no
 * buttons, and files, widgets and diagrams wait for the finished message, which `ItemView` draws.
 */
import { type ComponentProps, memo, useLayoutEffect, useMemo } from 'react'
import { createMathPlugin } from '@streamdown/math'
import { defaultRehypePlugins, parseMarkdownIntoBlocks, Streamdown } from 'streamdown'
import { useReducedMotion } from '@/features/shell/navigation'
import { WorkingRow } from '@/features/thread/FoldedLines'
import { AgentBubble } from '@/features/thread/ItemView'
import { withMath } from '@/features/thread/mathText'
import { rehypeDirection } from '@/features/thread/messageDirection'
import { streamingMarkdown, useRevealed } from '@/features/thread/replyStream'
import type { WorkingWords } from '@/features/thread/transcriptRows'
import { textDirection } from '@/lib/bidi'
import { cn } from '@/lib/utils'
import type { ChatThread } from '@/model/chat/ChatThread'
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
    <div dir={dir} className="thin-scroll max-w-full overflow-x-auto">
      <table dir={dir}>{children}</table>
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

/** `working`: what shows until there are words to show; `null` for nothing. `onDrawn`: words of the reply are on screen. */
export function StreamingReply({ thread, agentName, joinsAbove, working, onDrawn }: { thread: Pick<ChatThread, 'state' | 'streaming'>; agentName: string; joinsAbove: boolean; working: WorkingWords | null; onDrawn: () => void }) {
  useModel(thread.streaming)
  const words = useRevealed(thread.state.draft, useReducedMotion())
  const text = useMemo(() => streamingMarkdown(words), [words])
  const shows = text.trim() !== ''
  useLayoutEffect(() => {
    if (shows) onDrawn()
  }, [shows, onDrawn])
  return (
    // One element throughout, so it comes into the conversation once (`useArrivalMotion`).
    <div className={cn('flex w-full min-w-0 flex-col items-start', shows && joinsAbove && '-mt-3')}>
      {shows ? (
        <article aria-label={`${agentName}, still writing`} aria-busy="true" className="flex max-w-full min-w-0 flex-col items-start">
          <AgentBubble joinsAbove={joinsAbove}>
            <StreamingMarkdown text={text} />
          </AgentBubble>
        </article>
      ) : (
        working && <WorkingRow words={working} />
      )}
    </div>
  )
}
