/**
 * Port of UsualUI/Thread/Media.swift (`MediaView`, `ReplyImage`, `MediaFile`), AudioMessage.swift,
 * VideoMessage.swift and PlayableMedia.swift: a file a message delivers, shown as what it is. An
 * image in the message, audio as a player (a voice memo with its transcript), video behind a play
 * button, and anything else as a tile that opens in the file viewer.
 */
import { Download, FileText, LoaderCircle, Pause, Play, RotateCw, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { extensionOf, fileKind, type FileKind } from '@/features/files/fileKind'
import { isSpeechFile } from '@/model/chat/spokenAudio'
import { fileName, openMedia, startedPlaying, useGatewayFile, useMediaSource } from '@/features/thread/mediaSource'
import './media.css'

/** A file on the gateway a message delivered. `voice`: the reply asked for its audio as a voice message; `transcript`: what it says. */
export function MediaView({ path, voice = false, transcript }: { path: string; voice?: boolean; transcript?: string }) {
  const kind = fileKind(path)
  if (kind === 'image') return <ReplyImage path={path} />
  if (kind === 'audio') return <AudioMessage path={path} isVoice={voice || transcript !== undefined || isSpeechFile(path)} transcript={transcript} />
  if (kind === 'video') return <VideoMessage path={path} />
  return <MediaFile path={path} />
}

/** At most this big in a message; smaller ones show at their own size. */
const maxWidth = 420
const maxHeight = 360

/** Pictures' own sizes, by file, so one shown again takes its place before it has loaded. */
const knownSizes = new Map<string, { width: number; height: number }>()

function ReplyImage({ path }: { path: string }) {
  const source = useMediaSource()
  const { phase, retry } = useGatewayFile(path)
  const sizeKey = [source?.gatewayId, source?.profile, path].join('\u0000')
  const [measured, setMeasured] = useState<{ key: string; width: number; height: number } | null>(null)
  /** The copy this browser couldn't draw; trying again gets another. */
  const [brokenURL, setBrokenURL] = useState<string | null>(null)
  const name = fileName(path)
  if (phase.kind === 'failed') return <MediaProblem name={name} message={phase.message} retry={retry} />
  if (phase.kind === 'ready' && phase.url === brokenURL) return <MediaProblem name={name} message="This picture can’t be shown here." retry={retry} open={() => source?.openFile({ name, path })} />
  const size = (measured?.key === sizeKey ? measured : knownSizes.get(sizeKey)) ?? { width: 240, height: 160 }
  // A very long or wide one is fitted inside its frame, whole.
  const ratio = Math.min(4, Math.max(0.35, size.width / size.height))
  return (
    <button
      type="button"
      aria-label={`Image ${name}`}
      title={`Open ${name}`}
      onClick={() => openMedia(source, { name, path })}
      className="reply-image relative block max-w-full shrink-0 cursor-zoom-in touch-manipulation self-start overflow-hidden rounded-[13px] bg-bubble outline-none transition-transform duration-150 ease-out after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:border after:border-(--bubble-stroke) after:transition-colors after:duration-150 hover:after:bg-ink/5 focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100"
      style={{ '--ratio': ratio, aspectRatio: 'var(--ratio)', width: Math.min(size.width, maxWidth, maxHeight * ratio) } as CSSProperties}
    >
      {phase.kind === 'ready' ? (
        <img
          src={phase.url}
          alt={name}
          draggable={false}
          onLoad={({ currentTarget: { naturalWidth: width, naturalHeight: height } }) => {
            // An SVG may have no size of its own.
            if (!width || !height) return
            knownSizes.set(sizeKey, { width, height })
            setMeasured({ key: sizeKey, width, height })
          }}
          onError={() => setBrokenURL(phase.url)}
          className="block size-full object-contain"
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center" role="status" aria-label={`Getting ${name}`}>
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </span>
      )}
    </button>
  )
}

const problemAction = 'relative flex w-fit cursor-pointer touch-manipulation items-center gap-1 rounded-sm text-[12.5px] font-medium text-ink outline-none after:absolute after:-inset-x-1.5 after:-inset-y-2 hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50'

/** `open`: the file itself is here, only not shown, so the viewer can still offer it to save. */
function MediaProblem({ name, message, retry, open }: { name: string; message: string; retry: () => void; open?: () => void }) {
  return (
    <div className="reply-media flex max-w-[420px] items-start gap-2.5 rounded-[13px] border border-border bg-code-fill p-3 [--media-width:420px]">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-1">
        <span dir="auto" title={name} className="truncate text-start text-[13px] font-semibold text-ink">{name}</span>
        <span role="status" className="text-[12.5px] text-secondary-ink wrap-anywhere">{message}</span>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
          <button type="button" onClick={retry} className={problemAction}>
            <RotateCw className="size-3" aria-hidden="true" /> Try Again
          </button>
          {open && (
            <button type="button" onClick={open} className={problemAction}>
              Open File
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

const speeds = [1, 1.5, 2]

function clock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function spokenTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))
  const minutes = Math.floor(whole / 60)
  const rest = whole % 60
  return minutes > 0 ? `${minutes} minute${minutes === 1 ? '' : 's'} ${rest} second${rest === 1 ? '' : 's'}` : `${rest} second${rest === 1 ? '' : 's'}`
}

/** A player in the message: play, where it's at, how fast, and for a voice memo what it says. Fetched when you first press play. */
function AudioMessage({ path, isVoice, transcript }: { path: string; isVoice: boolean; transcript?: string }) {
  const name = fileName(path)
  const [wanted, setWanted] = useState(false)
  const { phase, retry } = useGatewayFile(path, wanted)
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speed, setSpeed] = useState(1)
  const [showsTranscript, setShowsTranscript] = useState(false)

  useEffect(() => {
    // Asked for before it had loaded: it plays once it has.
    if (phase.kind === 'ready' && wanted && audio.current && audio.current.paused && audio.current.currentTime === 0) void audio.current.play().catch(() => undefined)
  }, [phase, wanted])

  const toggle = () => {
    if (phase.kind === 'failed') {
      retry()
      return
    }
    if (!wanted) {
      setWanted(true)
      return
    }
    const element = audio.current
    if (!element) return
    if (element.paused) void element.play().catch(() => undefined)
    else element.pause()
  }
  const label =
    phase.kind === 'loading'
      ? isVoice
        ? 'Preparing voice memo'
        : `Getting ${name}`
      : phase.kind === 'failed'
        ? 'Try Again'
        : playing
          ? isVoice
            ? 'Pause voice memo'
            : `Pause ${name}`
          : isVoice
            ? 'Play voice memo'
            : `Play ${name}`
  return (
    <div role="group" aria-label={isVoice ? 'Voice memo' : `Audio ${name}`} className="reply-media flex w-full max-w-[420px] flex-col gap-1.5 rounded-[13px] bg-selection px-3 py-2.5 [--media-width:420px]">
      <div className="flex items-center gap-2.5">
        <button type="button" aria-label={label} title={phase.kind === 'failed' ? phase.message : label} onClick={toggle} className="relative flex size-8 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full bg-primary text-primary-foreground outline-none transition-[opacity,scale] duration-150 after:absolute after:-inset-1.5 hover:opacity-90 active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:ring-[3px] focus-visible:ring-ring/50">
          {phase.kind === 'loading' ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : phase.kind === 'failed' ? <RotateCw className="size-4" aria-hidden="true" /> : playing ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4 translate-x-px" aria-hidden="true" />}
        </button>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={time}
          disabled={phase.kind !== 'ready'}
          aria-label={isVoice ? 'Voice memo position' : `Position in ${name}`}
          aria-valuetext={`${spokenTime(time)} of ${spokenTime(duration)}`}
          onChange={(event) => {
            if (audio.current) audio.current.currentTime = Number(event.target.value)
          }}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-(--ink)"
        />
        <span className="shrink-0 text-[12px] text-secondary-ink tabular-nums">{clock(playing || time > 0 ? time : duration)}</span>
        <button
          type="button"
          aria-label={`Playback speed ${speed}×`}
          title="Playback speed"
          onClick={() => {
            const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length]
            setSpeed(next)
            if (audio.current) audio.current.playbackRate = next
          }}
          className="shrink-0 cursor-pointer rounded-md px-1 text-[12px] font-semibold text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          {speed}×
        </button>
      </div>
      {!isVoice && <span dir="auto" title={name} className="truncate text-start text-[12px] text-secondary-ink">{name}</span>}
      {phase.kind === 'failed' && <span role="status" className="text-[12px] text-secondary-ink wrap-anywhere">{phase.message}</span>}
      {transcript && (
        <div className="flex flex-col gap-1">
          <button type="button" aria-expanded={showsTranscript} onClick={() => setShowsTranscript(!showsTranscript)} className="w-fit cursor-pointer text-[12.5px] font-medium text-secondary-ink outline-none hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
            {showsTranscript ? 'Hide transcript' : 'Show transcript'}
          </button>
          {showsTranscript && <p dir="auto" className="text-start text-[13px] text-ink select-text">{transcript}</p>}
        </div>
      )}
      {phase.kind === 'ready' && (
        <audio
          ref={audio}
          src={phase.url}
          preload="metadata"
          onPlay={(event) => {
            startedPlaying(event.currentTarget)
            event.currentTarget.playbackRate = speed
            setPlaying(true)
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false)
            setTime(0)
          }}
          onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)}
          onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
        />
      )}
    </div>
  )
}

