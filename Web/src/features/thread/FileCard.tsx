/**
 * A file in a conversation that isn't a picture, a video or a recording (Media.swift's `MediaFile`):
 * its icon, name, what it is and how big. A click opens it beside the chat; Download saves it.
 */
import { Check, Download, LoaderCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { announce } from '@/components/announce'
import { FileName } from '@/features/files/FileName'
import { fileLook } from '@/features/files/fileLook'
import { fileSize, loadFile } from '@/features/files/fileSource'
import { saveFile } from '@/features/files/saveFile'
import { useInSight } from '@/features/thread/inSight'
import { openMedia, useMediaSource } from '@/features/thread/mediaSource'
import { describeError } from '@/gateway/errors'
import { cn } from '@/lib/utils'
import { byteCount } from '@/model/chat/pastedText'

/** `title`: what it's called here, where that isn't its name (a long paste). */
export function FileCard({ path, name, title = name }: { path: string; name: string; title?: string }) {
  const source = useMediaSource()
  const card = useRef<HTMLDivElement>(null)
  const inSight = useInSight(card)
  const [size, setSize] = useState<number | null>(null)
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [problem, setProblem] = useState<string | null>(null)
  const { Icon, tone, word } = fileLook(name)
  const reachable = source !== null && (source.isOnline || source.isDemo)
  const { gatewayId = '', profile = null, sessionId = null, isDemo = false } = source ?? {}

  useEffect(() => {
    if (!inSight || !reachable || size !== null) return
    let current = true
    void fileSize({ gatewayId, path, profile, sessionId, isDemo }).then((bytes) => {
      if (current && bytes !== null) setSize(bytes)
    })
    return () => {
      current = false
    }
  }, [inSight, reachable, size, gatewayId, path, profile, sessionId, isDemo])

  useEffect(() => {
    if (saving !== 'saved') return
    const timer = setTimeout(() => setSaving('idle'), 1600)
    return () => clearTimeout(timer)
  }, [saving])

  const download = () => {
    if (!source || saving === 'saving') return
    setProblem(null)
    setSaving('saving')
    loadFile({ gatewayId, file: { name, path }, profile, sessionId, isDemo }).then(
      (blob) => {
        saveFile(blob, name)
        setSaving('saved')
        announce(`Downloaded ${title}`)
      },
      (error: unknown) => {
        setSaving('idle')
        setProblem(describeError(error))
      }
    )
  }

  const detail = [word, size === null ? null : byteCount(size)].filter(Boolean).join(' · ')
  return (
    <div ref={card} className="media-card group/file relative flex items-center">
      <button
        type="button"
        onClick={() => openMedia(source, { name, path })}
        aria-label={`${title}, ${detail}`}
        aria-description="Opens beside the chat"
        className="flex min-w-0 flex-1 cursor-pointer touch-manipulation items-center gap-2.5 rounded-[inherit] py-2 pr-11 pl-2 text-start outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-ink/6" aria-hidden="true">
          <Icon className={cn('size-5', tone)} strokeWidth={1.75} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <FileName name={title} className="text-[14px] leading-5 font-medium text-ink" />
          <span role={problem ? 'status' : undefined} className={cn('text-[12.5px] leading-[18px] text-secondary-ink tabular-nums', problem ? 'line-clamp-2' : 'truncate')}>
            {problem ?? detail}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={download}
        disabled={!reachable}
        aria-label={saving === 'saving' ? `Downloading ${title}` : `Download ${title}`}
        title={reachable ? 'Download' : 'Connect to your gateway to download it'}
        className={cn('media-card-action absolute right-2 flex size-8 cursor-pointer items-center justify-center rounded-full text-secondary-ink outline-none after:absolute after:-inset-1.5 hover:bg-ink/8 hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40', saving !== 'idle' && 'is-busy')}
      >
        {saving === 'saving' ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : saving === 'saved' ? <Check className="size-4" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
      </button>
    </div>
  )
}
