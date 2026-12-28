/**
 * Port of UsualUI/Thread/Media.swift's `MediaView`: the files a message delivers or you sent, each
 * shown as what it is. Pictures and videos one after another share a row, all one height, and wrap
 * (media.css); recordings and other files are cards under each other. They stand on the page beside
 * the message's bubble, not in it, on the side of whoever sent them.
 */
import { AudioMessage } from '@/features/thread/AudioMessage'
import { FileCard } from '@/features/thread/FileCard'
import { fileName, useMediaSource } from '@/features/thread/mediaSource'
import { PictureTile } from '@/features/thread/PictureTile'
import { VideoMessage } from '@/features/thread/VideoMessage'
import { fileKind } from '@/features/files/fileKind'
import { type AttachmentRef, refName } from '@/model/chat/attachment'
import { shownFileName } from '@/model/chat/pastedText'
import { isSpeechFile } from '@/model/chat/spokenAudio'
import { isVoiceNote } from '@/model/chat/voiceNote'
import './media.css'

/** A file on the gateway. `voice`: its audio is a voice message; `transcript`: what it says. */
export interface MediaItem {
  path: string
  name?: string
  /** What it's called here, where that isn't its name. */
  title?: string
  voice?: boolean
  transcript?: string
  /** It's known to be a picture, whatever its name says. */
  isPicture?: boolean
}

const isTile = (item: MediaItem) => item.isPicture || ['image', 'video'].includes(fileKind(item.path))

/** `items` with neighbours that share a row together. */
export function mediaRuns(items: readonly MediaItem[]): MediaItem[][] {
  const runs: MediaItem[][] = []
  for (const item of items) {
    const last = runs.at(-1)
    if (last && isTile(last[0]) && isTile(item)) last.push(item)
    else runs.push([item])
  }
  return runs
}

export function MediaGroup({ items, mine = false }: { items: readonly MediaItem[]; mine?: boolean }) {
  return (
    <div className="media-group" data-mine={mine || undefined}>
      {mediaRuns(items).map((run) =>
        isTile(run[0]) ? (
          <div key={run[0].path} className="media-tiles">
            {run.map((item, index) => (
              <MediaView key={`${index}${item.path}`} item={item} mine={mine} />
            ))}
          </div>
        ) : (
          <MediaView key={run[0].path} item={run[0]} mine={mine} />
        )
      )}
    </div>
  )
}

function MediaView({ item, mine }: { item: MediaItem; mine: boolean }) {
  const { path, voice = false, transcript } = item
  const name = item.name ?? fileName(path)
  const kind = item.isPicture ? 'image' : fileKind(path)
  if (kind === 'image') return <PictureTile path={path} name={name} />
  if (kind === 'video') return <VideoMessage path={path} name={name} />
  if (kind === 'audio') return <AudioMessage path={path} name={name} isVoice={voice || transcript !== undefined || isSpeechFile(path)} transcript={transcript} mine={mine} />
  return <FileCard path={path} name={name} title={item.title} />
}

/** A file a reply's Markdown shows in the middle of a sentence: a picture there, or anything else by its name, to open. */
export function InlineMedia({ path, alt }: { path: string; alt?: string }) {
  const source = useMediaSource()
  const name = fileName(path)
  if (fileKind(path) === 'image')
    return (
      <span className="media-tiles">
        <PictureTile path={path} name={alt || name} />
      </span>
    )
  return (
    <button type="button" onClick={() => source?.openFile({ name, path })} className="cursor-pointer rounded-sm underline underline-offset-2 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
      <bdi>{alt || name}</bdi>
    </button>
  )
}

/** What you sent with a message, above its words. `transcript`: a voice note's. */
export function SentMedia({ attachments, transcript }: { attachments: readonly AttachmentRef[]; transcript: string | null }) {
  const items = attachments.map((ref): MediaItem => {
    const name = refName(ref) || fileName(ref.path)
    const voice = isVoiceNote(ref.path)
    // A long paste (`pastedText.ts`) by what it is rather than its generated name.
    return { path: ref.path, name, title: shownFileName(name), voice, transcript: voice ? (transcript ?? undefined) : undefined, isPicture: ref.kind === 'image' }
  })
  return items.length > 0 ? <MediaGroup items={items} mine /> : null
}
