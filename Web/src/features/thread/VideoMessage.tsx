/**
 * A video in a conversation (VideoMessage.swift): a tile behind a play button. It's fetched when you
 * ask for it, then plays in its place at the same size, so nothing moves.
 */
import { CircleAlert, LoaderCircle, Play, RotateCw } from 'lucide-react'
import { type CSSProperties, useState } from 'react'
import { FileName } from '@/features/files/FileName'
import { fileKey, startedPlaying, useGatewayFile, useMediaSource } from '@/features/thread/mediaSource'
import { tileRatio } from '@/features/thread/PictureTile'
import { keepSize, knownSize } from '@/features/thread/pictureSizes'

export function VideoMessage({ path, name }: { path: string; name: string }) {
  const source = useMediaSource()
  const [wanted, setWanted] = useState(false)
  const { phase, retry } = useGatewayFile(path, wanted)
  const [brokenURL, setBrokenURL] = useState<string | null>(null)
  const key = fileKey(source, path)
  // Read once: its shape is known only as it starts, and then the tile stays as it is.
  const [ratio] = useState(() => tileRatio(knownSize(key), 16 / 9))
  const style = { '--ratio': ratio } as CSSProperties
  const isBroken = phase.kind === 'ready' && phase.url === brokenURL
  const problem = isBroken ? 'This video can’t be played here.' : phase.kind === 'failed' ? phase.message : null

  if (phase.kind === 'ready' && !isBroken)
    return (
      <div className="media-tile bg-terminal-background" style={style}>
        <video
          src={phase.url}
          controls
          autoPlay
          playsInline
          aria-label={`Video ${name}`}
          onPlay={(event) => startedPlaying(event.currentTarget)}
          onLoadedMetadata={({ currentTarget: { videoWidth: width, videoHeight: height } }) => keepSize(key, { width, height })}
          onError={() => setBrokenURL(phase.url)}
          className="block size-full object-contain"
        />
      </div>
    )
  const label = problem ? 'Try Again' : phase.kind === 'loading' ? 'Getting video' : 'Play video'
  return (
    <div className="media-tile media-video text-ink" style={style}>
      <button
        type="button"
        aria-label={label}
        aria-description={name}
        aria-busy={phase.kind === 'loading' || undefined}
        title={problem ?? `Play ${name}`}
        onClick={() => (problem ? retry() : setWanted(true))}
        className="group/play absolute inset-0 flex cursor-pointer touch-manipulation items-center justify-center rounded-[inherit] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
      >
        <span className="flex size-12 items-center justify-center rounded-full bg-ink/10 transition-[background-color,scale] duration-150 group-hover/play:bg-ink/15 group-active/play:scale-95">
          {problem ? <RotateCw className="size-5" aria-hidden="true" /> : phase.kind === 'loading' ? <LoaderCircle className="size-5 animate-spin" aria-hidden="true" /> : <Play className="size-5 translate-x-px fill-current" aria-hidden="true" />}
        </span>
      </button>
      <span className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col px-3 pb-2.5 text-[12.5px]">
        {problem && (
          <span role="status" className="flex items-start gap-1 text-ink">
            <CircleAlert className="mt-[3px] size-3 shrink-0" aria-hidden="true" />
            <span className="line-clamp-2">{problem}</span>
          </span>
        )}
        <FileName name={name} className="text-secondary-ink" />
      </span>
      {isBroken && (
        <button type="button" onClick={() => source?.openFile({ name, path })} className="absolute top-2 right-2 cursor-pointer rounded-full bg-selection px-2.5 py-1 text-[12px] font-medium outline-none hover:bg-border focus-visible:ring-[3px] focus-visible:ring-ring/50">
          Open File
        </button>
      )}
    </div>
  )
}
