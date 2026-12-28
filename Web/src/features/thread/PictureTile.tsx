/**
 * A picture in a conversation (Media.swift's `ReplyImage`): a tile as high as the others in its row
 * (media.css), which keeps its place while the picture comes and when it can't. A click grows it to
 * full size (PictureViewer.tsx).
 */
import { ImageOff, RotateCw } from 'lucide-react'
import { type CSSProperties, useState } from 'react'
import { fileKey, openMedia, useGatewayFile, useMediaSource } from '@/features/thread/mediaSource'
import { keepSize, knownSize, type PictureSize } from '@/features/thread/pictureSizes'
import { cn } from '@/lib/utils'

/** Until its own is known. */
const usualRatio = 1.5
/** A very long or wide picture shows its top or middle; full size has it whole. */
const ratioRange = { min: 0.46, max: 2.4 }
/** One this small shows at its own size rather than blown up. */
const smallest = 120

/** Its share of a row of tiles, which are all one height. */
export function tileRatio(size: PictureSize | null, fallback = usualRatio): number {
  return size ? Math.min(ratioRange.max, Math.max(ratioRange.min, size.width / size.height)) : fallback
}

const tileAction = 'relative flex cursor-pointer touch-manipulation items-center gap-1 rounded-full bg-selection px-2.5 py-1 text-[12px] font-medium text-ink outline-none after:absolute after:-inset-2 hover:bg-border focus-visible:ring-[3px] focus-visible:ring-ring/50'

export function PictureTile({ path, name }: { path: string; name: string }) {
  const source = useMediaSource()
  const { phase, retry } = useGatewayFile(path)
  const key = fileKey(source, path)
  const [size, setSize] = useState(() => knownSize(key))
  /** The copy that has been drawn, and one this browser couldn't draw; trying again gets another. */
  const [drawnURL, setDrawnURL] = useState<string | null>(null)
  const [brokenURL, setBrokenURL] = useState<string | null>(null)
  const isBroken = phase.kind === 'ready' && phase.url === brokenURL
  const isDrawn = phase.kind === 'ready' && phase.url === drawnURL
  const isSmall = size !== null && size.width < smallest && size.height < smallest
  const style = { '--ratio': tileRatio(size) } as CSSProperties

  if (phase.kind === 'failed' || isBroken) {
    const message = isBroken ? 'This picture can’t be shown here.' : phase.kind === 'failed' ? phase.message : ''
    return (
      <span role="group" aria-label={`Image ${name}`} title={`${name}\n${message}`} className="media-tile media-problem flex flex-col items-center justify-center gap-2 overflow-hidden px-3 text-center" style={style}>
        <ImageOff className="size-5 shrink-0 text-secondary-ink" aria-hidden="true" />
        <span role="status" className="line-clamp-2 text-[12.5px] leading-snug text-secondary-ink">{message}</span>
        <span className="flex flex-wrap justify-center gap-1.5">
          <button type="button" onClick={retry} aria-label={`Try Again, ${name}`} className={tileAction}>
            <RotateCw className="size-3" aria-hidden="true" /> Try Again
          </button>
          {isBroken && (
            // The file itself is here, so the viewer can still offer it to save.
            <button type="button" onClick={() => source?.openFile({ name, path })} aria-label={`Open ${name}`} className={tileAction}>
              Open File
            </button>
          )}
        </span>
      </span>
    )
  }
  return (
    <button
      type="button"
      aria-label={`Image ${name}`}
      aria-busy={!isDrawn || undefined}
      title={name}
      data-picture={path}
      data-drawn={isDrawn || undefined}
      onClick={(event) => openMedia(source, { name, path }, event.currentTarget)}
      className="media-tile cursor-zoom-in touch-manipulation outline-none"
      style={style}
    >
      {phase.kind === 'ready' && (
        <img
          src={phase.url}
          alt=""
          draggable={false}
          onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => {
            setDrawnURL(phase.url)
            // An SVG may have no size of its own.
            if (!width || !height) return
            keepSize(key, { width, height })
            setSize({ width, height })
          }}
          onError={() => setBrokenURL(phase.url)}
          className={cn('block size-full', isSmall ? 'object-scale-down' : 'object-cover', size && size.width / size.height < ratioRange.min && 'object-top')}
          data-kept={phase.wasKept || undefined}
        />
      )}
    </button>
  )
}
