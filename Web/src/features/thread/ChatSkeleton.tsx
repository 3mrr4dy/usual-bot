/** A chat that takes a moment to load: nothing at first, so a quick one doesn't flicker, then the outline of a conversation. */
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const lines = ['w-[62%]', 'mine w-[38%]', 'w-[74%] h-[84px]', 'w-[46%]', 'mine w-[52%]', 'w-[66%] h-[62px]']

export function ChatSkeleton({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col justify-end overflow-hidden">
      <div role="status" aria-label={label} className="chat-skeleton mx-auto flex w-full max-w-(--column-max) flex-col gap-4 px-7 pb-6 max-[699.98px]:px-3">
        {lines.map((line, index) => (
          <span key={index} aria-hidden="true" className={cn('h-10 max-w-(--bubble-max) rounded-bubble bg-bubble', line, line.startsWith('mine') && 'self-end')} />
        ))}
      </div>
      <div className="flex justify-center px-8 pb-6 empty:hidden">{children}</div>
    </div>
  )
}
