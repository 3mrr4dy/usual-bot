/**
 * Port of UsualUI/Thread/StopFailedBar.swift.
 *
 * Stop didn't reach Hermes, so the reply runs on. Retry asks again; it goes once the reply ends,
 * however it ends.
 */
import { CircleAlert } from 'lucide-react'
import { NoticePanel } from '@/features/composer/ActivityPanel'
import type { ChatThread } from '@/model/chat/ChatThread'

export function StopFailedBar({ thread }: { thread: ChatThread }) {
  if (thread.stopFailure === null) return null
  return (
    <NoticePanel
      icon={CircleAlert}
      tone="bad"
      title="Couldn’t stop the reply"
      note="It’s still running."
      action={{ label: 'Retry', spoken: 'Retry Stop', disabled: !thread.canSend, run: () => thread.stop() }}
    >
      {thread.stopFailure}
    </NoticePanel>
  )
}
