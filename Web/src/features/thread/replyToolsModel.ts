/** What a Bot's reply says about the tools behind it, small enough to stand beside it (ReplyTools.tsx). */
import type { LucideIcon } from 'lucide-react'
import { Brain, ListChecks } from 'lucide-react'
import { createContext } from 'react'
import type { TranscriptItem } from '@/model/chat/transcriptItem'
import { toolIcon } from '@/features/thread/toolIcons'
import { stepsOf, type TurnWork, type WorkEntry, workEntries } from '@/features/thread/turnWork'
import { receiptLine, type UsedTool, usedTools } from '@/features/thread/usedTools'

export interface ReplyToolsUsed {
  /** Up to three, each once, in the order they were first used. */
  icons: readonly LucideIcon[]
  tools: readonly UsedTool[]
  /** Some call didn't work. */
  failed: boolean
  /** For screen readers: the mark has no words. */
  label: string
  /** Every step, in order, for the Advanced view; `null` in the Simple one, which has `tools`. */
  entries: readonly WorkEntry[] | null
}

/** For the reply in the row under it; `null` when it used none. */
export const ReplyToolsContext = createContext<ReplyToolsUsed | null>(null)

const mostIcons = 3

export function replyTools(work: TurnWork, items: readonly TranscriptItem[], showsTools: boolean): ReplyToolsUsed {
  const tools = usedTools(stepsOf(work, items))
  const entries = showsTools ? workEntries(work, items, true) : null
  const icons = [...new Set(tools.map(({ tool }) => toolIcon(tool)))].slice(0, mostIcons)
  // Advanced also has a turn that only thought or kept a list.
  if (icons.length === 0) icons.push(entries?.some(({ kind }) => kind === 'progress') ? ListChecks : Brain)
  const { title, note } = tools.length > 0 ? receiptLine(tools, false) : { title: 'Steps before this reply', note: null }
  return { icons, tools, failed: tools.some((tool) => tool.failed > 0), label: note ? `${title}, ${note}` : title, entries }
}
