/**
 * Port of UsualUI/Thread/AudioMessage.swift: a recording in the conversation, with play, its
 * waveform to move along, how fast, and for a voice memo what it says. A voice memo is small, so
 * it's fetched as it comes into sight and shows its own waveform; anything else waits for play.
 */
import { ChevronDown, LoaderCircle, Pause, Play, RotateCw } from 'lucide-react'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { FileName } from '@/features/files/FileName'
import { type AudioShape, audioShape, barCount } from '@/features/thread/audioPeaks'
import { useInSight } from '@/features/thread/inSight'
import { startedPlaying, useGatewayFile, useMediaSource } from '@/features/thread/mediaSource'
import { cn } from '@/lib/utils'

const speeds = [1, 1.5, 2]

function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

function spokenTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(whole / 60)
  const rest = whole % 60
  const restWords = `${rest} second${rest === 1 ? '' : 's'}`
  return minutes > 0 ? `${minutes} minute${minutes === 1 ? '' : 's'} ${restWords}` : restWords
}

/** `mine`: you sent it, so it's in your bubble's colour. */
export function AudioMessage({ path, name, isVoice, transcript, mine = false }: { path: string; name: string; isVoice: boolean; transcript?: string; mine?: boolean }) {
  const source = useMediaSource()
  const box = useRef<HTMLDivElement>(null)
  const inSight = useInSight(box)
  const canFetch = source !== null && (source.isOnline || source.isDemo)
  /** Play was pressed, so a failure is worth saying. */
  const [wanted, setWanted] = useState(false)
  const [seen, setSeen] = useState(false)
  if (isVoice && inSight && canFetch && !seen) setSeen(true)
  const { phase: filePhase, retry } = useGatewayFile(path, wanted || seen)
  const [isBroken, setIsBroken] = useState(false)
  const phase = isBroken && filePhase.kind === 'ready' ? ({ kind: 'failed', message: 'This recording can’t be played here.' } as const) : filePhase
  const blob = filePhase.kind === 'ready' ? filePhase.blob : null
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(0)
  const [shape, setShape] = useState<AudioShape | null>(null)
  const [speed, setSpeed] = useState(1)
  const [showsTranscript, setShowsTranscript] = useState(false)
  // A recording a browser made says it's endless until it has played through.
  const duration = Number.isFinite(length) && length > 0 ? length : (shape?.duration ?? 0)
  const failed = wanted && phase.kind === 'failed'
  const waits = wanted && (phase.kind === 'loading' || phase.kind === 'idle')

  useEffect(() => {
    if (!blob) return
    let current = true
    void audioShape(blob).then((found) => {
      if (current && found) setShape(found)
    })
    return () => {
      current = false
    }
  }, [blob])

  useEffect(() => {
    // Asked for before it had loaded: it plays once it has.
    if (blob && wanted && audio.current?.paused && audio.current.currentTime === 0) void audio.current.play().catch(() => undefined)
  }, [blob, wanted])

  // The played part follows the sound on every frame; `timeupdate` comes only four times a second.
  useEffect(() => {
    if (!playing) return
    let frame = requestAnimationFrame(function follow() {
      if (audio.current) setTime(audio.current.currentTime)
      frame = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(frame)
  }, [playing])

  const toggle = () => {
    const element = audio.current
    if (phase.kind === 'failed') {
      setIsBroken(false)
      setWanted(true)
      retry()
    } else if (!element) setWanted(true)
    else if (element.paused) {
      setWanted(true)
      void element.play().catch(() => undefined)
    } else element.pause()
  }

  const thing = isVoice ? 'voice memo' : name
  const label = failed ? 'Try Again' : waits ? (isVoice ? 'Preparing voice memo' : `Getting ${name}`) : `${playing ? 'Pause' : 'Play'} ${thing}`
  const progress = duration > 0 ? Math.min(1, time / duration) : 0
  const quiet = mine ? 'text-user-bubble-ink/75' : 'text-secondary-ink'
  const focus = 'outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'
  return (
    <div ref={box} role="group" aria-label={isVoice ? 'Voice memo' : `Audio ${name}`} data-mine={mine || undefined} className={cn('media-audio message-surface flex flex-col', mine ? 'bg-user-bubble text-user-bubble-ink' : 'bubble-incoming text-ink')}>
      {!isVoice && <FileName name={name} className={cn('mb-1.5 px-0.5 text-[12.5px]', quiet)} />}
      <div dir="ltr" className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={label}
          title={failed && phase.kind === 'failed' ? phase.message : label}
          onClick={toggle}
          className={cn('relative flex size-9 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full transition-[opacity,scale] duration-150 after:absolute after:-inset-1 hover:opacity-90 active:scale-95', mine ? 'bg-user-bubble-ink text-user-bubble' : 'bg-primary text-primary-foreground', focus)}
        >
          {waits ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : failed ? <RotateCw className="size-4" aria-hidden="true" /> : playing ? <Pause className="size-4 fill-current" aria-hidden="true" /> : <Play className="size-4 translate-x-px fill-current" aria-hidden="true" />}
        </button>
        <div className="media-wave relative h-8 min-w-0 flex-1 rounded-md has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50" data-known={shape !== null || undefined}>
          <Bars peaks={shape?.peaks ?? null} className="opacity-35" />
          <Bars peaks={shape?.peaks ?? null} style={{ clipPath: `inset(0 ${(1 - progress) * 100}% 0 0)` }} />
          <input
            type="range"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(time, duration)}
            disabled={blob === null || duration === 0}
            aria-label={isVoice ? 'Voice memo position' : `Position in ${name}`}
            aria-valuetext={`${spokenTime(time)} of ${spokenTime(duration)}`}
            onChange={(event) => {
              const next = Number(event.target.value)
              setTime(next)
              if (audio.current) audio.current.currentTime = next
            }}
            className="absolute inset-0 m-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
          />
        </div>
        <span className={cn('min-w-8 shrink-0 text-right text-[12px] tabular-nums', quiet)}>{duration > 0 ? clock(playing || time > 0 ? time : duration) : '–:––'}</span>
        <button
          type="button"
          aria-label={`Playback speed ${speed}×`}
          title="Playback speed"
          onClick={() => {
            const next = speeds[(speeds.indexOf(speed) + 1) % speeds.length]
            setSpeed(next)
            if (audio.current) audio.current.playbackRate = next
          }}
          className={cn('relative w-9 shrink-0 cursor-pointer rounded-full bg-current/10 py-0.5 text-center text-[11.5px] font-semibold tabular-nums after:absolute after:-inset-x-1 after:-inset-y-2.5 hover:bg-current/15', focus)}
        >
          {speed}×
        </button>
      </div>
      {failed && phase.kind === 'failed' && (
        <span role="status" className={cn('mt-1.5 text-[12.5px] wrap-anywhere', quiet)}>
          {phase.message}
        </span>
      )}
      {transcript && (
        <>
          <button type="button" aria-expanded={showsTranscript} onClick={() => setShowsTranscript(!showsTranscript)} className={cn('relative mt-1.5 flex w-fit cursor-pointer items-center gap-0.5 rounded-sm text-[12.5px] font-medium after:absolute after:-inset-x-2 after:-inset-y-1 hover:underline', quiet, focus)}>
            {showsTranscript ? 'Hide transcript' : 'Show transcript'}
            <ChevronDown aria-hidden="true" className={cn('size-3.5 transition-transform duration-150', showsTranscript && 'rotate-180')} />
          </button>
          {showsTranscript && (
            <p dir="auto" className="media-transcript mt-1 text-start text-[14px] leading-normal select-text">
              {transcript}
            </p>
          )}
        </>
      )}
      {filePhase.kind === 'ready' && !isBroken && (
        <audio
          ref={audio}
          src={filePhase.url}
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
          onLoadedMetadata={(event) => setLength(event.currentTarget.duration)}
          onError={() => setIsBroken(true)}
        />
      )}
    </div>
  )
}

/** Its loudness along the way; a flat line of dots until that's known. */
function Bars({ peaks, className, style }: { peaks: readonly number[] | null; className?: string; style?: CSSProperties }) {
  return (
    <span aria-hidden="true" className={cn('absolute inset-0 flex items-center justify-between', className)} style={style}>
      {Array.from({ length: barCount }, (_, index) => (
        <span key={index} className="media-bar" style={{ '--level': peaks ? Math.max(0.1, peaks[index] ** 0.7) : 0.1 } as CSSProperties} />
      ))}
    </span>
  )
}
