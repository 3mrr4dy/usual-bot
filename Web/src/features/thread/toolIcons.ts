/** An icon for each kind of tool in a turn’s work (TurnWorkLine.tsx). `symbol` in activitySummary.ts has one for a whole run. */
import type { LucideIcon } from 'lucide-react'
import { AlarmClock, AudioLines, BookOpen, Brain, Code, Image, ListChecks, Plug, Users } from 'lucide-react'
import { symbol } from '@/features/thread/activitySummary'

const icons: Record<string, LucideIcon> = {
  skill_view: BookOpen,
  skills_list: BookOpen,
  skill_manage: BookOpen,
  execute_code: Code,
  delegate_task: Users,
  memory: Brain,
  hindsight_retain: Brain,
  hindsight_recall: Brain,
  todo: ListChecks,
  todo_list: ListChecks,
  cronjob: AlarmClock,
  text_to_speech: AudioLines,
  fish_speak: AudioLines,
  vision_analyze: Image,
  image_generate: Image,
  tool_call: Plug
}

export function toolIcon(tool: string): LucideIcon {
  if (Object.hasOwn(icons, tool)) return icons[tool]
  return tool.startsWith('mcp_') ? Plug : symbol([{ id: tool, name: tool, context: '', state: 'done' }])
}