/** A video behind a play button: it's fetched when you ask for it, then plays in the message. */
function VideoMessage({ path }: { path: string }) {
  const name = fileName(path)
  const [wanted, setWanted] = useState(false)
  const source = useMediaSource()
  const { phase, retry } = useGatewayFile(path, wanted)
  const [brokenURL, setBrokenURL] = useState<string | null>(null)
  if (phase.kind === 'ready' && phase.url === brokenURL) return <MediaProblem name={name} message="This video can’t be played here." retry={retry} open={() => source?.openFile({ name, path })} />
  if (phase.kind === 'failed') return <MediaProblem name={name} message={phase.message} retry={retry} />
  if (phase.kind === 'ready')
    return (
      <video src={phase.url} controls autoPlay playsInline onError={() => setBrokenURL(phase.url)} aria-label={`Video ${name}`} onPlay={(event) => startedPlaying(event.currentTarget)} className="reply-media block max-h-[360px] w-full max-w-[420px] rounded-[13px] bg-code-fill [--media-width:420px]" />
    )
  return (
    <button type="button" aria-label="Play video" aria-description={name} title={`Play ${name}`} onClick={() => setWanted(true)} className="reply-media flex h-[200px] w-full max-w-[360px] cursor-pointer touch-manipulation flex-col items-center justify-center gap-2 rounded-[13px] border border-(--bubble-stroke) bg-code-fill text-secondary-ink outline-none transition-colors duration-150 [--media-width:360px] hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50">
      {phase.kind === 'loading' ? <LoaderCircle className="size-6 animate-spin" aria-hidden="true" /> : <Play className="size-8" aria-hidden="true" />}
      <span dir="auto" className="max-w-[90%] truncate text-[12.5px]">{name}</span>
    </button>
  )
}

