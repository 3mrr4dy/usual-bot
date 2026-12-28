/**
 * Port of UsualUI/Thread/BranchesBar.swift.
 *
 * The git branches a chat and its helpers work in, once there's more than one (Hermes 1.0), in the
 * Advanced view only, as the contents of the activity popover, which owns the surface and closing:
 * each branch, its repo and who works there. The folders are on the Hermes machine, so a branch's
 * name can be copied but its folder can't be opened.
 */
import { Check, Copy, GitBranch, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { PanelHeading } from '@/features/composer/ActivityPanel'
import { registerAboveComposer } from '@/features/composer/accessories'
import { chatPreferences, useChatPreferences } from '@/features/settings/chatPreferences'
import { branchWorkers, type ChatBranch, repoName } from '@/model/chat/threadBranches'
import type { ChatThread } from '@/model/chat/ChatThread'
import { useModel } from '@/model/observable'
import { cn } from '@/lib/utils'

export function BranchesBar({ thread }: { thread: ChatThread }) {
  useModel(thread)
  const { advancedView } = useChatPreferences()
  if (!advancedView || !thread.showsBranches) return null
  return (
    <section aria-label="Branches" className="min-w-0 p-2 text-start">
      <div className="px-2 pt-2 pb-2">
        <PanelHeading icon={GitBranch} title="Branches" note={`${thread.branches.length} in use by this chat and its helpers`} />
      </div>
      <ul className="flex flex-col gap-0.5">
        {thread.branches.map((branch) => (
          <BranchRow key={branch.path} branch={branch} />
        ))}
      </ul>
    </section>
  )
}

/** One checkout: its branch, its repo and who works there, and Copy. */
function BranchRow({ branch }: { branch: ChatBranch }) {
  const name = branch.branch
  return (
    <li className="flex min-h-11 items-start gap-2.5 rounded-[10px] px-2 py-2 transition-colors hover:bg-selection motion-reduce:transition-none">
      <span aria-hidden="true" className="flex h-[18px] w-4 shrink-0 items-center justify-center">
        <GitBranch className="size-3.5 text-secondary-ink" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        {name === undefined ? (
          <span className="text-[13px] leading-[18px] text-secondary-ink">Detached</span>
        ) : (
          // A branch name reads left to right in any language, but sits on the reader's side.
          <span dir="ltr" className="line-clamp-2 font-mono text-[12.5px] leading-[18px] wrap-anywhere text-ink select-text in-[[dir=rtl]]:text-right">
            {name}
          </span>
        )}
        <span className="line-clamp-2 text-[12px] leading-[1.4] wrap-anywhere text-secondary-ink">
          <bdi>{repoName(branch)}</bdi> · <bdi>{branchWorkers(branch)}</bdi>
        </span>
      </span>
      {name !== undefined && <CopyButton name={name} />}
    </li>
  )
}

const copyIcon = { idle: Copy, copied: Check, failed: X }

function CopyButton({ name }: { name: string }) {
  const [state, setState] = useState<keyof typeof copyIcon>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const timer = setTimeout(() => setState('idle'), 2000)
    return () => clearTimeout(timer)
  }, [state])
  const Icon = copyIcon[state]
  const copy = async () => {
    try {
      // Missing on a page served over plain HTTP, which throws here too.
      await navigator.clipboard.writeText(name)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Copy ${name}`}
            onClick={() => void copy()}
            className={cn(
              'relative -my-0.5 flex h-7 min-w-7 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full px-1.5 text-[12px] font-medium text-secondary-ink transition-colors outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none pointer-coarse:after:absolute pointer-coarse:after:-inset-2',
              state === 'failed' && 'text-danger hover:text-danger'
            )}
          >
            <Icon aria-hidden="true" className="size-3.5" />
            {state === 'copied' ? 'Copied' : state === 'failed' ? 'Couldn’t copy' : null}
          </button>
        </TooltipTrigger>
        <TooltipContent>Copies the branch name, to check it out on another computer.</TooltipContent>
      </Tooltip>
      <span role="status" className="sr-only">
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Couldn’t copy the branch name' : ''}
      </span>
    </>
  )
}

// Branches are the Advanced view's: after background commands, before side questions.
registerAboveComposer({
  id: 'branches',
  order: 37,
  shows: ({ thread }) => chatPreferences.advancedView && thread.showsBranches,
  // A copy's "Copied" doesn't carry over to the next chat.
  render: ({ thread, contact }) => <BranchesBar key={contact.id} thread={thread} />
})