const kindNames: Partial<Record<FileKind, string>> = { pdf: 'PDF', markdown: 'Markdown', text: 'Text' }

/** What a file is, in a word: `PDF`, or its extension where that says more. */
function kindName(name: string, kind: FileKind): string {
  const base = fileName(name)
  const ext = base.lastIndexOf('.') > 0 ? extensionOf(base) : ''
  if (kind === 'pdf' || kind === 'markdown' || ext === '' || ext === 'txt' || ext.length > 5) return kindNames[kind] ?? 'File'
  return ext.toUpperCase()
}

/** Any other file: its name, what it is, and the viewer on a click, which shows it or offers it to save. */
function MediaFile({ path }: { path: string }) {
  const source = useMediaSource()
  const name = fileName(path)
  const kind = fileKind(path)
  const viewable = kind !== 'other'
  return (
    <button
      type="button"
      onClick={() => source?.openFile({ name, path })}
      title={viewable ? `Open ${name}` : `Get ${name} from the gateway`}
      className="reply-media group/file flex w-full max-w-[360px] cursor-pointer touch-manipulation items-center gap-3 rounded-[13px] border border-border bg-pane p-2.5 text-start outline-none transition-[background-color,scale] duration-150 ease-out [--media-width:360px] hover:bg-selection focus-visible:ring-[3px] focus-visible:ring-ring/50 active:scale-[0.985] motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[9px] bg-selection text-secondary-ink transition-colors duration-150 group-hover/file:bg-pane group-hover/file:text-ink" aria-hidden="true">
        {viewable ? <FileText className="size-5" /> : <Download className="size-5" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span dir="auto" className="truncate text-start text-[13.5px] font-medium text-ink">{name}</span>
        <span className="truncate text-[12px] text-secondary-ink">
          {kindName(name, kind)} · {viewable ? 'Open' : 'Get File'}
        </span>
      </span>
    </button>
  )
}
